import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { imagePath, saveImage } from '../src/lib/comment-images'
import {
  addReply,
  claim,
  createComment,
  createPageRequest,
  createPrompt,
  createVariantRequest,
  deleteComment,
  listComments,
  listSessions,
  release,
  removeSession,
  reportTurn,
  sendDrafts,
  updateComment,
  upsertSession,
  whenWritesIdle,
  type NewComment,
} from '../src/lib/comments-store'

const input = (overrides: Partial<NewComment> = {}): NewComment => ({
  page: 'sales',
  board: 'Leads',
  file: 'design/Leads.dc.html',
  line: 57,
  element: { tag: 'button', path: 'button', text: 'New' },
  rect: { x: 1, y: 2, width: 3, height: 4 },
  body: 'Use the primary button.',
  ...overrides,
})

describe('comments store', () => {
  let dir: string
  const saved = process.env.IRSIM_DATA_DIR

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'canvas-data-'))
    process.env.IRSIM_DATA_DIR = dir
  })
  afterEach(() => {
    if (saved === undefined) delete process.env.IRSIM_DATA_DIR
    else process.env.IRSIM_DATA_DIR = saved
    rmSync(dir, { recursive: true, force: true })
  })

  it('a new comment is a draft with a c_ id', async () => {
    const comment = await createComment(input())
    expect(comment.id).toMatch(/^c_[0-9a-z]{9,}$/)
    expect(comment).toMatchObject({ status: 'draft', sessionId: null, batch: null, replies: [] })
    const saved = JSON.parse(readFileSync(join(dir, 'comments.json'), 'utf8'))
    expect(saved).toHaveLength(1)
  })

  it('stores the view on the comment and leaves the key out when there is none', async () => {
    const view = { width: 390, height: 844, preset: 'phone', scrollX: 0, scrollY: 1200 }
    const withView = await createComment(input({ view }))
    const without = await createComment(input({ view: undefined }))
    expect(withView.view).toEqual(view)
    expect(without).not.toHaveProperty('view')
    const saved = JSON.parse(readFileSync(join(dir, 'comments.json'), 'utf8'))
    expect(saved[0].view).toEqual(view)
    expect('view' in saved[1]).toBe(false)
    expect((await listComments({ status: 'draft' })).map((c) => c.view)).toEqual([undefined, view])
  })

  it('lists the comments of the open turn and keeps the agent on them after a call without an agent and after the session ends', async () => {
    const session = { id: 'ses_1', label: 'OpenCode \u00b7 app', cwd: '/work' }
    const agentOfComment = async () => (await listComments())[0]?.agent
    await createComment(input())
    await upsertSession({ ...session, agent: 'opencode' })
    await sendDrafts({ sessionId: 'ses_1' })
    await upsertSession({ ...session, label: 'app' })
    expect((await listSessions())[0]).toMatchObject({ agent: 'opencode', label: session.label })
    await claim('ses_1')
    expect(await agentOfComment()).toBe('opencode')
    const id = (await listComments())[0]?.id
    expect((await listSessions())[0]?.working).toEqual([id])
    await reportTurn('ses_1', { finished: true })
    expect((await listSessions())[0]?.working).toEqual([])
    await removeSession('ses_1')
    expect(await agentOfComment()).toBe('opencode')
  })

  it('names the agent of the new session after a comment moves', async () => {
    const comment = await createComment(input())
    await upsertSession({ id: 's1', label: 'app', cwd: '/work', agent: 'codex' })
    await sendDrafts({ sessionId: 's1' })
    await removeSession('s1')
    await upsertSession({ id: 'ses_2', label: 'app', cwd: '/work', agent: 'opencode' })
    await updateComment(comment.id, { sessionId: 'ses_2' })
    expect((await listComments())[0]?.agent).toBe('opencode')
  })

  describe('usage limit', () => {
    const now = Date.parse('2026-01-05T12:00:00.000Z')
    const resetsAt = '2026-01-05T15:45:00.000Z'
    const after = Date.parse('2026-01-05T15:47:00.000Z')
    const session = { id: 's1', label: 'app', cwd: '/work' }
    const limitOf = async (at: number) => (await listSessions(at))[0]?.limit

    const send = async () => {
      const comment = await createComment(input())
      await sendDrafts({ sessionId: 's1' })
      return comment.id
    }

    it('claim returns nothing while the limit is set and leaves the comment queued', async () => {
      await upsertSession(session, now)
      await reportTurn('s1', { limited: { resetsAt } }, now)
      const id = await send()
      await createPageRequest({ page: 'sales', kind: 'reorganize', sessionId: 's1' }, now)
      expect((await claim('s1', now + 1000)).count).toBe(0)
      expect((await listComments({ status: 'queued' })).map((one) => one.id)).toEqual([id])
      expect((await claim('s1', after)).count).toBe(2)
    })

    it('clears on the reset time', async () => {
      await upsertSession(session, now)
      await reportTurn('s1', { limited: { resetsAt } }, now)
      await upsertSession(session, now + 1000)
      expect((await limitOf(now + 1000))?.resetsAt).toBe(resetsAt)
      await upsertSession(session, after)
      expect(await limitOf(after)).toBeUndefined()
    })

    it('without a reset time lasts until a turn succeeds', async () => {
      await upsertSession(session, now)
      await reportTurn('s1', { limited: {} }, now)
      await reportTurn('s1', { finished: true }, now)
      await send()
      await upsertSession(session, after)
      expect(await limitOf(after)).toEqual({ at: new Date(now).toISOString(), comments: [], queued: 1 })
      expect((await claim('s1', after)).count).toBe(0)
      await reportTurn('s1', { replied: true }, after)
      expect(await limitOf(after)).toBeUndefined()
      expect((await claim('s1', after)).count).toBe(1)
    })

    it('ends when the agent replies, and not on a heartbeat, a claim or a reply of the user', async () => {
      await upsertSession(session, now)
      const id = await send()
      await claim('s1', now)
      await reportTurn('s1', { limited: { resetsAt } }, now)
      await upsertSession(session, now + 1000)
      await claim('s1', now + 1000)
      await addReply(id, { author: 'user', body: 'Any news?' }, now + 1000)
      await addReply(id, { author: 'claude', body: 'Not this session.', session: 's2' }, now + 1000)
      expect(await limitOf(now + 1000)).toMatchObject({ resetsAt, queued: 1 })
      await addReply(id, { author: 'claude', body: 'Done.', session: 's1' }, now + 2000)
      expect(await limitOf(now + 2000)).toBeUndefined()
    })

    it('a try lets the queued comments go, and a turn that fails sets the limit again without a second send', async () => {
      await upsertSession(session, now)
      const held = await send()
      await claim('s1', now)
      await reportTurn('s1', { limited: {} }, now)
      const queued = await send()
      await reportTurn('s1', { tried: 'agent' }, now)
      // An idle Codex sends no heartbeat, so the session stays listed until it answers.
      const [tried] = await listSessions(now + 60_000)
      expect(tried?.limit).toBeUndefined()
      expect(tried?.tried).toEqual({ by: 'agent', comments: [held] })
      expect((await claim('s1', now + 60_000)).comments.map((one) => one.id)).toEqual([queued])
      await reportTurn('s1', { limited: {} }, now + 61_000)
      expect((await limitOf(now + 61_000))?.comments).toEqual([held, queued])
      await reportTurn('s1', { tried: 'agent' }, now + 62_000)
      expect((await claim('s1', now + 62_000)).count).toBe(0)
      await reportTurn('s1', { replied: true }, now + 63_000)
      expect((await listSessions(now + 63_000))[0]?.tried).toBeUndefined()
    })

    it('a try without a limit changes nothing', async () => {
      await upsertSession(session, now)
      await reportTurn('s1', { tried: 'agent' }, now)
      expect((await listSessions(now))[0]?.tried).toBeUndefined()
    })

    it('ends with the session', async () => {
      await upsertSession(session, now)
      await reportTurn('s1', { limited: {} }, now)
      await removeSession('s1')
      await upsertSession(session, now)
      expect(await limitOf(now)).toBeUndefined()
    })

    it('names the comments of the failed turn and does not send them again', async () => {
      await upsertSession(session, now)
      await send()
      await claim('s1', now)
      await reportTurn('s1', { finished: true }, now)
      const held = await send()
      await claim('s1', now)
      await reportTurn('s1', { limited: { resetsAt } }, now)
      expect((await limitOf(now))?.comments).toEqual([held])
      expect((await claim('s1', after)).count).toBe(0)
    })

    it('stays listed without a heartbeat for a day at most', async () => {
      await upsertSession(session, now)
      expect(await listSessions(now + 60_000)).toEqual([])
      await reportTurn('s1', { limited: {} }, now)
      expect(await listSessions(now + 60_000)).toHaveLength(1)
      expect(await listSessions(now + 25 * 60 * 60 * 1000)).toEqual([])
    })
  })

  it('draft, send, claim moves a comment to delivered once', async () => {
    const first = await createComment(input())
    const second = await createComment(input({ page: 'other', body: 'Second' }))
    const sent = await sendDrafts({ sessionId: 's1' })
    expect(sent.count).toBe(2)
    expect(sent.batch).toMatch(/^b_/)
    expect((await listComments({ status: 'queued', session: 's1' })).map((c) => c.id)).toEqual([
      second.id,
      first.id,
    ])
    const claimed = await claim('s1')
    expect(claimed.count).toBe(2)
    expect(claimed.batch).toBe(sent.batch)
    expect(claimed.comments.map((c) => c.status)).toEqual(['delivered', 'delivered'])
    expect(claimed.text).toContain('Ids: ')
    expect((await claim('s1')).count).toBe(0)
  })

  it('send takes only the drafts of the given page and sends nothing when there are none', async () => {
    await createComment(input())
    await createComment(input({ page: 'other' }))
    expect((await sendDrafts({ sessionId: 's1', page: 'sales' })).count).toBe(1)
    expect((await listComments({ status: 'draft' })).map((c) => c.page)).toEqual(['other'])
    expect(await sendDrafts({ sessionId: 's1', page: 'missing' })).toEqual({
      batch: null,
      count: 0,
    })
  })

  it('sends only the drafts named in ids', async () => {
    const first = await createComment(input({ body: 'first' }))
    const second = await createComment(input({ body: 'second' }))
    expect((await sendDrafts({ sessionId: 's1', page: 'sales', ids: [second.id] })).count).toBe(1)
    expect((await listComments({ status: 'draft' })).map((c) => c.id)).toEqual([first.id])
    expect((await listComments({ status: 'queued' })).map((c) => c.id)).toEqual([second.id])
  })

  it('moves a sent comment to another session, which then claims it', async () => {
    const comment = await createComment(input())
    expect(await updateComment(comment.id, { sessionId: 's2' })).toEqual({
      ok: false,
      reason: 'is_draft',
    })
    await sendDrafts({ sessionId: 's1' })
    const moved = await updateComment(comment.id, { sessionId: 's2' })
    expect(moved.ok && moved.value.sessionId).toBe('s2')
    expect((await claim('s1')).count).toBe(0)
    expect((await claim('s2')).count).toBe(1)
  })

  it('claim only takes the comments queued for that session', async () => {
    await createComment(input())
    await sendDrafts({ sessionId: 's1' })
    expect((await claim('s2')).count).toBe(0)
    expect((await claim('s1')).count).toBe(1)
  })

  it('two sessions each claim only the comments they sent, and never twice', async () => {
    await createComment(input({ page: 'sales', body: 'for one' }))
    await sendDrafts({ sessionId: 's1', page: 'sales' })
    await createComment(input({ page: 'sales', body: 'for two' }))
    await sendDrafts({ sessionId: 's2', page: 'sales' })
    const one = await claim('s1')
    const two = await claim('s2')
    expect(one.comments.map((comment) => comment.body)).toEqual(['for one'])
    expect(two.comments.map((comment) => comment.body)).toEqual(['for two'])
    expect((await claim('s1')).count).toBe(0)
    expect((await claim('s2')).count).toBe(0)
  })

  it('a data directory of another worktree never sees these comments', async () => {
    await createComment(input())
    await sendDrafts({ sessionId: 's1' })
    const other = mkdtempSync(join(tmpdir(), 'canvas-data-other-'))
    const here = process.env.IRSIM_DATA_DIR
    process.env.IRSIM_DATA_DIR = other
    try {
      expect(await listComments({})).toEqual([])
      expect((await claim('s1')).count).toBe(0)
    } finally {
      process.env.IRSIM_DATA_DIR = here
      rmSync(other, { recursive: true, force: true })
    }
    expect((await claim('s1')).count).toBe(1)
  })

  it('only a draft can be edited or deleted, a resolve works on any status', async () => {
    const comment = await createComment(input())
    expect(await updateComment(comment.id, { body: 'Edited' })).toMatchObject({
      ok: true,
      value: { body: 'Edited' },
    })
    await sendDrafts({ sessionId: 's1' })
    expect(await updateComment(comment.id, { body: 'Late' })).toEqual({
      ok: false,
      reason: 'not_draft',
    })
    expect(await deleteComment(comment.id)).toEqual({ ok: false, reason: 'not_draft' })
    expect(await updateComment(comment.id, { status: 'resolved' })).toMatchObject({
      ok: true,
      value: { status: 'resolved' },
    })
    expect(await updateComment('c_missing', { status: 'resolved' })).toEqual({
      ok: false,
      reason: 'not_found',
    })
  })

  it('a draft can be deleted', async () => {
    const comment = await createComment(input())
    expect(await deleteComment(comment.id)).toEqual({ ok: true, value: comment.id })
    expect(await listComments()).toEqual([])
  })

  it('a reply is appended with its author and time', async () => {
    const comment = await createComment(input())
    const result = await addReply(
      comment.id,
      { author: 'claude', body: 'Done' },
      Date.parse('2026-11-08T10:00:00Z'),
    )
    expect(result).toMatchObject({
      ok: true,
      value: {
        replies: [{ author: 'claude', body: 'Done', at: '2026-11-08T10:00:00.000Z', seen: true }],
      },
    })
    expect(await addReply('c_missing', { author: 'user', body: 'x' })).toEqual({
      ok: false,
      reason: 'not_found',
    })
  })

  it('a reply from an agent session keeps that agent', async () => {
    await upsertSession({ id: 'codex-1', label: 'codex', cwd: '/repo', agent: 'codex' })
    const comment = await createComment(input())
    const result = await addReply(comment.id, {
      author: 'claude',
      body: 'Done',
      session: 'codex-1',
    })
    expect(result).toMatchObject({
      ok: true,
      value: { replies: [{ author: 'claude', session: 'codex-1', agent: 'codex', seen: true }] },
    })
  })

  describe('replies from the user', () => {
    const sent = async (sessionId = 's1') => {
      const comment = await createComment(input())
      await sendDrafts({ sessionId })
      return comment
    }

    it('a user reply on a queued or delivered comment queues it again, unseen, keeping the session', async () => {
      const comment = await sent()
      const queued = await addReply(comment.id, { author: 'user', body: 'More' })
      expect(queued).toMatchObject({
        ok: true,
        value: { status: 'queued', sessionId: 's1', replies: [{ author: 'user', seen: false }] },
      })
      const batch = queued.ok ? queued.value.batch : null
      await claim('s1')
      const again = await addReply(comment.id, { author: 'user', body: 'Again' })
      expect(again).toMatchObject({ ok: true, value: { status: 'queued', sessionId: 's1', batch } })
    })

    it('a thread stays with the session that has it after another session is picked', async () => {
      await upsertSession({ id: 'A', label: 'a', cwd: '/a' })
      await upsertSession({ id: 'B', label: 'b', cwd: '/b' })
      const comment = await sent('A')
      await claim('A')
      const answered = await addReply(comment.id, { author: 'claude', body: 'Done', session: 'A' })
      expect(answered).toMatchObject({
        ok: true,
        value: { sessionId: 'A', replies: [{ author: 'claude', session: 'A', seen: true }] },
      })
      const follow = await addReply(comment.id, { author: 'user', body: 'More' })
      expect(follow).toMatchObject({ ok: true, value: { status: 'queued', sessionId: 'A' } })
      expect((await claim('B')).count).toBe(0)
      expect((await claim('A')).count).toBe(1)
    })

    it('a user reply reopens a resolved comment', async () => {
      const comment = await sent()
      await updateComment(comment.id, { status: 'resolved' })
      const result = await addReply(comment.id, { author: 'user', body: 'Not fixed' })
      expect(result).toMatchObject({ ok: true, value: { status: 'queued', reopened: true } })
    })

    it('a user reply on a draft is refused', async () => {
      const comment = await createComment(input())
      expect(await addReply(comment.id, { author: 'user', body: 'x' })).toEqual({
        ok: false,
        reason: 'is_draft',
      })
    })

    it('a user reply on a comment with no session is refused', async () => {
      const comment = await sent()
      const stored = JSON.parse(readFileSync(join(dir, 'comments.json'), 'utf8'))
      stored[0].sessionId = null
      writeFileSync(join(dir, 'comments.json'), JSON.stringify(stored))
      expect(await addReply(comment.id, { author: 'user', body: 'x' })).toEqual({
        ok: false,
        reason: 'no_session',
      })
    })

    it('a claude reply leaves the status as it was', async () => {
      const comment = await sent()
      await claim('s1')
      const result = await addReply(comment.id, { author: 'claude', body: 'Done' })
      expect(result).toMatchObject({ ok: true, value: { status: 'delivered' } })
    })

    it('a stored reply with no seen field reads as seen', async () => {
      const comment = await sent()
      const stored = JSON.parse(readFileSync(join(dir, 'comments.json'), 'utf8'))
      stored[0].replies = [{ author: 'user', body: 'Old', at: '2026-11-08T10:00:00.000Z' }]
      writeFileSync(join(dir, 'comments.json'), JSON.stringify(stored))
      expect((await listComments())[0]?.replies[0]?.seen).toBe(true)
      expect(comment.id).toBe((await listComments())[0]?.id)
    })

    it('claim delivers a follow-up once, marks its replies seen and delivers it', async () => {
      const comment = await sent()
      await claim('s1')
      await addReply(comment.id, { author: 'user', body: 'One more thing' })
      const claimed = await claim('s1')
      expect(claimed.count).toBe(1)
      expect(claimed.comments[0]).toMatchObject({
        followUp: true,
        status: 'delivered',
        newReplies: [{ body: 'One more thing' }],
      })
      expect(claimed.text).toContain('· follow-up')
      expect(claimed.text).toContain('   NEW You: One more thing')
      expect((await listComments())[0]?.replies.every((reply) => reply.seen)).toBe(true)
      expect((await claim('s1')).count).toBe(0)
    })

    it('claim returns a fresh comment and a follow-up together', async () => {
      const first = await sent()
      await claim('s1')
      await addReply(first.id, { author: 'user', body: 'Follow' })
      await createComment(input({ body: 'Fresh one' }))
      await sendDrafts({ sessionId: 's1' })
      const claimed = await claim('s1')
      expect(claimed.comments.map((c) => [c.body, c.followUp])).toEqual([
        ['Use the primary button.', true],
        ['Fresh one', false],
      ])
      expect(claimed.comments[1]?.newReplies).toEqual([])
      expect(claimed.text).toContain('2 comments (1 new, 1 follow-up)')
    })

    it('a reopened comment is delivered with the resolved note, once', async () => {
      const comment = await sent()
      await claim('s1')
      await updateComment(comment.id, { status: 'resolved' })
      await addReply(comment.id, { author: 'user', body: 'Still wrong' })
      const claimed = await claim('s1')
      expect(claimed.text).toContain('· follow-up (was resolved, resolve it again')
      await addReply(comment.id, { author: 'user', body: 'And again' })
      expect((await claim('s1')).text).not.toContain('was resolved')
    })
  })

  it('list filters by status, page and board', async () => {
    await createComment(input())
    await createComment(input({ page: 'other', board: 'Table' }))
    expect(await listComments({ page: 'other' })).toHaveLength(1)
    expect(await listComments({ board: 'Leads' })).toHaveLength(1)
    expect(await listComments({ status: 'queued' })).toHaveLength(0)
  })

  it('writes made at the same time are all kept', async () => {
    await Promise.all(
      Array.from({ length: 12 }, (_, index) => createComment(input({ line: index }))),
    )
    expect(await listComments()).toHaveLength(12)
  })

  it('a session is live for 30 seconds after its last sighting', async () => {
    const t0 = Date.parse('2026-11-08T10:00:00Z')
    await upsertSession({ id: 'a', label: 'A', cwd: '/a' }, t0)
    await upsertSession({ id: 'b', label: 'B', cwd: '/b' }, t0 + 10_000)
    expect((await listSessions(t0 + 20_000)).map((s) => s.id)).toEqual(['b', 'a'])
    expect((await listSessions(t0 + 30_000)).map((s) => s.id)).toEqual(['b'])
    expect(await listSessions(t0 + 40_000)).toEqual([])
  })

  it('claim refreshes the session and registers an unknown one', async () => {
    await claim('cli')
    expect((await listSessions()).map((s) => s.id)).toEqual(['cli'])
    expect(await removeSession('cli')).toBe(true)
    expect(await removeSession('cli')).toBe(false)
  })

  describe('images', () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    const stored = async (): Promise<string> => {
      const saved = await saveImage(PNG)
      if (!saved.ok) throw new Error('expected the image to be saved')
      return saved.id
    }

    it('a user reply stores its images and a claim delivers their paths', async () => {
      const id = await stored()
      const comment = await createComment(input())
      await sendDrafts({ sessionId: 's1' })
      await claim('s1')
      const withImage = await addReply(comment.id, { author: 'user', body: 'See', images: [id] })
      expect(withImage).toMatchObject({ ok: true, value: { replies: [{ images: [id] }] } })
      const plain = await addReply(comment.id, { author: 'user', body: 'No', images: [] })
      expect(plain.ok && plain.value.replies[1]).not.toHaveProperty('images')
      const claimed = await claim('s1')
      const path = await imagePath(id)
      expect(claimed.text).toContain(`      image: ${path}`)
    })

    it('a claim gives each new reply the paths of its images', async () => {
      const id = await stored()
      const comment = await createComment(input())
      await sendDrafts({ sessionId: 's1' })
      await claim('s1')
      await addReply(comment.id, { author: 'user', body: 'See', images: [id] })
      const claimed = await claim('s1')
      expect(claimed.comments[0]?.newReplies[0]?.imagePaths).toEqual([await imagePath(id)])
    })

    it('create keeps the image ids, and a comment without any reads as []', async () => {
      const id = await stored()
      expect((await createComment(input({ images: [id] }))).images).toEqual([id])
      expect((await createComment(input())).images).toEqual([])
    })

    it('a stored comment with no images field reads as []', async () => {
      const comment = await createComment(input())
      const { images: _images, ...old } = comment
      writeFileSync(join(dir, 'comments.json'), JSON.stringify([old]))
      expect((await listComments())[0]?.images).toEqual([])
      const updated = await updateComment(comment.id, { body: 'Edited' })
      expect(updated.ok && updated.value.images).toEqual([])
    })

    it('patch replaces the images of a draft and deletes the dropped files', async () => {
      const one = await stored()
      const two = await stored()
      const comment = await createComment(input({ images: [one, two] }))
      const result = await updateComment(comment.id, { images: [two] })
      expect(result.ok && result.value.images).toEqual([two])
      expect(await imagePath(one)).toBeNull()
      expect(await imagePath(two)).not.toBeNull()
    })

    it('patch of images on a queued comment is not_draft and keeps the files', async () => {
      const id = await stored()
      const comment = await createComment(input({ images: [id] }))
      await sendDrafts({ sessionId: 's1' })
      expect(await updateComment(comment.id, { images: [] })).toEqual({
        ok: false,
        reason: 'not_draft',
      })
      expect(await imagePath(id)).not.toBeNull()
    })

    it('deleteComment removes the image files', async () => {
      const id = await stored()
      const comment = await createComment(input({ images: [id] }))
      expect((await deleteComment(comment.id)).ok).toBe(true)
      expect(await imagePath(id)).toBeNull()
    })

    it('claim returns the absolute image paths in the text and per comment', async () => {
      const id = await stored()
      await createComment(input({ images: [id] }))
      await sendDrafts({ sessionId: 's1' })
      const claimed = await claim('s1')
      const path = await imagePath(id)
      expect(claimed.comments[0]?.imagePaths).toEqual([path])
      expect(claimed.text).toContain(`   image: ${path}`)
    })
  })

  describe('whenWritesIdle', () => {
    it('resolves once the queued writes finish', async () => {
      const pending = createComment(input())
      await whenWritesIdle(5000)
      expect((await listComments()).length).toBe(1)
      await pending
    })

    it('resolves at once when nothing is queued', async () => {
      await whenWritesIdle(5000)
    })
  })
})

