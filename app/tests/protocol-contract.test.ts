import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  type AnswerOf,
  type BodyOf,
  EVENTS,
  type EventName,
  type Operation,
  type OperationName,
  OPERATIONS,
  type PathArgs,
  pathOf,
  problem,
  problemsOf,
  PROTOCOL_VERSION,
  REVISION_HEADER,
} from '../src/protocol'

/** The address of a project on another server, such as `http://localhost:3000/api`. The test writes to it. */
const REMOTE = process.env.IRSIM_CONTRACT_URL?.replace(/\/$/, '')
const ROUTES = join(import.meta.dir, '../src/app/api')
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>

/** The route files of the local server, as path segments. A fixed segment goes before a parameter, as in Next.js. */
const routes = readdirSync(ROUTES, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('route.ts'))
  .map((file) => ({ file, parts: file.split('/').slice(0, -1) }))
  .sort((a, b) => Number(a.file.includes('[')) - Number(b.file.includes('[')))

const routeOf = async (path: string, method: string) => {
  const parts = path.split('/').slice(1)
  const route = routes.find(
    (one) => one.parts.length === parts.length && one.parts.every((part, at) => part.startsWith('[') || part === parts[at]),
  )
  if (!route) return null
  const handler = ((await import(join(ROUTES, route.file))) as Record<string, Handler | undefined>)[method]
  const params = Object.fromEntries(
    route.parts.flatMap((part, at) => (part.startsWith('[') ? [[part.slice(1, -1), decodeURIComponent(parts[at] ?? '')]] : [])),
  )
  return handler ? { handler, params } : null
}

const request = async (path: string, init: RequestInit & { method: string }): Promise<Response> => {
  if (REMOTE) return fetch(REMOTE + path, init)
  const found = await routeOf(new URL(path, 'http://x').pathname, init.method)
  if (!found) return new Response(null, { status: 404 })
  return found.handler(new Request(`http://localhost/api${path}`, init), { params: Promise.resolve(found.params) })
}

const json = (method: string, body: unknown): RequestInit & { method: string } => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

/** Calls an operation that must succeed, and checks its body and its answer against the schemas. */
const call = async <N extends OperationName>(name: N, args: PathArgs<N>, body?: BodyOf<N>): Promise<AnswerOf<N>> => {
  const { method, body: shape, status, answer }: Operation = OPERATIONS[name]
  if (shape) expect(problemsOf(shape, body)).toEqual([])
  const response = await request(pathOf(name, ...args), body === undefined ? { method } : json(method, body))
  const data: unknown = await response.json()
  expect({ name, status: response.status, data: response.status === status ? null : data }).toEqual({ name, status, data: null })
  expect(problemsOf(answer ?? {}, data)).toEqual([])
  return data as AnswerOf<N>
}

/** Calls an operation that must fail, and checks that it says why. */
const refused = async (path: string, method: string, body?: unknown): Promise<number> => {
  const response = await request(path, body === undefined ? { method } : json(method, body))
  expect(problemsOf(problem, await response.json())).toEqual([])
  return response.status
}

