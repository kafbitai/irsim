import { describe, expect, it } from 'bun:test'
import {
  createMemoryQueueStore,
  createOfflineQueue,
  isLikelyNetworkError,
  mergeOfflineComments,
  offlineCounts,
  type OfflineOp,
  type OfflineQueueStore,
  sendOfflineOp,
} from '../src/canvas/offline-queue'
import type { Comment } from '../src/canvas/comments/types'

const sampleComment = (overrides: Partial<Comment> = {}): Comment => ({
  id: 'c_1',
  page: 'home',
  board: 'Hero',
  file: 'design/Hero.html',
  line: 10,
  element: { tag: 'button', path: 'button', text: 'OK' },
  rect: { x: 0, y: 0, width: 100, height: 40 },
  body: 'Server comment',
  images: [],
  status: 'delivered',
  sessionId: 's_1',
  batch: null,
  replies: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
})

describe('offlineQueue', () => {
  it('replays queued items oldest-first and removes them on success', async () => {
    const store = createMemoryQueueStore()
    const sent: string[] = []
    let synced = 0
    const queue = createOfflineQueue({
      store,
      useLocks: false,
      onSynced: () => {
        synced += 1
      },
      fetcher: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { opId?: string; body?: string }
        sent.push(`${body.opId}:${body.body}`)
        return Response.json({ id: 'c_server' }, { status: 201 })
      },
    })

    await queue.setProject('/repo/one')
    await queue.enqueue({
      opId: 'op_1',
      page: 'home',
      kind: 'comment.create',
      payload: { body: 'First' },
    })
    await queue.enqueue({
      opId: 'op_2',
      page: 'home',
      kind: 'comment.create',
      payload: { body: 'Second' },
    })

    await queue.replay()

    expect(sent).toEqual(['op_1:First', 'op_2:Second'])
    expect(queue.getSnapshot().ops).toHaveLength(0)
    expect(synced).toBe(1)
  })

  it('stops replay on network failure and keeps items queued in order', async () => {
    const store = createMemoryQueueStore()
    const queue = createOfflineQueue({
      store,
      useLocks: false,
      fetcher: async () => {
        throw new TypeError('Failed to fetch')
      },
    })
    await queue.setProject('/repo/one')
    await queue.enqueue({
      opId: 'op_1',
      page: 'home',
      kind: 'comment.create',
      payload: { body: 'Keep me' },
    })
    await queue.replay()

    const ops = queue.getSnapshot().ops
    expect(ops).toHaveLength(1)
    expect(ops[0]?.status).toBe('queued')
  })

  it('treats already-sent (409) edits and deletes as success and removes them', async () => {
    const editOp: OfflineOp = {
      opId: 'op_e1',
      project: '/repo/one',
      page: 'home',
      kind: 'comment.edit',
      status: 'sending',
      targetId: 'c_1',
      createdAt: '2026-01-01T00:00:00.000Z',
      payload: { body: 'Updated' },
    }
    const delOp: OfflineOp = {
      ...editOp,
      opId: 'op_d1',
      kind: 'comment.delete',
      payload: {},
    }
    const conflictFetcher = async () =>
      Response.json({ error: 'only a draft can be edited' }, { status: 409 })

    expect(await sendOfflineOp(editOp, conflictFetcher)).toBe('ok')
    expect(await sendOfflineOp(delOp, conflictFetcher)).toBe('ok')
    expect(await sendOfflineOp(delOp, async () => Response.json({ error: 'not found' }, { status: 404 }))).toBe('ok')
  })

  it('keeps permanent failures visible with reason and supports retry and discard', async () => {
    const store = createMemoryQueueStore()
    let mode: 'fail' | 'ok' = 'fail'
    const queue = createOfflineQueue({
      store,
      useLocks: false,
      fetcher: async () =>
        mode === 'fail'
          ? Response.json({ error: 'comment not found' }, { status: 404 })
          : Response.json({ id: 'c_1' }, { status: 200 }),
    })
    await queue.setProject('/repo/one')
    await queue.enqueue({
      opId: 'op_r1',
      page: 'home',
      kind: 'comment.reply',
      targetId: 'c_deleted',
      payload: { author: 'user', body: 'My reply text' },
    })

    await queue.replay()
    const [failed] = queue.getSnapshot().ops
    expect(failed?.status).toBe('failed')
    expect(failed?.error).toBe('This thread was deleted.')

    mode = 'ok'
    await queue.retry('op_r1')
    expect(queue.getSnapshot().ops).toHaveLength(0)

    await queue.enqueue({
      opId: 'op_r2',
      page: 'home',
      kind: 'comment.reply',
      targetId: 'c_deleted',
      payload: { author: 'user', body: 'Discard me' },
    })
    await queue.discard('op_r2')
    expect(queue.getSnapshot().ops).toHaveLength(0)
  })

  it('falls back to memory and reports storageError when storage throws', async () => {
    const brokenStore: OfflineQueueStore = {
      list: async () => {
        throw new Error('QuotaExceededError')
      },
      put: async () => {
        throw new Error('QuotaExceededError')
      },
      remove: async () => {
        throw new Error('QuotaExceededError')
      },
    }
    const queue = createOfflineQueue({ store: brokenStore, useLocks: false })
    await queue.setProject('/repo/one')
    await queue.enqueue({
      opId: 'op_m1',
      page: 'home',
      kind: 'comment.create',
      payload: { body: 'In memory' },
    })

    expect(queue.getSnapshot().storageError).toContain('Browser storage')
    expect(queue.getSnapshot().ops).toHaveLength(1)
  })

  it('merges unsent comments and replies without duplicating server opIds', () => {
    const server = [
      sampleComment({
        id: 'c_1',
        replies: [
          { author: 'user', body: 'Already saved', at: '2026-01-01T00:01:00.000Z', seen: false, opId: 'op_dup' },
        ],
      }),
    ]
    const ops: OfflineOp[] = [
      {
        opId: 'op_dup',
        project: '/repo',
        page: 'home',
        kind: 'comment.reply',
        status: 'queued',
        targetId: 'c_1',
        createdAt: '2026-01-01T00:01:00.000Z',
        payload: { body: 'Already saved' },
      },
      {
        opId: 'op_new_reply',
        project: '/repo',
        page: 'home',
        kind: 'comment.reply',
        status: 'failed',
        targetId: 'c_1',
        createdAt: '2026-01-01T00:02:00.000Z',
        payload: { body: 'Pending reply' },
        error: 'This thread was deleted.',
      },
      {
        opId: 'op_new_comment',
        project: '/repo',
        page: 'home',
        kind: 'comment.create',
        status: 'queued',
        createdAt: '2026-01-01T00:03:00.000Z',
        payload: {
          page: 'home',
          board: 'Hero',
          file: 'design/Hero.html',
          line: 5,
          element: { tag: 'h1', path: 'h1', text: 'Title' },
          rect: { x: 0, y: 0, width: 100, height: 20 },
          body: 'Offline comment',
        },
      },
    ]

    const merged = mergeOfflineComments(server, ops, 'home')
    expect(merged.comments).toHaveLength(2)
    expect(merged.comments[0]?.id).toBe('op_new_comment')
    expect(merged.comments[1]?.replies).toHaveLength(2)
    expect(merged.commentOps.get('op_new_comment')?.status).toBe('queued')
    expect(merged.replyOps.get('op_new_reply')?.status).toBe('failed')
    expect(offlineCounts(ops)).toEqual({ queued: 2, sending: 0, failed: 1, total: 3 })
  })

  it('migrates ops queued before project root is known', async () => {
    const store = createMemoryQueueStore()
    const sent: string[] = []
    const queue = createOfflineQueue({
      store,
      useLocks: false,
      fetcher: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { opId?: string }
        if (body.opId) sent.push(body.opId)
        return Response.json({ id: 'c_1' }, { status: 201 })
      },
    })
    await queue.enqueue({
      opId: 'op_early',
      page: 'home',
      kind: 'comment.create',
      payload: { body: 'Before health resolved' },
    })
    await queue.setProject('/repo/late')
    await queue.replay()

    expect(sent).toEqual(['op_early'])
    expect(queue.getSnapshot().ops).toHaveLength(0)
  })

  it('does not treat server validation errors mentioning fetch as network errors', () => {
    expect(isLikelyNetworkError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isLikelyNetworkError(new Error('NetworkError when attempting to fetch resource'))).toBe(true)
    expect(isLikelyNetworkError(new Error('Could not fetch board metadata'))).toBe(false)
  })
})