describe('release', () => {
  let dir: string
  const saved = process.env.IRSIM_DATA_DIR
  const none = { comments: [], approvals: [], variants: [], replies: [] }

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'canvas-data-'))
    process.env.IRSIM_DATA_DIR = dir
    await upsertSession({ id: 's1', label: 's', cwd: '/s' })
    await upsertSession({ id: 's2', label: 't', cwd: '/t' })
  })
  afterEach(() => {
    if (saved === undefined) delete process.env.IRSIM_DATA_DIR
    else process.env.IRSIM_DATA_DIR = saved
    rmSync(dir, { recursive: true, force: true })
  })

  const sent = async (sessionId = 's1') => {
    const comment = await createComment(input())
    await sendDrafts({ sessionId })
    return comment
  }

  it('puts a claimed comment and its reply back so the next claim returns them', async () => {
    const comment = await sent()
    await claim('s1')
    await addReply(comment.id, { author: 'user', body: 'More' })
    const claimed = await claim('s1')
    const at = claimed.comments[0]?.newReplies[0]?.at as string
    await release('s1', { ...none, comments: [comment.id], replies: [{ comment: comment.id, at }] })
    const again = await claim('s1')
    expect(again.count).toBe(1)
    expect(again.comments[0]?.newReplies.map((reply) => reply.body)).toEqual(['More'])
    await release('s1', { ...none, comments: [comment.id] })
    expect((await listComments())[0]?.status).toBe('queued')
  })

  it('puts a claimed variant request and approval back', async () => {
    const request = await createVariantRequest({
      page: 'sales',
      base: 'Leads',
      variants: [{ name: 'LeadsA', label: 'A', direction: 'bolder' }],
      note: '',
      sessionId: 's1',
    })
    if (typeof request === 'string') throw new Error(request)
    writeFileSync(
      join(dir, 'approvals.json'),
      JSON.stringify([
        {
          id: 'a_1',
          page: 'sales',
          board: 'Leads',
          note: '',
          sessionId: 's1',
          hash: 'h',
          status: 'queued',
          createdAt: '2026-11-08T10:00:00.000Z',
        },
      ]),
    )
    const claimed = await claim('s1')
    expect(claimed.variants.map((one) => one.id)).toEqual([request.id])
    expect(claimed.approvals.map((one) => one.id)).toEqual(['a_1'])
    expect((await claim('s1')).count).toBe(0)
    await release('s1', { ...none, variants: [request.id], approvals: ['a_1'] })
    const again = await claim('s1')
    expect(again.variants.map((one) => one.id)).toEqual([request.id])
    expect(again.approvals.map((one) => one.id)).toEqual(['a_1'])
  })

  it('puts a claimed page request back', async () => {
    const request = await createPageRequest({ page: 'sales', kind: 'icon', sessionId: 's1' })
    if (typeof request === 'string') throw new Error(request)
    const claimed = await claim('s1')
    expect(claimed.pages.map((one) => one.id)).toEqual([request.id])
    expect(claimed.text).toContain('icon')
    expect((await claim('s1')).count).toBe(0)
    await release('s1', { ...none, pages: [request.id] })
    expect((await claim('s1')).pages.map((one) => one.id)).toEqual([request.id])
  })

  it('releases a prompt like a comment', async () => {
    const thread = await createPrompt({ page: 'sales', body: 'Add a page', sessionId: 's1', prompt: { scope: 'page' } })
    if (typeof thread === 'string') throw new Error(thread)
    const claimed = await claim('s1')
    expect(claimed.comments.map((one) => one.id)).toEqual([thread.id])
    await release('s1', { ...none, comments: [thread.id] })
    expect((await claim('s1')).text).toContain('Add a page')
  })

  it('ignores resolved comments and the items of other sessions', async () => {
    const mine = await sent('s1')
    const theirs = await sent('s2')
    await claim('s1')
    await claim('s2')
    await updateComment(mine.id, { status: 'resolved' })
    await release('s1', { ...none, comments: [mine.id, theirs.id] })
    const byId = new Map((await listComments()).map((c) => [c.id, c.status]))
    expect(byId.get(mine.id)).toBe('resolved')
    expect(byId.get(theirs.id)).toBe('delivered')
    expect((await claim('s1')).count).toBe(0)
    expect((await claim('s2')).count).toBe(0)
  })
})