describe(`the project protocol on ${REMOTE ?? 'the local routes'}`, () => {
  const saved = { design: process.env.IRSIM_DESIGN_DIR, data: process.env.IRSIM_DATA_DIR }
  let dir = ''
  let page: AnswerOf<'pages.read'>
  let board: AnswerOf<'pages.read'>['boards'][number]

  beforeAll(async () => {
    if (!REMOTE) {
      dir = mkdtempSync(join(tmpdir(), 'protocol-contract-'))
      const design = join(dir, 'design')
      mkdirSync(design)
      process.env.IRSIM_DESIGN_DIR = design
      process.env.IRSIM_DATA_DIR = join(dir, 'data')
      for (const name of ['Home', 'Plans']) {
        writeFileSync(join(design, `${name}.html`), `<!doctype html><html><head></head><body><x-dc><h1>${name}</h1></x-dc></body></html>`)
      }
      const boards = ['Home', 'Plans'].map((name, at) => ({
        name,
        title: name,
        x: 600 * at,
        y: 0,
        width: 400,
        height: 300,
        section: 'main',
      }))
      const overrides = { colors: {}, radius: {}, type: {} }
      const sections = [{ id: 'main', title: 'Main', color: 'blue', layout: { mode: 'row' } }]
      writeFileSync(join(design, 'canvas.json'), JSON.stringify({ version: 1, overrides, bindings: {}, pages: [{ id: 'app', title: 'App', sections, boards }] }))
      const { upsertSession } = await import('../src/lib/comments-store')
      await upsertSession({ id: 'contract', label: 'Contract', cwd: dir, agent: 'claude-code' })
    }
    const filled = (await call('pages.list', [])).find(({ boardCount }) => boardCount > 0)
    if (!filled) throw new Error('The project needs a page with a board.')
    page = await call('pages.read', [{ page: filled.id }])
    board = page.boards[0]!
  })

  afterAll(() => {
    if (REMOTE) return
    for (const [name, value] of [['IRSIM_DESIGN_DIR', saved.design], ['IRSIM_DATA_DIR', saved.data]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    rmSync(dir, { recursive: true, force: true })
  })

  const newComment = (): BodyOf<'comments.create'> => ({
    page: page.id,
    board: board.name,
    file: board.file ?? `${board.name}.html`,
    line: 1,
    element: { tag: 'h1', path: 'h1', text: 'Home' },
    rect: { x: 0, y: 0, width: 10, height: 10 },
    view: { width: 390, height: 844, preset: 'phone', scrollX: 0, scrollY: 0 },
    body: 'A comment of the contract test',
  })

  it('says which version it speaks', async () => {
    expect((await call('health', [])).version).toBe(PROTOCOL_VERSION)
  })

  it('reads pages with a revision, and boards', async () => {
    for (const path of [pathOf('pages.list'), pathOf('pages.read', { page: page.id })]) {
      expect((await request(path, { method: 'GET' })).headers.get(REVISION_HEADER)).toBeTruthy()
    }
    expect(await call('boards.find', [{ board: board.name }])).toEqual({ page: page.id, name: board.name })
    const source = await request(pathOf('boards.source', { board: board.name }), { method: 'GET' })
    expect(source.status).toBe(200)
    expect(source.headers.get('content-type')).toContain('text/plain')
    expect(await source.text()).toContain('<')
    const found = await call('search', [])
    expect(found.boards.some(({ name }) => name === board.name)).toBe(true)
    expect(await refused(pathOf('pages.read', { page: 'no page' }), 'GET')).toBe(404)
    expect(await refused(pathOf('boards.find', { board: 'NoSuchBoard' }), 'GET')).toBe(404)
  })

  it('moves a board and moves it back', async () => {
    const read = async () => (await call('pages.read', [{ page: page.id }])).boards.find(({ name }) => name === board.name)
    const { name, x, y, width, height, placed } = board
    await call('layout.edit', [], { page: page.id, boards: [{ name, x: x + 7, y: y + 9 }] })
    expect(await read()).toMatchObject({ x: x + 7, y: y + 9, width, height })
    await call('layout.edit', [], { page: page.id, boards: [{ name, x, y, placed: placed ?? null }] })
    expect(await read()).toMatchObject({ x, y })
    const file = await call('layout.read', [])
    expect(file.pages.some(({ id }) => id === page.id)).toBe(true)
    const wrong = { page: page.id, boards: [{ name: 'NoSuchBoard', x: 0, y: 0 }] }
    expect(await refused(pathOf('layout.edit'), 'PATCH', wrong)).toBe(404)
    expect(await refused(pathOf('layout.edit'), 'PATCH', { boards: [] })).toBe(400)
  })

  // An arrange moves boards that a person placed, so another project is not arranged.
  it.skipIf(!!REMOTE)('arranges a page', async () => {
    await call('layout.edit', [], { page: page.id, boards: [{ name: board.name, x: 40, y: 900 }] })
    const { moves } = await call('layout.arrange', [], { page: page.id })
    expect(moves.map(({ name }) => name)).toContain(board.name)
  })

  it('creates, edits and deletes a comment with an image', async () => {
    const upload = await request(pathOf('images.create'), { method: 'POST', headers: { 'content-type': 'image/png' }, body: PNG })
    expect(upload.status).toBe(OPERATIONS['images.create'].status)
    const image = (await upload.json()) as AnswerOf<'images.create'>
    expect(problemsOf(OPERATIONS['images.create'].answer, image)).toEqual([])
    const picture = await request(pathOf('images.read', { image: image.id }), { method: 'GET' })
    expect(picture.headers.get('content-type')).toBe('image/png')
    const text = await request(pathOf('images.create'), { method: 'POST', headers: { 'content-type': 'image/png' }, body: 'text' })
    expect(text.status).toBe(415)

    const made = await call('comments.create', [], { ...newComment(), images: [image.id] })
    expect(made).toMatchObject({ status: 'draft', images: [image.id], board: board.name })
    expect((await call('comments.edit', [{ comment: made.id }], { body: 'Edited' })).body).toBe('Edited')
    const listed = await call('comments.list', [{}, { page: page.id }])
    expect(listed.find(({ id }) => id === made.id)?.body).toBe('Edited')
    expect(await refused(pathOf('comments.reply', { comment: made.id }), 'POST', { author: 'user', body: 'x' })).toBe(409)
    await call('comments.delete', [{ comment: made.id }])
    expect(await refused(pathOf('comments.delete', { comment: made.id }), 'DELETE')).toBe(404)
    expect(await refused(pathOf('comments.create'), 'POST', { page: page.id })).toBe(400)
  })

  // A sent comment and an approval reach an agent, so another project gets neither.
  it.skipIf(!!REMOTE)('sends a comment, replies to it and resolves it', async () => {
    const [session] = await call('sessions.list', [])
    const made = await call('comments.create', [], newComment())
    expect((await call('comments.send', [], { sessionId: session!.id, page: page.id, ids: [made.id] })).count).toBe(1)
    expect((await call('comments.reply', [{ comment: made.id }], { author: 'user', body: 'More' })).replies).toHaveLength(1)
    expect((await call('comments.edit', [{ comment: made.id }], { status: 'resolved' })).status).toBe('resolved')
  })

  it('refuses an approval of another version', async () => {
    const { hashes } = await call('approvals.list', [{}, { page: page.id }])
    expect(hashes[board.name]).toBeTruthy()
    const body = { page: page.id, board: board.name, hash: 'an older version', sessionId: 'contract' }
    expect(await refused(pathOf('approvals.create'), 'POST', body)).toBe(409)
  })

  it.skipIf(!!REMOTE)('approves one board and several', async () => {
    const { hashes } = await call('approvals.list', [{}, { page: page.id }])
    const hash = hashes[board.name]!
    await call('approvals.create', [], { page: page.id, board: board.name, hash, sessionId: 'contract' })
    await call('approvals.create', [], { page: page.id, boards: [{ board: board.name, hash }], sessionId: 'contract' })
    const { status } = await call('approvals.list', [{}, { page: page.id }])
    expect(status?.[board.name]).toBe('approved')
  })

  it('sends a revision first, then what changed', async () => {
    const response = await request(pathOf('events'), { method: 'GET' })
    expect(response.headers.get('content-type')).toContain('text/event-stream')
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let text = ''
    const next = async (): Promise<{ event: string; data: unknown }> => {
      for (;;) {
        const end = text.indexOf('\n\n')
        if (end === -1) {
          const { done, value } = await reader.read()
          if (done) throw new Error('the events ended')
          text += decoder.decode(value, { stream: true })
          continue
        }
        const lines = text.slice(0, end).split('\n')
        text = text.slice(end + 2)
        const event = lines.find((line) => line.startsWith('event: '))?.slice(7)
        if (event) return { event, data: JSON.parse(lines.find((line) => line.startsWith('data: '))!.slice(6)) }
      }
    }
    const first = await next()
    expect(first.event).toBe('revision')
    expect(problemsOf(EVENTS.revision, first.data)).toEqual([])
    const made = await call('comments.create', [], newComment())
    let seen: Awaited<ReturnType<typeof next>>
    do {
      seen = await next()
      if (seen.event in EVENTS) expect(problemsOf(EVENTS[seen.event as EventName], seen.data)).toEqual([])
    } while (seen.event !== 'comments')
    expect(seen.data).toEqual({ ids: [made.id] })
    await call('comments.delete', [{ comment: made.id }])
    await reader.cancel()
  })
})

describe('the local server and the canvas', () => {
  it('has a route for every operation', async () => {
    const missing: string[] = []
    for (const [name, { method, path }] of Object.entries(OPERATIONS)) {
      if (!(await routeOf(path.replace(/[{}]/g, ''), method))) missing.push(name)
    }
    expect(missing).toEqual([])
  })

  it('names no address outside project.ts', () => {
    const canvas = join(import.meta.dir, '../src/canvas')
    const fixed = readdirSync(canvas, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && file !== 'project.ts')
      .filter((file) => /["'`]\/(?:api|b)(?:\/|["'`])/.test(readFileSync(join(canvas, file), 'utf8')))
    expect(fixed).toEqual([])
  })
})
