import { projectUrl } from './project'
import type { Comment, NewComment, Reply } from './comments/types'

export type OfflineOpKind =
  | 'comment.create'
  | 'comment.reply'
  | 'comment.edit'
  | 'comment.resolve'
  | 'comment.delete'

export type OfflineOpStatus = 'queued' | 'sending' | 'failed'

export type OfflineOp = {
  opId: string
  project: string
  page: string
  kind: OfflineOpKind
  status: OfflineOpStatus
  createdAt: string
  payload: Record<string, unknown>
  /** Target comment id for reply/edit/resolve/delete. */
  targetId?: string
  /** Error message when permanently failed. */
  error?: string
  /** Human board title snapshot so queued comments render nicely offline. */
  boardTitle?: string
}

export type OfflineQueueStore = {
  list: (project: string) => Promise<OfflineOp[]>
  put: (op: OfflineOp) => Promise<void>
  remove: (opId: string) => Promise<void>
}

const DB_NAME = 'irsim-offline-queue'
const STORE_NAME = 'ops'
const CHANNEL_NAME = 'irsim-offline-queue'

export const newOpId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `op_${crypto.randomUUID()}`
    : `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`

/** In-memory fallback when IndexedDB is unavailable or full. */
export const createMemoryQueueStore = (): OfflineQueueStore => {
  const map = new Map<string, OfflineOp>()
  return {
    list: async (project) => [...map.values()].filter((op) => op.project === project),
    put: async (op) => {
      map.set(op.opId, op)
    },
    remove: async (opId) => {
      map.delete(opId)
    },
  }
}

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'))
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'opId' })
        store.createIndex('project', 'project', { unique: false })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'))
  })

export const createIndexedDbQueueStore = (): OfflineQueueStore => {
  let dbPromise: Promise<IDBDatabase> | null = null
  const getDb = () => (dbPromise ??= openDb())
  return {
    list: async (project) => {
      const db = await getDb()
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly')
        const index = tx.objectStore(STORE_NAME).index('project')
        const req = index.getAll(project)
        req.onsuccess = () => resolve((req.result as OfflineOp[]) ?? [])
        req.onerror = () => reject(req.error ?? new Error('Could not read queue'))
      })
    },
    put: async (op) => {
      const db = await getDb()
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        tx.objectStore(STORE_NAME).put(op)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error ?? new Error('Could not save queued item'))
      })
    },
    remove: async (opId) => {
      const db = await getDb()
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        tx.objectStore(STORE_NAME).delete(opId)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error ?? new Error('Could not remove queued item'))
      })
    },
  }
}

export type ReplayOutcome = 'ok' | 'retry-later' | { failed: string }

const failureMessage = async (response: Response, fallback: string): Promise<string> => {
  const detail = (await response.json().catch(() => null)) as { error?: unknown } | null
  return typeof detail?.error === 'string' && detail.error.trim() !== '' ? detail.error : fallback
}

/** Sends one queued operation to the server. Already-saved/duplicate/already-sent responses count as success. */
export const sendOfflineOp = async (
  op: OfflineOp,
  fetcher: typeof fetch = fetch,
): Promise<ReplayOutcome> => {
  let response: Response
  try {
    if (op.kind === 'comment.create') {
      response = await fetcher(projectUrl('comments.create'), {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...op.payload, opId: op.opId }),
      })
    } else if (op.kind === 'comment.reply') {
      if (!op.targetId) return { failed: 'Missing thread id.' }
      response = await fetcher(projectUrl('comments.reply', { comment: op.targetId }), {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...op.payload, opId: op.opId }),
      })
    } else if (op.kind === 'comment.edit') {
      if (!op.targetId) return { failed: 'Missing comment id.' }
      response = await fetcher(projectUrl('comments.edit', { comment: op.targetId }), {
        method: 'PATCH',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(op.payload),
      })
    } else if (op.kind === 'comment.resolve') {
      if (!op.targetId) return { failed: 'Missing comment id.' }
      response = await fetcher(projectUrl('comments.edit', { comment: op.targetId }), {
        method: 'PATCH',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'resolved' }),
      })
    } else {
      if (!op.targetId) return { failed: 'Missing comment id.' }
      response = await fetcher(projectUrl('comments.delete', { comment: op.targetId }), {
        method: 'DELETE',
        cache: 'no-store',
      })
    }
  } catch {
    return 'retry-later'
  }

  if (response.ok) return 'ok'
  if (response.status >= 500 || response.status === 429 || response.status === 408) {
    return 'retry-later'
  }
  // An item already deleted, or a draft already sent, is removed cleanly instead of failing.
  if (op.kind === 'comment.delete' && (response.status === 404 || response.status === 409)) {
    return 'ok'
  }
  if (op.kind === 'comment.edit' && response.status === 409) {
    return 'ok'
  }
  if (response.status === 404) {
    if (op.kind === 'comment.reply') return { failed: 'This thread was deleted.' }
    return { failed: 'This comment was deleted.' }
  }
  const msg = await failureMessage(response, `Request refused (HTTP ${response.status}).`)
  return { failed: msg }
}

