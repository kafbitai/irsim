import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { agentOf } from './agents'
import { keepApproved } from './approved-versions'
import { imagePath, removeImages } from './comment-images'
import type {
  Approval,
  BoardApproval,
  Comment,
  CommentView,
  PageApprovals,
  QuestionAnswer,
  QuestionItem,
  Reply,
  Session,
  PageRequest,
  PageRequestKind,
  PromptScope,
  VariantRequest,
  VariantPick,
  VariantRequestEntry,
  WakeError,
} from './comments-types'
import { readSettings } from './settings-store'
import { dataDir } from './data-dir'
import { boardFileName } from './board-file.mjs'
import { designDir, designFolderName } from './design-dir'
import { emit } from './events'
import { closureOf } from './closure'
import { readCanvasPages } from './canvas-pages'
import {
  buildApprovalText,
  buildPageRequestText,
  buildPromptText,
  buildTurnText,
  buildVariantText,
  unseenUserReplies,
} from './turn-text'
import type { StoredLimit } from './session-limit'
import { LIMITED_TTL_MS, isLimitActive, isLimitKnown } from './session-limit'

const fileOf = (board: string): string => boardFileName(designDir(), board) ?? `${board}.html`

export type NewComment = Pick<
  Comment,
  'page' | 'board' | 'file' | 'line' | 'element' | 'rect' | 'body'
> & { images?: string[] | undefined; view?: CommentView | undefined; opId?: string | undefined }

export type CommentFilter = {
  status?: string | undefined
  page?: string | undefined
  board?: string | undefined
  session?: string | undefined
}

export type ClaimedComment = Comment & {
  imagePaths: string[]
  followUp: boolean
  newReplies: (Reply & { imagePaths: string[] })[]
}

export type Claim = {
  batch: string | null
  count: number
  text: string
  comments: ClaimedComment[]
  approvals: Approval[]
  variants: VariantRequest[]
  pages: PageRequest[]
}

export type Release = {
  comments: string[]
  approvals: string[]
  variants: string[]
  pages?: string[]
  replies: { comment: string; at: string }[]
}

export const SESSION_TTL_MS = 30_000

type Queue = { tail: Promise<unknown> }

const holder = globalThis as typeof globalThis & { __canvasWriteQueue?: Queue }
const queue = (holder.__canvasWriteQueue ??= { tail: Promise.resolve() })

const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
  const run = queue.tail.then(task)
  queue.tail = run.catch(() => undefined)
  return run
}

export const whenWritesIdle = (timeoutMs: number): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs)
    const settle = async () => {
      let tail: Promise<unknown>
      do {
        tail = queue.tail
        await tail
      } while (tail !== queue.tail)
      clearTimeout(timer)
      resolve()
    }
    settle().catch(() => {})
  })