describe('queued prompt edit and delete race', () => {
  let dir: string
  const saved = process.env.IRSIM_DATA_DIR

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'canvas-data-'))
    process.env.IRSIM_DATA_DIR = dir
  })
  afterEach(() => {
    if (saved === undefined) delete process.env.IRSIM_DATA_DIR
    else process.env.IRSIM_DATA_DIR = saved
    rmSync(dir, { recursive: true, force: true })
  })

  it('edits and deletes a queued prompt while its session is live', async () => {
    await upsertSession({ id: 's1', label: 'app', cwd: '/work' })
    const created = await createPrompt({
      page: 'sales',
      body: 'Original queued prompt',
      sessionId: 's1',
      prompt: { scope: 'page' },
    })
    if (typeof created === 'string') throw new Error(created)

    const edited = await updateComment(created.id, { body: 'Updated queued prompt' })
    expect(edited.ok).toBe(true)
    if (edited.ok) expect(edited.value.body).toBe('Updated queued prompt')

    const removed = await deleteComment(created.id)
    expect(removed.ok).toBe(true)
    expect(await listComments({ page: 'sales' })).toHaveLength(0)
  })

  it('refuses editing or deleting a prompt that was just claimed and leaves the delivered prompt intact', async () => {
    await upsertSession({ id: 's1', label: 'app', cwd: '/work' })
    const created = await createPrompt({
      page: 'sales',
      body: 'Original queued prompt',
      sessionId: 's1',
      prompt: { scope: 'page' },
    })
    if (typeof created === 'string') throw new Error(created)

    const [claimed, editResult, deleteResult] = await Promise.all([
      claim('s1'),
      updateComment(created.id, { body: 'Late edit attempt' }),
      deleteComment(created.id),
    ])

    expect(claimed.comments.map((one) => one.id)).toEqual([created.id])
    expect(editResult).toEqual({ ok: false, reason: 'already_delivered' })
    expect(deleteResult).toEqual({ ok: false, reason: 'already_delivered' })

    const after = (await listComments({ page: 'sales' })).find((one) => one.id === created.id)
    expect(after).toBeDefined()
    expect(after?.status).toBe('delivered')
    expect(after?.body).toBe('Original queued prompt')
  })
})