const sortOps = (ops: OfflineOp[]): OfflineOp[] =>
  [...ops].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.opId.localeCompare(b.opId))

const withLock = async (name: string, task: () => Promise<void>): Promise<void> => {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (!locks?.request) {
    await task()
    return
  }
  await locks.request(name, { ifAvailable: true }, async (lock) => {
    if (!lock) return
    await task()
  })
}

export type OfflineQueueSnapshot = {
  ops: OfflineOp[]
  storageError: string | null
}

export function createOfflineQueue(options?: {
  store?: OfflineQueueStore
  fetcher?: typeof fetch
  useLocks?: boolean
  onSynced?: () => void
}) {
  const primaryStore = options?.store ?? createIndexedDbQueueStore()
  const fallbackStore = createMemoryQueueStore()
  const fetcher = options?.fetcher ?? fetch
  const useLocks = options?.useLocks ?? true
  let activeStore: OfflineQueueStore = primaryStore
  let project: string | null = null
  let ops: OfflineOp[] = []
  let storageError: string | null = null
  let replaying = false
  const listeners = new Set<() => void>()
  const syncedListeners = new Set<() => void>()
  if (options?.onSynced) syncedListeners.add(options.onSynced)

  let channel: BroadcastChannel | null = null
  if (typeof BroadcastChannel !== 'undefined' && !options?.store) {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME)
      channel.addEventListener('message', (event) => {
        if ((event.data as { project?: unknown } | null)?.project === project) {
          void reload()
        }
      })
    } catch {
      channel = null
    }
  }

  let snapshot: OfflineQueueSnapshot = { ops, storageError }
  const emit = () => {
    snapshot = { ops, storageError }
    for (const listener of listeners) listener()
  }
  const broadcast = () => {
    try {
      channel?.postMessage({ project })
    } catch {}
  }

  const safeWrite = async (op: OfflineOp): Promise<void> => {
    try {
      await activeStore.put(op)
      if (activeStore === primaryStore) storageError = null
    } catch {
      activeStore = fallbackStore
      storageError = 'Browser storage is full or unavailable. Saved items will only last until you close this tab.'
      await activeStore.put(op)
    }
  }

  const reload = async (): Promise<OfflineOp[]> => {
    if (!project) return []
    try {
      ops = sortOps(await activeStore.list(project))
      // Recover any items left in `sending` after a reload or crashed tab.
      for (const op of ops) {
        if (op.status === 'sending') {
          op.status = 'queued'
          await safeWrite(op)
        }
      }
    } catch {
      activeStore = fallbackStore
      storageError = 'Browser storage is unavailable. Saved items will only last until you close this tab.'
      ops = sortOps(await activeStore.list(project))
    }
    emit()
    return ops
  }

  const setProject = async (next: string | null): Promise<void> => {
    if (!next || next === project) return
    project = next
    // Adopt any items saved while offline before the server health check returned a project root.
    try {
      const pending = await activeStore.list('__pending__')
      for (const op of pending) {
        const migrated: OfflineOp = { ...op, project: next }
        await safeWrite(migrated)
      }
    } catch {}
    await reload()
  }

  const enqueue = async (input: {
    page: string
    kind: OfflineOpKind
    payload: Record<string, unknown>
    targetId?: string
    boardTitle?: string
    opId?: string
  }): Promise<OfflineOp> => {
    const activeProject = project ?? '__pending__'
    const op: OfflineOp = {
      opId: input.opId ?? newOpId(),
      project: activeProject,
      page: input.page,
      kind: input.kind,
      status: 'queued',
      createdAt: new Date().toISOString(),
      payload: input.payload,
      ...(input.targetId ? { targetId: input.targetId } : {}),
      ...(input.boardTitle ? { boardTitle: input.boardTitle } : {}),
    }
    await safeWrite(op)
    ops = sortOps([...ops.filter((item) => item.opId !== op.opId), op])
    emit()
    broadcast()
    return op
  }

  const updateQueued = async (opId: string, updater: (op: OfflineOp) => OfflineOp | null): Promise<void> => {
    const existing = ops.find((op) => op.opId === opId)
    if (!existing) return
    const next = updater(existing)
    if (!next) {
      await remove(opId)
      return
    }
    await safeWrite(next)
    ops = sortOps(ops.map((item) => (item.opId === opId ? next : item)))
    emit()
    broadcast()
  }

  const remove = async (opId: string): Promise<void> => {
    try {
      await activeStore.remove(opId)
    } catch {}
    ops = ops.filter((item) => item.opId !== opId)
    emit()
    broadcast()
  }

  const retry = async (opId: string): Promise<void> => {
    const existing = ops.find((op) => op.opId === opId)
    if (!existing) return
    const next: OfflineOp = { ...existing, status: 'queued' }
    delete next.error
    await safeWrite(next)
    ops = sortOps(ops.map((item) => (item.opId === opId ? next : item)))
    emit()
    broadcast()
    await replay()
  }

  const runReplay = async (): Promise<void> => {
    if (!project || replaying) return
    replaying = true
    let anySent = false
    try {
      await reload()
      const queued = ops.filter((op) => op.status === 'queued')
      for (const item of queued) {
        const current = ops.find((op) => op.opId === item.opId)
        if (!current || current.status !== 'queued') continue
        const sending: OfflineOp = { ...current, status: 'sending' }
        delete sending.error
        await safeWrite(sending)
        ops = sortOps(ops.map((op) => (op.opId === sending.opId ? sending : op)))
        emit()
        broadcast()

        const outcome = await sendOfflineOp(sending, fetcher)
        if (outcome === 'ok') {
          await remove(sending.opId)
          anySent = true
        } else if (outcome === 'retry-later') {
          const back: OfflineOp = { ...sending, status: 'queued' }
          await safeWrite(back)
          ops = sortOps(ops.map((op) => (op.opId === back.opId ? back : op)))
          emit()
          broadcast()
          break
        } else {
          const failed: OfflineOp = { ...sending, status: 'failed', error: outcome.failed }
          await safeWrite(failed)
          ops = sortOps(ops.map((op) => (op.opId === failed.opId ? failed : op)))
          emit()
          broadcast()
        }
      }
    } finally {
      replaying = false
      if (anySent) {
        for (const listener of syncedListeners) listener()
      }
    }
  }

  const replay = async (): Promise<void> => {
    if (!project) return
    if (useLocks) await withLock(`irsim-offline-replay:${project}`, runReplay)
    else await runReplay()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    onSynced: (listener: () => void) => {
      syncedListeners.add(listener)
      return () => void syncedListeners.delete(listener)
    },
    setProject,
    reload,
    enqueue,
    updateQueued,
    remove,
    retry,
    discard: remove,
    replay,
  }
}