const readList = async <T>(name: string): Promise<T[]> => {
  try {
    return JSON.parse(await readFile(join(dataDir(), name), 'utf8')) as T[]
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

const readComments = async (): Promise<Comment[]> =>
  (await readList<Comment>('comments.json')).map((comment) => ({
    ...comment,
    images: comment.images ?? [],
    replies: comment.replies.map((reply) => ({ ...reply, seen: reply.seen ?? true })),
  }))

const writeList = async (name: string, list: unknown[]): Promise<void> => {
  const dir = dataDir()
  await mkdir(dir, { recursive: true })
  const file = join(dir, name)
  const temp = `${file}.${process.pid}.tmp`
  await writeFile(temp, `${JSON.stringify(list, null, 2)}\n`)
  await rename(temp, file)
}

const newId = (prefix: 'c' | 'b' | 'a' | 'v' | 'p'): string =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`

const touched = (ids: string[]): void => emit({ event: 'comments', data: { ids } })

/**
 * A session as stored: `pending` are the comments it took since its last finished turn, and
 * `wokenAt` is when Codex got a wake that no claim has followed yet.
 */
type StoredSession = Omit<Session, 'limit' | 'tried' | 'working'> & {
  limit?: StoredLimit | undefined
  pending?: string[] | undefined
  wokenAt?: string | undefined
}

/** How long an idle Codex stays listed. Its SessionEnd hook takes it off when it closes. */
const IDLE_CODEX_TTL_MS = 24 * 60 * 60 * 1000
/** After this a wake that no claim followed counts as lost. */
export const WAKE_TTL_MS = 10 * 60 * 1000

/**
 * Codex sends no heartbeat between turns, so it stays listed without one, and a comment can wake it.
 * Any agent at its limit stays listed too, so its state does not leave the canvas after 30 s.
 */
const isLive = (session: Pick<StoredSession, 'agent' | 'lastSeen' | 'limit'>, now: number): boolean =>
  now - Date.parse(session.lastSeen) < (session.agent === 'codex' ? IDLE_CODEX_TTL_MS : SESSION_TTL_MS) ||
  (isLimitKnown(session.limit, now) && now - Date.parse(session.limit.at) <= LIMITED_TTL_MS)

export const listSessions = async (now = Date.now()): Promise<Session[]> => {
  const sessions = await readList<StoredSession>('sessions.json')
  const comments = sessions.some((session) => isLimitActive(session.limit, now)) ? await readComments() : []
  const queuedFor = (id: string) =>
    comments.filter((comment) => comment.status === 'queued' && comment.sessionId === id).length
  return sessions
    .filter((session) => isLive(session, now))
    .map(({ pending = [], wokenAt: _wokenAt, limit, ...stored }): Session => {
      const session = { ...stored, working: pending }
      if (!isLimitKnown(limit, now)) return session
      const { tried, ...rest } = limit
      return tried
        ? { ...session, tried: { by: tried, comments: limit.comments } }
        : { ...session, limit: { ...rest, queued: queuedFor(session.id) } }
    })
    .sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen))
}

const upsert = (
  sessions: StoredSession[],
  next: Omit<StoredSession, 'lastSeen'>,
  now: number,
): StoredSession[] => {
  const known = sessions.find((session) => session.id === next.id)
  const entry = {
    limit: known?.limit,
    pending: known?.pending,
    wokenAt: known?.wokenAt,
    wakeError: known?.wakeError,
    ...next,
    lastSeen: new Date(now).toISOString(),
  }
  return [...sessions.filter((session) => session.id !== next.id), entry]
}

/** Registers a session. A call that names no agent keeps the agent and the label of a known session. */
export const upsertSession = (
  input: Omit<Session, 'lastSeen'>,
  now = Date.now(),
): Promise<Session> =>
  enqueue(async () => {
    const sessions = await readList<StoredSession>('sessions.json')
    const known = input.agent ? undefined : sessions.find((session) => session.id === input.id)
    const next = known?.agent
      ? { ...input, agent: known.agent, label: known.label }
      : { ...input, agent: agentOf(input.agent) }
    await writeList('sessions.json', upsert(sessions, next, now))
    return { ...next, lastSeen: new Date(now).toISOString() }
  })

export type TurnReport = {
  /** The turn ended because the agent is at its usage limit. */
  limited?: { resetsAt?: string }
  /** Something says that the agent may work again, or the user wants to try. */
  tried?: StoredLimit['tried']
  /** The model answered, so the agent is not at its limit. */
  replied?: boolean
  /** The turn ended normally, so the comments it took are done with. */
  finished?: boolean
}

/** Records how a turn of a known session went. False when the session is unknown. */
export const reportTurn = (id: string, report: TurnReport, now = Date.now()): Promise<boolean> =>
  enqueue(async () => {
    const sessions = await readList<StoredSession>('sessions.json')
    const known = sessions.find((session) => session.id === id)
    if (!known) return false
    let { limit, pending = [], wakeError, wokenAt } = known
    if (report.limited) {
      const { resetsAt } = report.limited
      limit = { at: new Date(now).toISOString(), ...(resetsAt ? { resetsAt } : {}), comments: pending }
      wakeError = undefined
      if (isLimitActive(limit, now)) wokenAt = undefined
    } else if (report.replied) {
      limit = undefined
      wakeError = undefined
    } else if (report.tried && limit) limit = { ...limit, tried: report.tried }
    // A harness may also run its stop hook after a turn that hit the limit.
    if (report.finished && !isLimitActive(limit, now)) pending = []
    if (
      limit === known.limit &&
      pending.length === (known.pending ?? []).length &&
      wakeError === known.wakeError &&
      wokenAt === known.wokenAt
    )
      return true
    await writeList(
      'sessions.json',
      sessions.map((session) =>
        session.id === id ? { ...session, limit, pending, wakeError, wokenAt } : session,
      ),
    )
    return true
  })

/**
 * True when a Codex session needs a wake for what was just queued for it. One wake is enough until
 * the next claim, which takes everything. A session at its limit is not woken.
 */
export const startWake = (id: string, now = Date.now()): Promise<boolean> =>
  enqueue(async () => {
    const sessions = await readList<StoredSession>('sessions.json')
    const known = sessions.find((session) => session.id === id)
    if (known?.agent !== 'codex' || !isLive(known, now) || isLimitActive(known.limit, now)) return false
    if (known.wokenAt !== undefined && now - Date.parse(known.wokenAt) < WAKE_TTL_MS) return false
    await writeList(
      'sessions.json',
      sessions.map((session) =>
        session.id === id ? { ...session, wokenAt: new Date(now).toISOString() } : session,
      ),
    )
    return true
  })

/** The wake did not reach Codex, so the next comment tries again. */
export const forgetWake = (id: string, wakeError?: WakeError): Promise<void> =>
  enqueue(async () => {
    const sessions = await readList<StoredSession>('sessions.json')
    await writeList(
      'sessions.json',
      sessions.map((session) =>
        session.id === id
          ? { ...session, wokenAt: undefined, ...(wakeError ? { wakeError } : {}) }
          : session,
      ),
    )
  })

/** Clears any recorded automatic wake error for a session after a successful wake. */
export const clearWakeError = (id: string): Promise<void> =>
  enqueue(async () => {
    const sessions = await readList<StoredSession>('sessions.json')
    const known = sessions.find((session) => session.id === id)
    if (!known?.wakeError) return
    await writeList(
      'sessions.json',
      sessions.map((session) => (session.id === id ? { ...session, wakeError: undefined } : session)),
    )
  })

/** Returns the persisted failure from the last automatic wake attempt for a session, if any. */
export const getWakeError = async (id: string): Promise<WakeError | undefined> => {
  const sessions = await readList<StoredSession>('sessions.json')
  return sessions.find((session) => session.id === id)?.wakeError
}

/** True when the session has any queued comments, prompts, replies, approvals, variants, or page requests. */
export const hasQueuedWork = async (id: string): Promise<boolean> => {
  const [comments, approvals, variants, pages] = await Promise.all([
    readComments(),
    readList<Approval>('approvals.json'),
    readList<VariantRequest>('variant-requests.json'),
    readList<PageRequest>('page-requests.json'),
  ])
  return (
    comments.some((item) => item.status === 'queued' && item.sessionId === id) ||
    approvals.some((item) => item.status === 'queued' && item.sessionId === id) ||
    variants.some((item) => item.status === 'queued' && item.sessionId === id) ||
    pages.some((item) => item.status === 'queued' && item.sessionId === id)
  )
}

/** Internal session snapshot used by the Codex reset auto-wake scheduler. */
export const getSessionForWake = async (
  id: string,
  now = Date.now(),
): Promise<{ agent?: Session['agent']; limit?: StoredLimit | undefined; wokenAt?: string | undefined } | null> => {
  const sessions = await readList<StoredSession>('sessions.json')
  const known = sessions.find((session) => session.id === id)
  if (!known || !isLive(known, now)) return null
  return { agent: known.agent, limit: known.limit, wokenAt: known.wokenAt }
}

/**
 * Internal list of live Codex sessions with their raw stored `limit.resetsAt` (before
 * `listSessions()` strips expired limits) so restart recovery catches resets that elapsed offline.
 */
export const listCodexSessionsForWake = async (
  now = Date.now(),
): Promise<{ id: string; resetsAt?: string | undefined }[]> => {
  const sessions = await readList<StoredSession>('sessions.json')
  return sessions
    .filter((session) => session.agent === 'codex' && isLive(session, now) && session.limit?.resetsAt)
    .map((session) => ({ id: session.id, resetsAt: session.limit?.resetsAt }))
}

const withAgents = (comments: Comment[], sessions: readonly Session[]): Comment[] => {
  const agents = new Map(sessions.map((session) => [session.id, session.agent]))
  return comments.map((comment) => {
    const agent = comment.sessionId ? agents.get(comment.sessionId) : undefined
    return agent && agent !== comment.agent ? { ...comment, agent } : comment
  })
}

export const removeSession = (id: string): Promise<boolean> =>
  enqueue(async () => {
    const sessions = await readList<Session>('sessions.json')
    const rest = sessions.filter((session) => session.id !== id)
    if (rest.length === sessions.length) return false
    const comments = await readComments()
    if (comments.some((comment) => comment.sessionId === id))
      await writeList('comments.json', withAgents(comments, sessions.filter((session) => session.id === id)))
    await writeList('sessions.json', rest)
    return true
  })

export const listComments = async (filter: CommentFilter = {}): Promise<Comment[]> => {
  const all = withAgents(await readComments(), await readList<Session>('sessions.json'))
  return all
    .filter(
      (comment) =>
        (!filter.status || comment.status === filter.status) &&
        (!filter.page || comment.page === filter.page) &&
        (!filter.board || comment.board === filter.board) &&
        (!filter.session || comment.sessionId === filter.session),
    )
    .reverse()
}

export const createComment = (input: NewComment, now = Date.now()): Promise<Comment> =>
  enqueue(async () => {
    const all = await readComments()
    if (input.opId) {
      const existing = all.find((comment) => comment.opId === input.opId)
      if (existing) return existing
    }
    const { view, opId, ...rest } = input
    const comment: Comment = {
      id: newId('c'),
      ...rest,
      images: input.images ?? [],
      ...(view ? { view } : {}),
      ...(opId ? { opId } : {}),
      status: 'draft',
      sessionId: null,
      batch: null,
      replies: [],
      createdAt: new Date(now).toISOString(),
    }
    await writeList('comments.json', [...all, comment])
    touched([comment.id])
    return comment
  })

/** Saves a prompt from the composer as a thread, queued for a live session. `page` is empty on the pages index. */
export const createPrompt = (
  input: { page: string; body: string; images?: string[]; sessionId: string; prompt: PromptScope },
  now = Date.now(),
): Promise<Comment | 'no_session'> =>
  enqueue(async () => {
    if (!(await isSessionLive(input.sessionId, now))) return 'no_session'
    const thread: Comment = {
      id: newId('p'),
      page: input.page,
      board: '',
      file: '',
      line: 0,
      element: { tag: 'prompt', path: '', text: '' },
      rect: { x: 0, y: 0, width: 0, height: 0 },
      body: input.body,
      images: input.images ?? [],
      status: 'queued',
      sessionId: input.sessionId,
      batch: null,
      replies: [],
      prompt: input.prompt,
      createdAt: new Date(now).toISOString(),
    }
    await writeList('comments.json', [...(await readComments()), thread])
    touched([thread.id])
    return thread
  })

export type Refusal = 'not_draft' | 'is_draft' | 'no_session' | 'already_delivered'

const isQueuedPrompt = (comment: Comment): boolean =>
  comment.prompt !== undefined && comment.status === 'queued' && comment.replies.length === 0

export type Change<T> = { ok: true; value: T } | { ok: false; reason: 'not_found' | Refusal }

const mutateOne = (
  id: string,
  change: (comment: Comment) => Comment | Refusal | Promise<Comment | Refusal>,
): Promise<Change<Comment>> =>
  enqueue(async () => {
    const all = await readComments()
    const index = all.findIndex((comment) => comment.id === id)
    const current = all[index]
    if (!current) return { ok: false, reason: 'not_found' }
    const next = await change(current)
    if (typeof next === 'string') return { ok: false, reason: next }
    if (next === current) return { ok: true, value: current }
    all[index] = next
    await writeList('comments.json', all)
    touched([id])
    return { ok: true, value: next }
  })

/**
 * True for a comment that its session took and never acted on, because it reached its usage limit.
 * Another session has not got its text, so a move has to send it again.
 */
const isHeldByLimit = async (comment: Comment): Promise<boolean> => {
  if (comment.status !== 'delivered' || comment.replies.at(-1)?.author === 'claude') return false
  const holder = (await readList<StoredSession>('sessions.json')).find((one) => one.id === comment.sessionId)
  return holder?.limit?.comments.includes(comment.id) ?? false
}

/** Marks the replies since the last answer as not seen, for the next session that takes the comment. */
const requeue = (comment: Comment): Comment => {
  const answered = comment.replies.findLastIndex((reply) => reply.author === 'claude')
  return {
    ...comment,
    status: 'queued',
    replies: comment.replies.map((reply, index) => (index > answered ? { ...reply, seen: false } : reply)),
  }
}

export const updateComment = async (
  id: string,
  patch: {
    body?: string | undefined
    images?: string[] | undefined
    status?: 'resolved' | undefined
    sessionId?: string | undefined
  },
): Promise<Change<Comment>> => {
  let dropped: string[] = []
  const result = await mutateOne(id, async (comment) => {
    const editing = patch.body !== undefined || patch.images !== undefined
    if (editing && comment.status !== 'draft' && !isQueuedPrompt(comment)) {
      return comment.prompt !== undefined ? 'already_delivered' : 'not_draft'
    }
    // A draft gets its session when it is sent; only a sent comment can move to another session.
    if (patch.sessionId !== undefined && comment.status === 'draft') return 'is_draft'
    const images = patch.images ?? comment.images
    dropped = comment.images.filter((image) => !images.includes(image))
    const moves = patch.sessionId !== undefined && patch.sessionId !== comment.sessionId
    const moved = moves && (await isHeldByLimit(comment)) ? requeue(comment) : comment
    const { agent, ...kept } = moved
    return {
      ...(moves || !agent ? kept : { ...kept, agent }),
      body: patch.body ?? comment.body,
      images,
      status: patch.status ?? moved.status,
      sessionId: patch.sessionId ?? comment.sessionId,
    }
  })
  if (result.ok) await removeImages(dropped)
  return result
}

export const addReply = async (
  id: string,
  reply: {
    author: 'claude' | 'user'
    body: string
    session?: string | undefined
    images?: string[] | undefined
    opId?: string | undefined
    questions?: QuestionItem[] | undefined
    answers?: QuestionAnswer[] | undefined
    replyAt?: string | undefined
  },
  now = Date.now(),
): Promise<Change<Comment>> => {
  const agent =
    reply.author === 'claude' && reply.session
      ? (await readList<Session>('sessions.json')).find((entry) => entry.id === reply.session)
          ?.agent
      : undefined
  // An agent that replies is not at its usage limit.
  if (reply.author === 'claude' && reply.session) await reportTurn(reply.session, { replied: true }, now)
  return mutateOne(id, (comment) => {
    if (reply.opId && comment.replies.some((existing) => existing.opId === reply.opId)) {
      return comment
    }
    const at = new Date(now).toISOString()
    if (reply.author === 'claude') {
      // Agent replies can start a new waiting question batch, never answer one.
      const { session, images: _images, opId, answers: _answers, replyAt: _replyAt, questions, ...rest } = reply
      const stored = session ? { ...rest, session } : rest
      return {
        ...comment,
        replies: [
          ...comment.replies,
          {
            ...stored,
            ...(agent ? { agent } : {}),
            ...(opId ? { opId } : {}),
            ...(questions && questions.length > 0
              ? { questions: { status: 'waiting' as const, questions } }
              : {}),
            at,
            seen: true,
          },
        ],
      }
    }
    if (comment.status === 'draft') return 'is_draft'
    if (!comment.sessionId) return 'no_session'
    // Only a user reply may transition a matching agent question batch from waiting to answered.
    const submittedAnswers = reply.answers
    const nextReplies =
      reply.replyAt && submittedAnswers && submittedAnswers.length > 0
        ? comment.replies.map((existing): Reply => {
            if (
              existing.author !== 'claude' ||
              existing.at !== reply.replyAt ||
              existing.questions?.status !== 'waiting'
            ) {
              return existing
            }
            return {
              ...existing,
              questions: {
                ...existing.questions,
                status: 'answered',
                answers: submittedAnswers,
                answeredAt: at,
              },
            }
          })
        : comment.replies
    return {
      ...comment,
      status: 'queued',
      reopened: comment.status === 'resolved' || comment.reopened === true,
      replies: [
        ...nextReplies,
        {
          author: reply.author,
          body: reply.body,
          at,
          seen: false,
          ...(reply.images && reply.images.length > 0 ? { images: reply.images } : {}),
          ...(reply.opId ? { opId: reply.opId } : {}),
        },
      ],
    }
  })
}

/** Deletes a draft, or a queued prompt that no agent has received yet. */
export const deleteComment = (id: string): Promise<Change<string>> =>
  enqueue(async () => {
    const all = await readComments()
    const current = all.find((comment) => comment.id === id)
    if (!current) return { ok: false, reason: 'not_found' }
    if (current.status !== 'draft' && !isQueuedPrompt(current)) {
      return {
        ok: false,
        reason: current.prompt !== undefined ? 'already_delivered' : 'not_draft',
      }
    }
    await writeList(
      'comments.json',
      all.filter((comment) => comment.id !== id),
    )
    await removeImages(current.images)
    touched([id])
    return { ok: true, value: id }
  })

/** Sends the drafts of `page` (all pages when absent), or only those in `ids`, to one session. */
export const sendDrafts = (input: {
  sessionId: string
  page?: string | undefined
  ids?: string[] | undefined
}): Promise<{ batch: string | null; count: number }> =>
  enqueue(async () => {
    const all = await readComments()
    const ids: string[] = []
    const batch = newId('b')
    const wanted = input.ids ? new Set(input.ids) : null
    const next = all.map((comment): Comment => {
      if (comment.status !== 'draft' || (input.page && comment.page !== input.page)) return comment
      if (wanted && !wanted.has(comment.id)) return comment
      ids.push(comment.id)
      return { ...comment, status: 'queued', sessionId: input.sessionId, batch }
    })
    if (ids.length === 0) return { batch: null, count: 0 }
    await writeList('comments.json', next)
    touched(ids)
    return { batch, count: ids.length }
  })

const approvalsChanged = (ids: string[]): void => emit({ event: 'approvals', data: { ids } })

/**
 * The content hash of each board of `boards` and the latest approval of each, whichever page it was
 * approved on: an approval belongs to the board, not to the page.
 */
export const listApprovals = async (boards: string[]): Promise<PageApprovals> => {
  const wanted = new Set(boards)
  const hashes: Record<string, string> = {}
  for (const board of boards) hashes[board] = (await closureOf(board)).content
  const latest = new Map<string, Approval>()
  for (const approval of await readList<Approval>('approvals.json')) {
    if (wanted.has(approval.board)) latest.set(approval.board, approval)
  }
  const approvals = [...latest.values()].map(
    (approval): BoardApproval => ({
      board: approval.board,
      at: approval.createdAt,
      current: hashes[approval.board] === approval.hash,
      status: approval.status,
    }),
  )
  return { hashes, approvals }
}

export type ApprovalRefusal = 'stale' | 'no_session'

/**
 * Queues one approval per board, all in one batch, so the session gets a single turn. Fails as a
 * whole when the session is not live or any hash is stale, so nothing is half approved.
 */
export const createApprovals = (
  input: { page: string; boards: { board: string; hash: string }[]; note: string; sessionId: string },
  now = Date.now(),
): Promise<Approval[] | ApprovalRefusal> =>
  enqueue(async () => {
    const live = (await readList<StoredSession>('sessions.json')).some(
      (session) => session.id === input.sessionId && isLive(session, now),
    )
    if (!live) return 'no_session'
    for (const { board, hash } of input.boards) {
      if ((await closureOf(board)).content !== hash) return 'stale'
    }
    const batch = newId('b')
    const made: Approval[] = input.boards.map(({ board, hash }) => ({
      id: newId('a'),
      page: input.page,
      board,
      note: input.note,
      sessionId: input.sessionId,
      hash,
      batch,
      status: 'queued',
      createdAt: new Date(now).toISOString(),
    }))
    await writeList('approvals.json', [...(await readList<Approval>('approvals.json')), ...made])
    await keepApproved(made.map(({ board, hash, createdAt }) => ({ board, hash, at: createdAt })))
    approvalsChanged(made.map((approval) => approval.id))
    return made
  })

/**
 * Queues an approval for a live session; its next claim delivers it. `hash` is the content hash
 * the user was looking at: a board that changed since then is refused, so nobody approves a
 * version they did not see.
 */
export const createApproval = (
  input: { page: string; board: string; note: string; sessionId: string; hash: string },
  now = Date.now(),
): Promise<Approval | ApprovalRefusal> =>
  enqueue(async () => {
    const live = (await readList<StoredSession>('sessions.json')).some(
      (session) => session.id === input.sessionId && isLive(session, now),
    )
    if (!live) return 'no_session'
    if ((await closureOf(input.board)).content !== input.hash) return 'stale'
    const approval: Approval = {
      id: newId('a'),
      page: input.page,
      board: input.board,
      note: input.note,
      sessionId: input.sessionId,
      hash: input.hash,
      status: 'queued',
      createdAt: new Date(now).toISOString(),
    }
    await writeList('approvals.json', [...(await readList<Approval>('approvals.json')), approval])
    await keepApproved([{ board: approval.board, hash: approval.hash, at: approval.createdAt }])
    approvalsChanged([approval.id])
    return approval
  })

/**
 * Records approvals for boards already confirmed in agent chat, without queuing a turn.
 * Computes each board's current content hash and notifies the canvas so status badges update.
 */
export const recordApprovals = (
  input: { page: string; boards: string[]; note?: string; sessionId?: string },
  now = Date.now(),
): Promise<Approval[]> =>
  enqueue(async () => {
    const made: Approval[] = []
    const batch = input.boards.length > 1 ? newId('b') : undefined
    for (const board of input.boards) {
      const hash = (await closureOf(board)).content
      made.push({
        id: newId('a'),
        page: input.page,
        board,
        note: input.note ?? '',
        sessionId: input.sessionId ?? '',
        ...(batch ? { batch } : {}),
        hash,
        status: 'delivered',
        createdAt: new Date(now).toISOString(),
      })
    }
    if (made.length > 0) {
      await writeList('approvals.json', [...(await readList<Approval>('approvals.json')), ...made])
      await keepApproved(made.map(({ board, hash, createdAt }) => ({ board, hash, at: createdAt })))
      approvalsChanged(made.map((approval) => approval.id))
    }
    return made
  })

export const isSessionLive = async (sessionId: string, now = Date.now()): Promise<boolean> =>
  (await readList<StoredSession>('sessions.json')).some(
    (session) => session.id === sessionId && isLive(session, now),
  )

/** Queues a variant request for a live session; its next claim delivers it. */
export const createVariantRequest = (
  input: {
    page: string
    base: string
    variants: VariantRequestEntry[]
    note: string
    pick?: VariantPick
    images?: string[]
    sessionId: string
  },
  now = Date.now(),
): Promise<VariantRequest | 'no_session'> =>
  enqueue(async () => {
    if (!(await isSessionLive(input.sessionId, now))) return 'no_session'
    const request: VariantRequest = {
      id: newId('v'),
      ...input,
      status: 'queued',
      createdAt: new Date(now).toISOString(),
    }
    await writeList('variant-requests.json', [
      ...(await readList<VariantRequest>('variant-requests.json')),
      request,
    ])
    return request
  })

/** Queues a page request (reorganize, icon or ask) for a live session; its next claim delivers it. */
export const createPageRequest = (
  input: {
    page: string
    kind: Exclude<PageRequestKind, 'ask'>
    sessionId: string
  },
  now = Date.now(),
): Promise<PageRequest | 'no_session'> =>
  enqueue(async () => {
    if (!(await isSessionLive(input.sessionId, now))) return 'no_session'
    const request: PageRequest = {
      id: newId('p'),
      ...input,
      at: new Date(now).toISOString(),
      status: 'queued',
    }
    await writeList('page-requests.json', [
      ...(await readList<PageRequest>('page-requests.json')),
      request,
    ])
    return request
  })

const joinText = (...parts: string[]): string => parts.filter((part) => part !== '').join('\n\n')

export const claim = (sessionId: string, now = Date.now()): Promise<Claim> =>
  enqueue(async () => {
    const stored = await readList<StoredSession>('sessions.json')
    const known = stored.find((session) => session.id === sessionId)
    const identity = {
      ...(known ?? { id: sessionId, label: sessionId, cwd: '' }),
      wokenAt: undefined,
      wakeError: undefined,
    }
    const sessions = upsert(stored, identity, now)
    await writeList('sessions.json', sessions)
    if (isLimitActive(known?.limit, now)) {
      return { batch: null, count: 0, text: '', comments: [], approvals: [], variants: [], pages: [] }
    }
    // Approvals are marked delivered last, after everything that can throw, so a failed claim
    // leaves them queued for the next one.
    const allApprovals = await readList<Approval>('approvals.json')
    const approvals = allApprovals.filter(
      (approval) => approval.status === 'queued' && approval.sessionId === sessionId,
    )
    const current: Record<string, boolean> = {}
    for (const approval of approvals) {
      current[approval.id] = (await closureOf(approval.board)).content === approval.hash
    }
    const approvalText =
      approvals.length > 0 ? buildApprovalText(approvals, current, designFolderName(), fileOf) : ''
    const deliverApprovals = async (): Promise<void> => {
      if (approvals.length === 0) return
      const ids = new Set(approvals.map((approval) => approval.id))
      await writeList(
        'approvals.json',
        allApprovals.map((approval) =>
          ids.has(approval.id) ? { ...approval, status: 'delivered' } : approval,
        ),
      )
      approvalsChanged([...ids])
    }
    const allVariants = await readList<VariantRequest>('variant-requests.json')
    const variants = allVariants.filter(
      (request) => request.status === 'queued' && request.sessionId === sessionId,
    )
    const variantPaths: Record<string, string> = {}
    for (const image of variants.flatMap((request) => request.images ?? [])) {
      const path = await imagePath(image)
      if (path) variantPaths[image] = path
    }
    const variantText =
      variants.length > 0 ? buildVariantText(variants, designFolderName(), variantPaths, fileOf) : ''
    const deliverVariants = async (): Promise<void> => {
      if (variants.length === 0) return
      const ids = new Set(variants.map((request) => request.id))
      await writeList(
        'variant-requests.json',
        allVariants.map((request) =>
          ids.has(request.id) ? { ...request, status: 'delivered' } : request,
        ),
      )
    }
    const allPages = await readList<PageRequest>('page-requests.json')
    const pages = allPages.filter(
      (request) => request.status === 'queued' && request.sessionId === sessionId,
    )
    const all = await readComments()
    const taken = all.filter(
      (comment) => comment.status === 'queued' && comment.sessionId === sessionId,
    )
    const titles: Record<string, string> = {}
    if (pages.length > 0 || taken.some((comment) => comment.prompt)) {
      for (const page of await readCanvasPages().catch(() => [])) titles[page.id] = page.title
    }
    let pageText = ''
    if (pages.length > 0) {
      const pagePaths: Record<string, string> = {}
      for (const image of pages.flatMap((request) => request.images ?? [])) {
        const path = await imagePath(image)
        if (path) pagePaths[image] = path
      }
      pageText = buildPageRequestText(pages, titles, designFolderName(), pagePaths)
    }
    const deliverPages = async (): Promise<void> => {
      if (pages.length === 0) return
      const ids = new Set(pages.map((request) => request.id))
      await writeList(
        'page-requests.json',
        allPages.map((request) =>
          ids.has(request.id) ? { ...request, status: 'delivered' } : request,
        ),
      )
    }
    if (taken.length === 0) {
      await deliverApprovals()
      await deliverVariants()
      await deliverPages()
      return {
        batch: null,
        count: approvals.length + variants.length + pages.length,
        text: joinText(approvalText, variantText, pageText),
        comments: [],
        approvals,
        variants,
        pages,
      }
    }
    const ids = new Set(taken.map((comment) => comment.id))
    const before = new Map(taken.map((comment) => [comment.id, comment]))
    const next = all.map((comment): Comment =>
      ids.has(comment.id)
        ? {
            ...comment,
            status: 'delivered',
            reopened: false,
            replies: comment.replies.map((reply) => ({ ...reply, seen: true })),
          }
        : comment,
    )
    await writeList('comments.json', next)
    const pending = [...new Set([...(known?.pending ?? []), ...ids])]
    await writeList('sessions.json', upsert(sessions, { ...identity, pending }, now))
    touched([...ids])
    const paths: Record<string, string> = {}
    const claimedImages = next.flatMap((comment) =>
      ids.has(comment.id)
        ? [...comment.images, ...comment.replies.flatMap((reply) => reply.images ?? [])]
        : [],
    )
    for (const image of claimedImages) {
      const path = await imagePath(image)
      if (path) paths[image] = path
    }
    const delivered = next
      .filter((comment) => ids.has(comment.id))
      .map((comment): ClaimedComment => {
        const newReplies = unseenUserReplies(before.get(comment.id) as Comment).map((reply) => ({
          ...reply,
          imagePaths: (reply.images ?? []).flatMap((image) => paths[image] ?? []),
        }))
        return {
          ...comment,
          imagePaths: comment.images.flatMap((image) => paths[image] ?? []),
          followUp: newReplies.length > 0,
          newReplies,
        }
      })
    const pins = taken.filter((comment) => !comment.prompt)
    const prompts = taken.filter((comment) => comment.prompt)
    const { questionMode } = await readSettings()
    const commentText =
      pins.length > 0 ? buildTurnText(pins, paths, designFolderName(), fileOf, questionMode) : ''
    const promptText =
      prompts.length > 0 ? buildPromptText(prompts, titles, designFolderName(), paths, questionMode) : ''
    await deliverApprovals()
    await deliverVariants()
    await deliverPages()
    return {
      batch: delivered[delivered.length - 1]?.batch ?? null,
      count: delivered.length + approvals.length + variants.length + pages.length,
      text: joinText(approvalText, variantText, pageText, promptText, commentText),
      comments: delivered,
      approvals,
      variants,
      pages,
    }
  })

export const release = (sessionId: string, items: Release): Promise<void> =>
  enqueue(async () => {
    if (items.approvals.length > 0) {
      const ids = new Set(items.approvals)
      const changed: string[] = []
      const all = await readList<Approval>('approvals.json')
      const next = all.map((approval): Approval => {
        if (!ids.has(approval.id) || approval.sessionId !== sessionId || approval.status !== 'delivered')
          return approval
        changed.push(approval.id)
        return { ...approval, status: 'queued' }
      })
      if (changed.length > 0) {
        await writeList('approvals.json', next)
        approvalsChanged(changed)
      }
    }
    if (items.variants.length > 0) {
      const ids = new Set(items.variants)
      const all = await readList<VariantRequest>('variant-requests.json')
      let changed = false
      const next = all.map((request): VariantRequest => {
        if (!ids.has(request.id) || request.sessionId !== sessionId || request.status !== 'delivered')
          return request
        changed = true
        return { ...request, status: 'queued' }
      })
      if (changed) await writeList('variant-requests.json', next)
    }
    if ((items.pages ?? []).length > 0) {
      const ids = new Set(items.pages)
      const all = await readList<PageRequest>('page-requests.json')
      let changed = false
      const next = all.map((request): PageRequest => {
        if (!ids.has(request.id) || request.sessionId !== sessionId || request.status !== 'delivered')
          return request
        changed = true
        return { ...request, status: 'queued' }
      })
      if (changed) await writeList('page-requests.json', next)
    }
    const commentIds = new Set(items.comments)
    const replyAts = new Map<string, Set<string>>()
    for (const reply of items.replies) {
      replyAts.set(reply.comment, (replyAts.get(reply.comment) ?? new Set()).add(reply.at))
    }
    if (commentIds.size === 0 && replyAts.size === 0) return
    const all = await readComments()
    const changed: string[] = []
    const next = all.map((comment): Comment => {
      if (comment.sessionId !== sessionId || comment.status !== 'delivered') return comment
      const requeue = commentIds.has(comment.id)
      const ats = replyAts.get(comment.id)
      if (!requeue && !ats) return comment
      changed.push(comment.id)
      return {
        ...comment,
        status: requeue ? 'queued' : comment.status,
        replies: comment.replies.map((reply) =>
          ats?.has(reply.at) && reply.author === 'user' ? { ...reply, seen: false } : reply,
        ),
      }
    })
    if (changed.length > 0) {
      await writeList('comments.json', next)
      touched(changed)
    }
  })
