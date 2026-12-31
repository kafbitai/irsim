import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { POST as replyRoute } from '../src/app/api/comments/[id]/reply/route'
import { DELETE, PATCH } from '../src/app/api/comments/[id]/route'
import { POST as pageRequests } from '../src/app/api/page-requests/route'
import { CommentCard } from '../src/canvas/comments/comment-card'
import type { Comment, Session } from '../src/canvas/comments/types'
import {
  claim,
  listComments,
  removeSession,
  reportTurn,
  updateComment,
  upsertSession,
} from '../src/lib/comments-store'

const json = (body: unknown) =>
  new Request('http://x/api', { method: 'POST', body: JSON.stringify(body) })
const at = (id: string) => ({ params: Promise.resolve({ id }) })

describe('prompt threads', () => {
  let root: string
  const saved = { data: process.env.IRSIM_DATA_DIR, design: process.env.IRSIM_DESIGN_DIR }

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'prompt-threads-'))
    const design = join(root, 'design')
    mkdirSync(design)
    mkdirSync(join(root, 'data'))
    writeFileSync(
      join(design, 'canvas.json'),
      JSON.stringify({ pages: [{ id: 'sales', title: 'Sales', boards: [] }] }),
    )
    process.env.IRSIM_DATA_DIR = join(root, 'data')
    process.env.IRSIM_DESIGN_DIR = design
    await upsertSession({ id: 's1', label: 's', cwd: '/s' })
  })
  afterEach(() => {
    for (const [key, value] of [
      ['IRSIM_DATA_DIR', saved.data],
      ['IRSIM_DESIGN_DIR', saved.design],
    ] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(root, { recursive: true, force: true })
  })

  const ask = async (extra: Record<string, unknown> = {}): Promise<string> => {
    const response = await pageRequests(
      json({ sessionId: 's1', page: 'sales', kind: 'ask', prompt: 'Match the spacing', scope: 'page', ...extra }),
    )
    expect(response.status).toBe(200)
    return ((await response.json()) as { id: string }).id
  }

  it('saves a prompt with an id and its scope, and lists it with the page', async () => {
    const id = await ask({ scope: 'boards', boards: ['Cart', 'Leads'] })
    expect(id).toMatch(/^p_/)
    const [thread] = await listComments({ page: 'sales' })
    expect(thread).toMatchObject({
      id,
      status: 'queued',
      sessionId: 's1',
      body: 'Match the spacing',
      prompt: { scope: 'boards', boards: ['Cart', 'Leads'] },
    })
    expect(JSON.parse(readFileSync(join(root, 'data', 'comments.json'), 'utf8'))).toHaveLength(1)
  })

  it('saves nothing when the session is not live', async () => {
    const response = await pageRequests(
      json({ sessionId: 'gone', page: 'sales', kind: 'ask', prompt: 'Hi', scope: 'page' }),
    )
    expect(response.status).toBe(409)
    expect(await listComments()).toEqual([])
  })

  it('saves a prompt from the pages index with an id and no page', async () => {
    const id = await ask({ page: '' })
    expect((await listComments()).map((one) => [one.id, one.page])).toEqual([[id, '']])
    const { text } = await claim('s1')
    expect(text).toContain('from the pages index')
    expect(text).toContain(id)
  })

  it('gives the agent the id, the scope and how to answer', async () => {
    const id = await ask({ scope: 'section', section: 'flow' })
    const claimed = await claim('s1')
    expect(claimed.text).toContain('Scope: the section flow of the page Sales (page id sales)')
    expect(claimed.text).toContain('   Match the spacing')
    expect(claimed.text).toContain('{action: "reply", id, body}')
    expect(claimed.text).toContain(`Ids: ${id}`)
    expect(claimed.comments.map((one) => one.id)).toEqual([id])
    expect((await listComments())[0]?.status).toBe('delivered')
    expect((await claim('s1')).count).toBe(0)
  })

  it('takes the reply and the resolve of the agent, and a new reply reopens it with its thread', async () => {
    const id = await ask()
    await claim('s1')
    expect((await replyRoute(json({ author: 'claude', body: 'Done.' }), at(id))).status).toBe(200)
    expect((await PATCH(json({ status: 'resolved' }), at(id))).status).toBe(200)
    expect((await listComments())[0]).toMatchObject({ status: 'resolved', replies: [{ body: 'Done.' }] })
    await replyRoute(json({ author: 'user', body: 'The cart too' }), at(id))
    const { text } = await claim('s1')
    expect(text).toContain(`Thread ${id} · follow-up (was resolved`)
    expect(text).toContain('   Claude: Done.')
    expect(text).toContain('   NEW You: The cart too')
  })

  it('deletes a prompt only while no agent has it yet', async () => {
    const id = await ask()
    await claim('s1')
    await removeSession('s1')
    const denied = await DELETE(json({}), at(id))
    expect(denied.status).toBe(409)
    expect((await denied.json()).error).toContain('already delivered')
    await upsertSession({ id: 's1', label: 's', cwd: '/s' })
    const second = await ask()
    expect((await DELETE(json({}), at(second))).status).toBe(200)
    expect((await listComments()).map((one) => one.id)).toEqual([id])
  })

  it('goes to another session when it is sent again', async () => {
    const id = await ask()
    await removeSession('s1')
    await upsertSession({ id: 's2', label: 's', cwd: '/s' })
    await updateComment(id, { sessionId: 's2' })
    expect((await claim('s2')).text).toContain(id)
  })

  it('keeps a prompt queued while the agent is at its usage limit, and delivers it after', async () => {
    await reportTurn('s1', { limited: {} })
    const id = await ask()
    expect((await claim('s1')).comments).toEqual([])
    expect((await listComments({ page: 'sales' }))[0]?.status).toBe('queued')
    expect((await PATCH(json({ body: 'Updated while limited' }), at(id))).status).toBe(200)
    await reportTurn('s1', { replied: true })
    expect((await claim('s1')).comments.map((comment) => comment.id)).toEqual([id])
    expect((await DELETE(json({}), at(id))).status).toBe(409)
  })

  it('sends a prompt that a limited agent holds to the session it moves to', async () => {
    const id = await ask()
    await claim('s1')
    await replyRoute(json({ author: 'claude', body: 'Which page?' }), at(id))
    await replyRoute(json({ author: 'user', body: 'The cart' }), at(id))
    await claim('s1')
    await reportTurn('s1', { limited: {} })
    await upsertSession({ id: 's2', label: 's', cwd: '/s' })
    expect((await PATCH(json({ sessionId: 's2' }), at(id))).status).toBe(200)
    const claimed = await claim('s2')
    expect(claimed.comments.map((one) => one.id)).toEqual([id])
    expect(claimed.text).toContain('   Claude: Which page?')
    expect(claimed.text).toContain('   NEW You: The cart')
  })

  it('sends a prompt that the agent holds to the session it moves to after Try now', async () => {
    const id = await ask()
    await claim('s1')
    await reportTurn('s1', { limited: {} })
    await reportTurn('s1', { tried: 'prompt' })
    await upsertSession({ id: 's2', label: 's', cwd: '/s' })
    await PATCH(json({ sessionId: 's2' }), at(id))
    expect((await claim('s1')).count).toBe(0)
    expect((await claim('s2')).comments.map((one) => one.id)).toEqual([id])
  })

  it('does not send a prompt again when it moves from an agent that works on it', async () => {
    const id = await ask()
    await claim('s1')
    await upsertSession({ id: 's2', label: 's', cwd: '/s' })
    await PATCH(json({ sessionId: 's2' }), at(id))
    expect((await claim('s2')).count).toBe(0)
  })

  it('loads a comments file and a queued request of an older version', async () => {
    const old = {
      id: 'c_old',
      page: 'sales',
      board: 'Leads',
      file: 'design/Leads.html',
      line: 7,
      element: { tag: 'h1', path: 'h1', text: 'Leads' },
      rect: { x: 0, y: 0, width: 1, height: 1 },
      body: 'Shorter title',
      status: 'queued',
      sessionId: 's1',
      batch: 'b_1',
      replies: [{ author: 'claude', body: 'Which?', at: '2026-01-01T00:00:00.000Z' }],
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    writeFileSync(join(root, 'data', 'comments.json'), JSON.stringify([old]))
    writeFileSync(
      join(root, 'data', 'page-requests.json'),
      JSON.stringify([
        { id: 'p_old', page: 'sales', kind: 'ask', prompt: 'Old prompt', scope: 'board', board: 'Leads', sessionId: 's1', at: old.createdAt, status: 'queued' },
      ]),
    )
    const id = await ask()
    expect((await listComments()).map((one) => one.id)).toEqual([id, 'c_old'])
    const { text, count } = await claim('s1')
    expect(count).toBe(3)
    expect(text).toContain('1. design/Leads.html:7 · h1 "Leads"')
    expect(text).toContain('Old prompt')
    expect(text).toContain('the board Leads')
  })
})