export const offlineQueue = createOfflineQueue()

/** Builds synthetic draft Comments for queued/sending/failed `comment.create` ops on one page. */
export const mergeOfflineComments = (
  serverComments: readonly Comment[],
  ops: readonly OfflineOp[],
  pageId: string,
): {
  comments: Comment[]
  commentOps: Map<string, OfflineOp>
  replyOps: Map<string, OfflineOp>
} => {
  const commentOps = new Map<string, OfflineOp>()
  const replyOps = new Map<string, OfflineOp>()
  const serverOpIds = new Set(
    serverComments.map((comment) => (comment as Comment & { opId?: string }).opId).filter(Boolean),
  )
  const serverReplyOpIds = new Set(
    serverComments.flatMap((comment) =>
      comment.replies.map((reply) => (reply as Reply & { opId?: string }).opId).filter(Boolean),
    ),
  )

  const pendingCreates: Comment[] = []
  const pendingRepliesByComment = new Map<string, Reply[]>()

  for (const op of ops) {
    if (op.page !== pageId && op.page !== '') continue
    if (op.kind === 'comment.create') {
      if (serverOpIds.has(op.opId)) continue
      const input = op.payload as unknown as NewComment
      commentOps.set(op.opId, op)
      pendingCreates.push({
        id: op.opId,
        page: op.page,
        board: input.board,
        file: input.file,
        line: input.line,
        element: input.element,
        rect: input.rect,
        body: input.body,
        images: input.images ?? [],
        status: 'draft',
        sessionId: null,
        batch: null,
        replies: [],
        createdAt: op.createdAt,
      })
    } else if (op.kind === 'comment.reply' && op.targetId) {
      if (serverReplyOpIds.has(op.opId)) continue
      replyOps.set(op.opId, op)
      const list = pendingRepliesByComment.get(op.targetId) ?? []
      list.push({
        author: 'user',
        body: String(op.payload.body ?? ''),
        at: op.createdAt,
        seen: false,
        opId: op.opId,
      } as Reply)
      pendingRepliesByComment.set(op.targetId, list)
    }
  }

  const withReplies = serverComments.map((comment) => {
    const extra = pendingRepliesByComment.get(comment.id)
    if (!extra || extra.length === 0) return comment
    return { ...comment, replies: [...comment.replies, ...extra] }
  })

  return {
    comments: [...pendingCreates.toReversed(), ...withReplies],
    commentOps,
    replyOps,
  }
}

export const offlineCounts = (ops: readonly OfflineOp[]) => {
  let queued = 0
  let sending = 0
  let failed = 0
  for (const op of ops) {
    if (op.status === 'queued') queued += 1
    else if (op.status === 'sending') sending += 1
    else if (op.status === 'failed') failed += 1
  }
  return { queued, sending, failed, total: queued + sending + failed }
}

export const isLikelyNetworkError = (error: unknown): boolean => {
  if (error instanceof TypeError) return true
  const message = error instanceof Error ? error.message : String(error)
  return /failed to fetch|networkerror|load failed/i.test(message)
}
