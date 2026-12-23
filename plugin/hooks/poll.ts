import { api, listenKey, publicBaseUrl, registerSession } from './api'
import type { Claim, Engine, Release } from './api'
import { checkRecovery } from './limit'

const POLL_MS = 2000
const SUBMIT_GRACE_MS = 60_000
const statusLine = (url: string): string =>
  url ? `canvas ${url} · listening` : 'canvas · listening'

type Submission = { claim: Claim; idleSince: number; released: boolean }

let timer: { cancel: () => void } | null = null
let isPolling = false
let turnRunning = false
let pending: Submission | null = null
let refreshing: Promise<void> | null = null

export const setTurnRunning = (running: boolean): void => {
  turnRunning = running
  if (!running && pending !== null) pending.idleSince = Date.now()
}

const releaseOf = (sessionId: string, claim: Claim): Release => ({
  sessionId,
  comments: (claim.comments ?? []).map((comment) => comment.id),
  approvals: (claim.approvals ?? []).map((approval) => approval.id),
  variants: (claim.variants ?? []).map((request) => request.id),
  pages: (claim.pages ?? []).map((request) => request.id),
  replies: (claim.comments ?? []).flatMap((comment) =>
    (comment.newReplies ?? []).map((reply) => ({ comment: comment.id, at: reply.at })),
  ),
})

export async function syncPoll($: Engine): Promise<void> {
  const sessionId = await $.session.id()
  const isOn = Boolean(await $.store.get(listenKey(sessionId)))
  if (isOn && !timer) {
    timer = $.clock.every(POLL_MS, () => poll($))
    const url = await publicBaseUrl($).catch(() => '')
    if (timer) $.ui.status(statusLine(url))
  } else if (!isOn && timer) {
    timer.cancel()
    timer = null
    $.ui.status(undefined)
  }
}

async function poll($: Engine): Promise<void> {
  const sessionId = await $.session.id()
  if (!(await $.store.get(listenKey(sessionId)))) return await syncPoll($)
  if (turnRunning) return await keepAlive($, sessionId)
  if (pending !== null) {
    if (Date.now() - pending.idleSince >= SUBMIT_GRACE_MS) return await abandon($, sessionId, pending)
    return await keepAlive($, sessionId)
  }
  if (isPolling) return
  isPolling = true
  let claim: Claim | null = null
  try {
    await checkRecovery($)
    claim = await api<Claim>($, '/api/comments/claim', {
      method: 'POST',
      body: { sessionId },
    })
  } catch {
    return
  } finally {
    isPolling = false
  }
  if (claim !== null && claim.count > 0 && claim.text) {
    await deliver($, sessionId, claim, claim.text)
  }
}

async function deliver($: Engine, sessionId: string, claim: Claim, text: string): Promise<void> {
  const submission: Submission = { claim, idleSince: Date.now(), released: false }
  pending = submission
  const delivered = await $.prompt
    .submit({ text })
    .then((result) => result?.drop === undefined)
    .catch(() => false)
  if (pending === submission) pending = null
  if (!delivered && !submission.released) await releaseClaim($, sessionId, claim)
}

async function keepAlive($: Engine, sessionId: string): Promise<void> {
  if (refreshing !== null) return await refreshing
  const call: Promise<void> = $.session
    .cwd()
    .then((cwd) => registerSession($, cwd, sessionId))
    .catch(() => undefined)
    .finally(() => {
      if (refreshing === call) refreshing = null
    })
  refreshing = call
  await call
}

async function releaseClaim($: Engine, sessionId: string, claim: Claim): Promise<void> {
  await api($, '/api/comments/release', {
    method: 'POST',
    body: releaseOf(sessionId, claim),
  }).catch(() => undefined)
}

async function abandon($: Engine, sessionId: string, submission: Submission): Promise<void> {
  submission.released = true
  pending = null
  await releaseClaim($, sessionId, submission.claim)
}

export function stopPolling($: Engine): void {
  timer?.cancel()
  timer = null
  pending = null
  refreshing = null
  $.ui.status(undefined)
}