describe('prompt thread card', () => {
  const thread = (extra: Partial<Comment> = {}): Comment => ({
    id: 'p_1',
    page: 'sales',
    board: '',
    file: '',
    line: 0,
    element: { tag: 'prompt', path: '', text: '' },
    rect: { x: 0, y: 0, width: 0, height: 0 },
    body: 'Match the spacing',
    images: [],
    status: 'delivered',
    sessionId: 's1',
    batch: null,
    replies: [],
    prompt: { scope: 'page' },
    createdAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  })
  const session: Session = { id: 's2', label: 's', cwd: '/', lastSeen: '', title: 'Other' }
  const nothing = async () => {}
  const render = (comment: Comment, props: { active?: boolean; sessionEnded?: boolean; sessions?: Session[] } = {}) =>
    renderToStaticMarkup(
      <CommentCard
        comment={comment}
        number={2}
        active={props.active ?? false}
        sessionEnded={props.sessionEnded ?? false}
        scope={{ kind: 'page', names: ['Sales'] }}
        sessions={props.sessions ?? [session]}
        activeSessionId="s2"
        onOpen={() => {}}
        onLocate={() => {}}
        onEdit={nothing}
        onDelete={nothing}
        onResolve={nothing}
        onReply={nothing}
        onRetarget={nothing}
      />,
    )

  it('shows the reply box only on the open thread', () => {
    expect(render(thread())).not.toContain('<textarea')
    expect(render(thread())).toContain('Reply</button>')
    expect(render(thread(), { active: true })).toContain('<textarea')
  })

  it('offers Send again and Discard only when its session ended', () => {
    const queued = thread({ status: 'queued' })
    expect(render(queued)).toContain('Waiting for the agent')
    expect(render(queued)).not.toContain('Not sent')
    const html = render(queued, { sessionEnded: true })
    expect(html).toContain('Not sent')
    expect(html).toContain('Send again')
    expect(html).toContain('Discard')
  })

  it('has no Discard for a reply that was not sent, because the agent has the prompt', () => {
    const reply = { author: 'user' as const, body: 'And the cart', at: '2026-01-02T00:00:00.000Z', seen: false }
    const html = render(thread({ status: 'queued', replies: [reply] }), { sessionEnded: true })
    expect(html).toContain('Send again')
    expect(html).not.toContain('Discard')
  })

  it('says only what Try now does after the limit is lifted', () => {
    const tried: Session = { ...session, id: 's1', tried: { by: 'agent', comments: [] } }
    const html = render(thread({ status: 'queued' }), { sessions: [tried] })
    expect(html).toContain('Trying the agent again.')
    expect(html).not.toContain('Waiting for the agent to receive it.')
  })

  it('stays Queued and says why when the agent is at its usage limit', () => {
    const limited: Session = { ...session, id: 's1', limit: { at: '', comments: ['p_1'] } }
    for (const status of ['queued', 'delivered'] as const) {
      const html = render(thread({ status }), { sessions: [limited] })
      expect(html).toContain('Queued')
      expect(html).toContain('It reached its usage limit.')
      expect(html).not.toContain('Waiting for the agent')
      expect(html).not.toContain('The agent has it')
    }
  })

  it('offers another session for a prompt that waits for a limited agent', () => {
    const limited: Session = { ...session, id: 's1', limit: { at: '', comments: ['p_1'] } }
    for (const status of ['queued', 'delivered'] as const) {
      expect(render(thread({ status }), { sessions: [limited, session] })).toContain('Thread session')
      expect(render(thread({ status }), { sessions: [limited] })).not.toContain('Thread session')
    }
    const open = render(thread(), { active: true, sessions: [limited, session] })
    expect(open.split('aria-label="Thread session"')).toHaveLength(2)
  })

  it('still offers another session after Try now', () => {
    for (const by of ['agent', 'prompt'] as const) {
      const tried: Session = { ...session, id: 's1', tried: { by, comments: ['p_1'] } }
      for (const status of ['queued', 'delivered'] as const) {
        expect(render(thread({ status }), { sessions: [tried, session] })).toContain('Thread session')
      }
    }
  })
})
