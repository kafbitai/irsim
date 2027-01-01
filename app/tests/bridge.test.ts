import { execFile, spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import { WAKE_PROMPT } from '../src/lib/wake-codex'
import type { AddressInfo, Socket } from 'node:net'

import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { agentName, agentOf } from '../src/lib/agents'

const CLI = fileURLToPath(new URL('../../bin/irsim', import.meta.url))
const ROOT = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '')

type Received = { method: string; path: string; body: unknown }

describe('bridge', () => {
  let server: Server
  let port = 0
  const received: Received[] = []
  const claimText = 'Design canvas: 1 comment on page canvas-app (batch b1).'
  let claimed = true
  let claimBody: Record<string, unknown> | null = null
  let servedPublicHost = ''
  let lintReport: unknown = { ok: true, problems: [] }
  let onSessionPost: (() => Promise<void>) | null = null
  let onClaimPost: (() => Promise<void>) | null = null
  const lintProblems = [
    { severity: 'error', file: 'design/canvas.json', path: 'pages[0].boards[0]', rule: 'board-title', message: 'the board has no title', fix: 'irsim lint --fix' },
    { severity: 'warning', file: 'design/Leads.html', path: 'title', rule: 'title-empty', message: 'the title is empty', fix: '' },
  ]

  beforeAll(async () => {
    server = createServer((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk: Buffer) => chunks.push(chunk))
      request.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8')
        const body = raw ? JSON.parse(raw) : null
        received.push({ method: request.method ?? '', path: request.url ?? '', body })
        const json = (value: unknown) => {
          response.writeHead(200, { 'content-type': 'application/json' })
          response.end(JSON.stringify(value))
        }
        if (request.url === '/api/health')
          return json({ ok: true, root: ROOT, ...(servedPublicHost ? { publicHost: servedPublicHost } : {}) })
        if (request.url === '/api/sessions' && request.method === 'POST') {
          if (onSessionPost) {
            const wait = onSessionPost
            onSessionPost = null
    onClaimPost = null
            void wait().then(() => json({ id: (body as { id: string }).id }))
            return
          }
          return json({ id: (body as { id: string }).id })
        }
        if (request.url === '/api/comments/claim' && request.method === 'POST') {
          const replyClaim = () =>
            json(
              claimBody ??
                (claimed
                  ? { count: 1, text: claimText, comments: [], approvals: [] }
                  : { count: 0, comments: [], approvals: [] }),
            )
          if (onClaimPost) {
            const wait = onClaimPost
            onClaimPost = null
            void wait().then(replyClaim)
            return
          }
          return replyClaim()
        }
        if (request.url?.endsWith('/turn')) return json({ ok: true })
        if (request.url === '/api/lint') return json(lintReport)
        if (request.url === '/api/boards/Leads/check' && request.method === 'POST') {
          return json([{ board: 'Leads', ok: true, ms: 5, errors: [], warnings: [] }])
        }
        if (request.url?.startsWith('/api/pages/sales/check') && request.method === 'POST') return json([])
        if (request.url === '/api/comments/release' && request.method === 'POST') {
          return json({ ok: true })
        }
        if (request.url?.startsWith('/api/comments/c_1')) return json({ ok: true })
        if (request.url?.startsWith('/api/sessions/') && request.method === 'DELETE') {
          return json({ ok: true })
        }
        response.writeHead(404, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ error: 'not found' }))
      })
    })
    await new Promise<void>((done) => server.listen(0, done))
    port = (server.address() as AddressInfo).port
  })

  afterAll(async () => {
    await new Promise<void>((done) => server.close(() => done()))
  })

  beforeEach(() => {
    received.length = 0
    claimed = true
    claimBody = null
    servedPublicHost = ''
    lintReport = { ok: true, problems: [] }
    onSessionPost = null
    onClaimPost = null
  })

  const env = () => ({ ...process.env, IRSIM_PORT: String(port) })

  const bridge = (args: string[], input?: string, extraEnv = {}): Promise<string> =>
    new Promise((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [CLI, 'bridge', ...args],
        { encoding: 'utf8', env: { ...env(), ...extraEnv }, cwd: ROOT },
        (error, stdout) => (error ? reject(error) : resolve(stdout)),
      )
      child.stdin?.end(input ?? '')
    })

  it('registers a session with its agent', async () => {
    await bridge(['register', '--agent', 'codex', '--session', 'abc123def', '--cwd', ROOT])
    const post = received.find((one) => one.path === '/api/sessions')
    expect(post?.body).toMatchObject({ id: 'abc123def', agent: 'codex', cwd: ROOT })
    expect((post?.body as { label: string }).label).toBe(`Codex · ${ROOT.split('/').pop()} abc123`)
  })

  it('sends no agent when the caller names none, so the server keeps the known one', async () => {
    await bridge(['tool', '--action', 'open', '--session', 'abc123def', '--cwd', ROOT])
    const post = received.find((one) => one.path === '/api/sessions')
    expect(post?.body).toMatchObject({ id: 'abc123def' })
    expect(post?.body).not.toHaveProperty('agent')
  })

  it('posts the body as a reply before resolving', async () => {
    await bridge(['tool', 'resolve', '--id', 'c_1', '--body', 'Fixed the padding', '--session', 'abc123def'])
    const calls = received.filter(({ path }) => path.startsWith('/api/comments/'))
    expect(calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'POST /api/comments/c_1/reply',
      'PATCH /api/comments/c_1',
    ])
    expect(calls[0]?.body).toMatchObject({ author: 'claude', body: 'Fixed the padding' })
  })

  it('prints the url with the public host, or localhost when it is unset or blank', async () => {
    expect((await bridge(['url'], '', { IRSIM_PUBLIC_HOST: 'my-box' })).trim()).toBe(`http://my-box:${port}`)
    expect((await bridge(['url'], '', { IRSIM_PUBLIC_HOST: '   ' })).trim()).toBe(`http://localhost:${port}`)
    expect((await bridge(['url'], '', { IRSIM_PUBLIC_HOST: '' })).trim()).toBe(`http://localhost:${port}`)
  })

  it('prints the host the server reports when IRSIM_PUBLIC_HOST is auto', async () => {
    servedPublicHost = 'my-box'
    expect((await bridge(['url'], '', { IRSIM_PUBLIC_HOST: 'auto' })).trim()).toBe(`http://my-box:${port}`)
  })

  it('keeps localhost for auto when the server reports no host', async () => {
    expect((await bridge(['url'], '', { IRSIM_PUBLIC_HOST: 'auto', PATH: '' })).trim()).toBe(
      `http://localhost:${port}`,
    )
  })

  it('opens the canvas without a browser opener and without crashing', async () => {
    const out = await bridge(
      ['tool', 'open', '--session', 'abc123def', '--cwd', ROOT],
      '',
      { DISPLAY: ':0', WAYLAND_DISPLAY: '', PATH: '' },
    )
    expect(out.trim()).toBe(`Canvas open at http://localhost:${port}/?session=abc123def, listening for comments.`)
  })

  it('skips the browser opener on a headless host', async () => {
    const out = await bridge(
      ['tool', 'open', '--session', 'abc123def', '--cwd', ROOT],
      '',
      { DISPLAY: '', WAYLAND_DISPLAY: '', PATH: '' },
    )
    expect(out.trim()).toBe(`Canvas open at http://localhost:${port}/?session=abc123def, listening for comments.`)
  })

  it('does not open a browser by default, and opens it only when --open or IRSIM_OPEN=1 is set', async () => {
    const binDir = mkdtempSync(join(tmpdir(), 'irsim-open-stub-'))
    const logFile = join(binDir, 'opened.log')
    const stub = `#!/bin/sh\necho "$1" >> "${logFile}"\n`
    for (const cmd of ['xdg-open', 'open']) {
      const p = join(binDir, cmd)
      writeFileSync(p, stub)
      chmodSync(p, 0o755)
    }
    try {
      const env = { DISPLAY: ':0', WAYLAND_DISPLAY: '', IRSIM_OPEN: '', PATH: `${binDir}:${process.env.PATH ?? ''}` }
      await bridge(['tool', 'open', '--session', 'abc123def', '--cwd', ROOT], '', env)
      expect(existsSync(logFile)).toBe(false)

      await bridge(['tool', 'open', '--open', '--session', 'abc123def', '--cwd', ROOT], '', env)
      await bridge(['tool', 'open', '--session', 'abc123def', '--cwd', ROOT], '', { ...env, IRSIM_OPEN: '1' })
      // Give the detached stub a moment to write the log
      for (let i = 0; i < 20 && (!existsSync(logFile) || readFileSync(logFile, 'utf8').trim().split('\n').length < 2); i++) {
        await new Promise((r) => setTimeout(r, 25))
      }
      const lines = readFileSync(logFile, 'utf8').trim().split('\n')
      expect(lines).toEqual([
        `http://localhost:${port}/?session=abc123def`,
        `http://localhost:${port}/?session=abc123def`,
      ])
    } finally {
      rmSync(binDir, { recursive: true, force: true })
    }
  })

  it('prints the claim text for a listening session', async () => {
    const text = (await bridge(['claim', '--session', 'abc123def', '--cwd', ROOT])).trim()
    expect(text).toBe(claimText)
    expect(received.at(-1)?.body).toEqual({ sessionId: 'abc123def' })
  })

  it('releases the ids of a claim that was not delivered', async () => {
    const claimed = {
      count: 3,
      text: claimText,
      comments: [{ id: 'c_1', newReplies: [{ at: '2026-11-08T10:00:00.000Z' }] }, { id: 'c_2' }],
      approvals: [{ id: 'a_1' }],
      variants: [{ id: 'v_1' }],
      pages: [{ id: 'p_1' }],
    }
    await bridge(['release', '--session', 'abc123def', '--cwd', ROOT, '--claim', JSON.stringify(claimed)])
    const release = received.find((one) => one.path === '/api/comments/release')
    expect(release?.method).toBe('POST')
    expect(release?.body).toEqual({
      sessionId: 'abc123def',
      comments: ['c_1', 'c_2'],
      approvals: ['a_1'],
      variants: ['v_1'],
      pages: ['p_1'],
      replies: [{ comment: 'c_1', at: '2026-11-08T10:00:00.000Z' }],
    })
  })

  it('forces Codex to continue when the canvas has comments', async () => {
    const out = await bridge(
      ['hook', 'codex', 'Stop'],
      JSON.stringify({ session_id: 'abc123def', cwd: ROOT, stop_hook_active: false }),
    )
    expect(JSON.parse(out)).toEqual({ decision: 'block', reason: claimText })
  })

  describe('Codex usage limit', () => {
    const hook = (extra: Record<string, unknown>) =>
      bridge(
        ['hook', 'codex', 'PostModelRequest'],
        JSON.stringify({ session_id: 'abc123def', cwd: ROOT, ...extra }),
      )
    const turns = () => received.filter((one) => one.path === '/api/sessions/abc123def/turn').map((one) => one.body)

    it('reports a plan limit and claims nothing', async () => {
      const out = await hook({ status: 'failed', error: 'You’ve hit your usage limit. Try again later.' })
      expect(JSON.parse(out)).toEqual({})
      expect(turns()).toEqual([{ limited: {} }])
      expect(received.some((one) => one.path === '/api/comments/claim')).toBe(false)
    })

    it('reports a request that worked, which ends the limit', async () => {
      await hook({ status: 'completed', error: null })
      expect(turns()).toEqual([{ replied: true }])
    })

    it('reports nothing for another error, a cancelled request or a subagent', async () => {
      await hook({ status: 'failed', error: 'Selected model is at capacity. Please try a different model.' })
      await hook({ status: 'cancelled', error: null })
      await hook({ status: 'failed', error: 'You’ve hit your usage limit. Try again later.', agent_id: 'a1' })
      expect(turns()).toEqual([])
    })
  })

  describe('usage limit reports of a connector', () => {
    const turns = () => received.filter((one) => one.path === '/api/sessions/abc123def/turn').map((one) => one.body)
    const turn = (...args: string[]) => bridge(['turn', '--session', 'abc123def', '--cwd', ROOT, ...args])

    it('a Codex prompt does not end the limit, because its turn can still fail', async () => {
      await bridge(
        ['hook', 'codex', 'UserPromptSubmit'],
        JSON.stringify({ session_id: 'abc123def', cwd: ROOT, prompt: 'go on' }),
      )
      expect(turns()).toEqual([])
    })

    it('a design_canvas call of the agent ends the limit, the /irsim command does not', async () => {
      await bridge(['tool', '--action', 'open', '--session', 'abc123def', '--agent', 'pi', '--cwd', ROOT])
      expect(turns()).toEqual([])
      await bridge(['tool', '--action', 'lint', '--session', 'abc123def', '--cwd', ROOT])
      expect(turns()).toEqual([{ replied: true }])
    })

    it('turn passes on a plan limit, and nothing for another failure', async () => {
      expect((await turn('--failed', JSON.stringify({ type: 'provider.go-limit' }))).trim()).toBe('limited')
      expect((await turn('--failed', JSON.stringify({ type: 'provider.rate-limit' }))).trim()).toBe('')
      expect(turns()).toEqual([{ limited: {} }])
      await turn('--replied', '--finished')
      expect(turns()[1]).toEqual({ replied: true, finished: true, tried: false })
      await turn('--tried')
      expect(turns()[2]).toEqual({ replied: false, finished: false, tried: true })
    })
  })

  it('respects an active Codex stop hook', async () => {
    const out = await bridge(
      ['hook', 'codex', 'Stop'],
      JSON.stringify({ session_id: 'abc123def', cwd: ROOT, stop_hook_active: true }),
    )
    expect(JSON.parse(out)).toEqual({})
  })

  it('drops a Codex wake only when nothing is queued any more', async () => {
    const wake = async (prompt: string) =>
      JSON.parse(
        await bridge(
          ['hook', 'codex', 'UserPromptSubmit'],
          JSON.stringify({ session_id: 'abc123def', cwd: ROOT, prompt }),
        ),
      )
    expect((await wake(WAKE_PROMPT)).hookSpecificOutput.additionalContext).toBe(claimText)
    claimed = false
    expect((await wake(WAKE_PROMPT)).decision).toBe('block')
    expect(await wake('go on')).toEqual({})
  })

  it('adds comments to a Codex user prompt as context', async () => {
    const out = await bridge(
      ['hook', 'codex', 'UserPromptSubmit'],
      JSON.stringify({ session_id: 'abc123def', cwd: ROOT, prompt: 'go on' }),
    )
    expect(JSON.parse(out)).toEqual({
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: claimText },
    })
  })

  it('does nothing when the canvas is not running', async () => {
    const out = await bridge(
      ['hook', 'codex', 'Stop'],
      JSON.stringify({ session_id: 'abc', cwd: ROOT }),
      { IRSIM_PORT: '1' },
    )
    expect(JSON.parse(out)).toEqual({})
  })

  it('lists the lint problems as one line each with a count', async () => {
    lintReport = { ok: false, problems: lintProblems }
    const out = (await bridge(['tool', 'lint', '--cwd', ROOT])).trim().split('\n')
    expect(out).toEqual([
      'error design/canvas.json pages[0].boards[0] board-title: the board has no title (fix: irsim lint --fix)',
      'warning design/Leads.html title title-empty: the title is empty',
      '1 error, 1 warning',
    ])
  })

  it('says the design folder passes the lint when there are no problems', async () => {
    expect((await bridge(['tool', 'lint', '--cwd', ROOT])).trim()).toBe('The design folder passes the lint.')
  })

  it('puts the lint problems before the check output', async () => {
    lintReport = { ok: false, problems: lintProblems }
    const out = (await bridge(['tool', 'check', '--board', 'Leads', '--cwd', ROOT])).trim()
    expect(out).toBe(
      [
        'Format problems:',
        'error design/canvas.json pages[0].boards[0] board-title: the board has no title (fix: irsim lint --fix)',
        'warning design/Leads.html title title-empty: the title is empty',
        'Leads ok 5 ms · no screenshot',
      ].join('\n'),
    )
    expect(received.map(({ path }) => path)).toContain('/api/lint')
  })

  it('counts the warnings of boards that were not checked', async () => {
    lintReport = {
      ok: true,
      problems: [{ severity: 'warning', file: 'design/Other.html', path: '', rule: 'board-preview', message: 'no preview', fix: '' }],
    }
    const out = (await bridge(['tool', 'check', '--board', 'Leads', '--cwd', ROOT])).trim()
    expect(out).toBe(
      ['Format problems:', '1 other warning, run design_canvas lint to list them', 'Leads ok 5 ms · no screenshot'].join('\n'),
    )
  })

  it('asks for the rest of a page check only with --rest', async () => {
    const paths = () => received.map(({ path }) => path).filter((path) => path.startsWith('/api/pages/sales/check'))
    await bridge(['tool', 'check', '--page', 'sales', '--cwd', ROOT])
    await bridge(['tool', 'check', '--page', 'sales', '--rest', '--cwd', ROOT])
    expect(paths()).toEqual(['/api/pages/sales/check?rest=0', '/api/pages/sales/check?rest=1'])
  })

  it('adds the irsim skills to a Codex session start', async () => {
    const out = JSON.parse(
      await bridge(['hook', 'codex', 'SessionStart'], JSON.stringify({ session_id: 'abc123def', cwd: ROOT })),
    )
    expect(out.hookSpecificOutput.hookEventName).toBe('SessionStart')
    expect(out.hookSpecificOutput.additionalContext).toContain('`irsim-design` skill')
    expect(out.hookSpecificOutput.additionalContext).toContain('`irsim-workflow` skill')
    expect(out.hookSpecificOutput.additionalContext).toContain('irsim lint')
  })

  describe('Codex stop with lint errors', () => {
    const session = `lint-stop-${process.pid}`
    let project = ''
    const canvas = () => join(project, 'design', 'canvas.json')
    const touch = (seconds: number) => utimesSync(canvas(), seconds, seconds)
    beforeEach(() => {
      project = mkdtempSync(join(tmpdir(), 'irsim-stop-'))
      mkdirSync(join(project, 'design'))
      writeFileSync(join(project, '.irsim.json'), '{}')
      writeFileSync(canvas(), '{}')
      touch(1_000)
    })
    afterEach(() => rmSync(project, { recursive: true, force: true }))
    const start = () =>
      bridge(['hook', 'codex', 'SessionStart'], JSON.stringify({ session_id: session, cwd: project }))
    const stop = async (extra = {}) =>
      JSON.parse(await bridge(['hook', 'codex', 'Stop'], JSON.stringify({ session_id: session, cwd: project, ...extra })))

    it('blocks the stop with the problems, at most twice per session', async () => {
      claimed = false
      lintReport = { ok: false, problems: lintProblems }
      await start()
      touch(2_000)
      const first = await stop()
      expect(first.decision).toBe('block')
      expect(first.reason).toContain('error design/canvas.json')
      expect(first.reason.endsWith('Fix these, then stop.')).toBe(true)
      expect((await stop()).decision).toBe('block')
      expect(await stop()).toEqual({})
    })

    it('records the start mark and returns the context when the canvas is down', async () => {
      claimed = false
      lintReport = { ok: false, problems: lintProblems }
      const out = JSON.parse(
        await bridge(['hook', 'codex', 'SessionStart'], JSON.stringify({ session_id: session, cwd: project }), { IRSIM_PORT: '1' }),
      )
      expect(out.hookSpecificOutput.additionalContext).toContain('`irsim-design` skill')
      expect(received.some(({ path }) => path === '/api/sessions')).toBe(false)
      touch(2_000)
      expect((await stop()).decision).toBe('block')
    })

    it('returns nothing on a session start in a folder without an irsim project', async () => {
      const bare = mkdtempSync(join(tmpdir(), 'irsim-bare-'))
      try {
        const out = await bridge(['hook', 'codex', 'SessionStart'], JSON.stringify({ session_id: session, cwd: bare }), { IRSIM_PORT: '1' })
        expect(JSON.parse(out)).toEqual({})
      } finally {
        rmSync(bare, { recursive: true, force: true })
      }
    })

    it('does not block when the design folder is unchanged since the session start', async () => {
      claimed = false
      lintReport = { ok: false, problems: lintProblems }
      await start()
      expect(await stop()).toEqual({})
    })

    it('does not block a session that has no start record', async () => {
      claimed = false
      lintReport = { ok: false, problems: lintProblems }
      touch(2_000)
      expect(await stop()).toEqual({})
    })

    it('keeps the comments first and ignores a lint with only warnings', async () => {
      lintReport = { ok: false, problems: lintProblems }
      await start()
      touch(2_000)
      expect(await stop()).toEqual({ decision: 'block', reason: claimText })
      claimed = false
      lintReport = { ok: true, problems: [lintProblems[1]] }
      expect(await stop()).toEqual({})
      lintReport = { ok: false, problems: lintProblems }
      expect(await stop({ stop_hook_active: true })).toEqual({})
    })
  })

  it('does not claim comments before a model request, because Codex drops that output', async () => {
    const hook = (event: string) =>
      bridge(['hook', 'codex', event], JSON.stringify({ session_id: 'abc123def', cwd: ROOT }))
    expect(JSON.parse(await hook('PreModelRequest'))).toEqual({})
    expect(received.some((one) => one.path === '/api/sessions')).toBe(true)
    expect(received.some((one) => one.path === '/api/comments/claim')).toBe(false)
    expect(JSON.parse(await hook('Stop'))).toEqual({ decision: 'block', reason: claimText })
  })

  it('does not pause a Codex session on stop, so its next hook registers it again', async () => {
    const project = mkdtempSync(join(tmpdir(), 'irsim-codex-stop-'))
    try {
      mkdirSync(join(project, 'design'))
      writeFileSync(join(project, '.irsim.json'), '{}')
      writeFileSync(join(project, 'design', 'canvas.json'), '{}')
      const session = `codex-stop-${process.pid}`
      expect((await bridge(['tool', 'stop', '--session', session, '--cwd', project])).trim()).toBe(
        'Stopped listening for irsim comments.',
      )
      expect(received.some((one) => one.method === 'DELETE' && one.path === `/api/sessions/${session}`)).toBe(true)
      const out = JSON.parse(
        await bridge(['hook', 'codex', 'UserPromptSubmit'], JSON.stringify({ session_id: session, cwd: project })),
      )
      expect(out.hookSpecificOutput.additionalContext).toBe(claimText)
    } finally {
      rmSync(project, { recursive: true, force: true })
    }
  })

  describe('Codex SessionEnd', () => {
    let project = ''
    const cleanupServers: Array<() => Promise<void>> = []

    const startMockCanvas = async ({
      root = project,
      stallDelete = false,
      healthResponse,
    }: {
      root?: string
      stallDelete?: boolean
      healthResponse?: { status?: number; body: unknown }
    } = {}) => {
      const requests: string[] = []
      const sockets = new Set<Socket>()
      const mock = createServer((req, res) => {
        requests.push(`${req.method ?? ''} ${req.url ?? ''}`)
        if (req.url === '/api/health') {
          const status = healthResponse?.status ?? 200
          const body = healthResponse ? healthResponse.body : { ok: true, root }
          res.writeHead(status, { 'content-type': 'application/json' })
          res.end(JSON.stringify(body))
          return
        }
        if (req.url?.startsWith('/api/sessions/') && req.method === 'DELETE') {
          if (stallDelete) return
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: true }))
          return
        }
        res.writeHead(404)
        res.end()
      })
      mock.on('connection', (socket) => {
        sockets.add(socket)
        socket.on('close', () => sockets.delete(socket))
      })
      await new Promise<void>((done) => mock.listen(0, '127.0.0.1', done))
      const mockPort = (mock.address() as AddressInfo).port
      const close = () => {
        for (const socket of sockets) socket.destroy()
        return new Promise<void>((done) => mock.close(() => done()))
      }
      cleanupServers.push(close)
      return { port: mockPort, requests }
    }

    beforeEach(() => {
      project = realpathSync(mkdtempSync(join(tmpdir(), 'irsim-codex-end-')))
      writeFileSync(join(project, '.irsim.json'), '{}')
    })

    afterEach(async () => {
      while (cleanupServers.length > 0) {
        const close = cleanupServers.pop()
        if (close) await close()
      }
      rmSync(project, { recursive: true, force: true })
    })

    it('checks health before unregistering a session via IRSIM_PORT', async () => {
      const out = await bridge(
        ['hook', 'codex', 'SessionEnd'],
        JSON.stringify({ session_id: 'codex-end-1', cwd: ROOT }),
      )
      expect(JSON.parse(out)).toEqual({})
      expect(received.map(({ method, path }) => `${method} ${path}`)).toEqual([
        'GET /api/health',
        'DELETE /api/sessions/codex-end-1',
      ])
    })

    it('skips DELETE when IRSIM_PORT or DESIGN_PORT points to a non-irsim service', async () => {
      const nonCanvas = await startMockCanvas({ healthResponse: { status: 200, body: { ok: true } } })
      const out1 = await bridge(
        ['hook', 'codex', 'SessionEnd'],
        JSON.stringify({ session_id: 'codex-end-nonirsim-1', cwd: ROOT }),
        { IRSIM_PORT: String(nonCanvas.port), DESIGN_PORT: '' },
      )
      expect(JSON.parse(out1)).toEqual({})
      expect(nonCanvas.requests).toEqual(['GET /api/health'])

      const failingHealth = await startMockCanvas({
        healthResponse: { status: 404, body: { error: 'not found' } },
      })
      const out2 = await bridge(
        ['hook', 'codex', 'SessionEnd'],
        JSON.stringify({ session_id: 'codex-end-nonirsim-2', cwd: ROOT }),
        { IRSIM_PORT: '', DESIGN_PORT: String(failingHealth.port) },
      )
      expect(JSON.parse(out2)).toEqual({})
      expect(failingHealth.requests).toEqual(['GET /api/health'])
    })

    it('returns {} without requests when session id is missing', async () => {
      const out = await bridge(
        ['hook', 'codex', 'SessionEnd'],
        JSON.stringify({ cwd: ROOT }),
        { IRSIM_SESSION: '' },
      )
      expect(JSON.parse(out)).toEqual({})
      expect(received).toEqual([])
    })

    it('uses .irsim/port when it serves the project root', async () => {
      const mock = await startMockCanvas({ root: project })
      mkdirSync(join(project, '.irsim'), { recursive: true })
      writeFileSync(join(project, '.irsim', 'port'), `${mock.port}\n`)
      const out = await bridge(
        ['hook', 'codex', 'SessionEnd'],
        JSON.stringify({ session_id: 'codex-end-2', cwd: project }),
        { IRSIM_PORT: '', DESIGN_PORT: '' },
      )
      expect(JSON.parse(out)).toEqual({})
      expect(mock.requests).toEqual(['GET /api/health', 'DELETE /api/sessions/codex-end-2'])
    })

    it('skips DELETE when .irsim/port points to another project root', async () => {
      const mock = await startMockCanvas({ root: join(project, 'other') })
      mkdirSync(join(project, '.irsim'), { recursive: true })
      writeFileSync(join(project, '.irsim', 'port'), `${mock.port}\n`)
      const out = await bridge(
        ['hook', 'codex', 'SessionEnd'],
        JSON.stringify({ session_id: 'codex-end-3', cwd: project }),
        { IRSIM_PORT: '', DESIGN_PORT: '' },
      )
      expect(JSON.parse(out)).toEqual({})
      expect(mock.requests).toEqual(['GET /api/health'])
    })

    it('skips DELETE when .irsim/port answers non-2xx on health', async () => {
      const mock = await startMockCanvas({
        healthResponse: { status: 503, body: { ok: true, root: project } },
      })
      mkdirSync(join(project, '.irsim'), { recursive: true })
      writeFileSync(join(project, '.irsim', 'port'), `${mock.port}\n`)
      const out = await bridge(
        ['hook', 'codex', 'SessionEnd'],
        JSON.stringify({ session_id: 'codex-end-503', cwd: project }),
        { IRSIM_PORT: '', DESIGN_PORT: '' },
      )
      expect(JSON.parse(out)).toEqual({})
      expect(mock.requests).toEqual(['GET /api/health'])
    })

    it('returns {} without requests when .irsim/port does not exist', async () => {
      const started = Date.now()
      const out = await bridge(
        ['hook', 'codex', 'SessionEnd'],
        JSON.stringify({ session_id: 'codex-end-4', cwd: project }),
        { IRSIM_PORT: '', DESIGN_PORT: '' },
      )
      expect(Date.now() - started).toBeLessThan(2_500)
      expect(JSON.parse(out)).toEqual({})
      expect(received).toEqual([])
    })

    it('skips git rev-parse in a directory without .irsim.json and resolves a .git ancestor port', async () => {
      const bare = realpathSync(mkdtempSync(join(tmpdir(), 'irsim-codex-nogit-')))
      try {
        const fakeBin = join(bare, 'fake-bin')
        mkdirSync(fakeBin)
        writeFileSync(join(fakeBin, 'git'), `#!${process.execPath}\nsetTimeout(() => {}, 5000)\n`)
        chmodSync(join(fakeBin, 'git'), 0o755)
        const hookEnv = {
          IRSIM_PORT: '',
          DESIGN_PORT: '',
          PATH: `${fakeBin}:${process.env.PATH ?? ''}`,
        }

        const startedNoGit = Date.now()
        const outNoGit = await bridge(
          ['hook', 'codex', 'SessionEnd'],
          JSON.stringify({ session_id: 'codex-end-bare', cwd: bare }),
          hookEnv,
        )
        expect(Date.now() - startedNoGit).toBeLessThan(2_500)
        expect(JSON.parse(outNoGit)).toEqual({})

        mkdirSync(join(bare, '.git'))
        mkdirSync(join(bare, 'sub'), { recursive: true })
        const mock = await startMockCanvas({ root: bare })
        mkdirSync(join(bare, '.irsim'), { recursive: true })
        writeFileSync(join(bare, '.irsim', 'port'), `${mock.port}\n`)

        const startedGit = Date.now()
        const outGit = await bridge(
          ['hook', 'codex', 'SessionEnd'],
          JSON.stringify({ session_id: 'codex-end-nogit', cwd: join(bare, 'sub') }),
          hookEnv,
        )
        expect(Date.now() - startedGit).toBeLessThan(2_500)
        expect(JSON.parse(outGit)).toEqual({})
        expect(mock.requests).toEqual(['GET /api/health', 'DELETE /api/sessions/codex-end-nogit'])
      } finally {
        rmSync(bare, { recursive: true, force: true })
      }
    })

    it('aborts a stalled DELETE within the fast timeout and returns {}', async () => {
      const mock = await startMockCanvas({ root: project, stallDelete: true })
      mkdirSync(join(project, '.irsim'), { recursive: true })
      writeFileSync(join(project, '.irsim', 'port'), `${mock.port}\n`)
      const started = Date.now()
      const out = await bridge(
        ['hook', 'codex', 'SessionEnd'],
        JSON.stringify({ session_id: 'codex-end-hang', cwd: project }),
        { IRSIM_PORT: '', DESIGN_PORT: '' },
      )
      expect(Date.now() - started).toBeLessThan(2_500)
      expect(JSON.parse(out)).toEqual({})
      expect(mock.requests).toEqual(['GET /api/health', 'DELETE /api/sessions/codex-end-hang'])
    })
  })

  const mcp = (
    agent: string,
    input: unknown[],
    extraEnv = {},
    cwd = ROOT,
  ): Promise<Array<{ result: any }>> =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [CLI, 'bridge', 'mcp', '--agent', agent], {
        cwd,
        env: { ...env(), ...extraEnv },
      })
      let out = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk) => (out += chunk))
      child.on('error', reject)
      child.on('close', () => resolve(out.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))))
      child.stdin.end(`${input.map((one) => JSON.stringify(one)).join('\n')}\n`)
    })

  // An Antigravity MCP server in a temp project with its own cache and agy pid, so a test never
  // reads or deletes the session file of a real agy that runs the tests.
  const isolatedAgy = () => {
    const dir = mkdtempSync(join(tmpdir(), 'irsim-agy-mcp-'))
    return {
      dir,
      env: { IRSIM_CACHE_DIR: join(dir, 'cache'), IRSIM_ANTIGRAVITY_PID: `test-${process.pid}` },
      done: () => rmSync(dir, { recursive: true, force: true }),
    }
  }

  it('refuses an action the agent does not list', async () => {
    const [out] = await mcp('codex', [
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'design_canvas', arguments: { action: 'stop' } } },
    ])
    expect((out.result as { isError?: boolean }).isError).toBe(true)
    expect(received.some(({ method }) => method === 'DELETE')).toBe(false)
  })

  it('takes the Antigravity session off the canvas when agy stops the MCP server with a signal', async () => {
    const agy = isolatedAgy()
    const child = spawn(process.execPath, [CLI, 'bridge', 'mcp', '--agent', 'antigravity'], {
      cwd: agy.dir,
      env: { ...env(), ...agy.env, ANTIGRAVITY_CONVERSATION_ID: 'agy-signal-1' },
    })
    try {
      const closed = new Promise<number | null>((done, fail) => {
        child.on('error', fail)
        child.on('close', (code) => done(code))
      })
      // Wait for the first answer, so the server is up, then stop it while stdin is still open.
      await new Promise<void>((ready, fail) => {
        child.on('error', fail)
        child.on('close', () => fail(new Error('the MCP server exited before it answered')))
        child.stdout.once('data', () => ready())
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n`)
      })
      child.kill('SIGTERM')
      expect(await closed).toBe(143)
      expect(received.some((one) => one.method === 'DELETE' && one.path === '/api/sessions/agy-signal-1')).toBe(true)
    } finally {
      child.kill('SIGKILL')
      agy.done()
    }
  })

  it('lists stop only for Antigravity', async () => {
    const agy = isolatedAgy()
    const list = [{ jsonrpc: '2.0', id: 1, method: 'tools/list' }]
    const actions = async (agent: string, extraEnv = {}, cwd = ROOT) =>
      (await mcp(agent, list, extraEnv, cwd))[0].result.tools[0].inputSchema.properties.action.enum as string[]
    try {
      expect(await actions('codex')).not.toContain('stop')
      expect(await actions('antigravity', agy.env, agy.dir)).toContain('stop')
    } finally {
      agy.done()
    }
  })

  it('takes the Antigravity session off the canvas when agy closes the MCP server', async () => {
    const agy = isolatedAgy()
    try {
      await mcp('antigravity', [], { ...agy.env, ANTIGRAVITY_CONVERSATION_ID: 'agy-exit-1' }, agy.dir)
    } finally {
      agy.done()
    }
    expect(received.some((one) => one.method === 'DELETE' && one.path === '/api/sessions/agy-exit-1')).toBe(true)
  })

  it('serves design_canvas over MCP', () => {
    const out = spawnSync(process.execPath, [CLI, 'bridge', 'mcp'], {
      encoding: 'utf8',
      cwd: ROOT,
      env: env(),
      input: [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
        '',
      ].join('\n'),
    })
    const lines = out.stdout.trim().split('\n').map((line) => JSON.parse(line))
    expect(lines[0].result.serverInfo.name).toBe('irsim')
    expect(lines[1].result.tools[0].name).toBe('design_canvas')
    expect(lines[1].result.tools[0].inputSchema.properties.action.enum).toContain('check')
    expect(lines[1].result.tools[0].inputSchema.properties.action.enum).toContain('lint')
    expect(lines[1].result.tools[0].inputSchema.properties.action.enum).not.toContain('stop')
    expect(lines[1].result.tools[0].inputSchema.properties.open.type).toBe('boolean')
  })

  it('requires boolean open: true on MCP open and ignores false or string values', async () => {
    const binDir = mkdtempSync(join(tmpdir(), 'irsim-mcp-open-stub-'))
    const logFile = join(binDir, 'opened.log')
    const stub = `#!/bin/sh\necho "$1" >> "${logFile}"\n`
    for (const cmd of ['xdg-open', 'open']) {
      const p = join(binDir, cmd)
      writeFileSync(p, stub)
      chmodSync(p, 0o755)
    }
    try {
      const testEnv = {
        DISPLAY: ':0',
        WAYLAND_DISPLAY: '',
        IRSIM_OPEN: '',
        IRSIM_SESSION: 'mcp-open-1',
        PATH: `${binDir}:${process.env.PATH ?? ''}`,
      }
      await mcp(
        'codex',
        [
          { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'design_canvas', arguments: { action: 'open', open: false } } },
          { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'design_canvas', arguments: { action: 'open', open: 'false' } } },
          { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'design_canvas', arguments: { action: 'open', open: 'true' } } },
        ],
        testEnv,
      )
      expect(existsSync(logFile)).toBe(false)

      await mcp(
        'codex',
        [{ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'design_canvas', arguments: { action: 'open', open: true } } }],
        testEnv,
      )
      for (let i = 0; i < 20 && !existsSync(logFile); i++) {
        await new Promise((r) => setTimeout(r, 25))
      }
      const lines = readFileSync(logFile, 'utf8').trim().split('\n')
      expect(lines).toEqual([`http://localhost:${port}/?session=mcp-open-1`])
    } finally {
      rmSync(binDir, { recursive: true, force: true })
    }
  })

  it('normalizes --agent on mcp and keeps the codex default when empty', async () => {
    const registeredAgent = async (agent: string) => {
      received.length = 0
      await mcp(
        agent,
        [{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'design_canvas', arguments: { action: 'open' } } }],
        { IRSIM_SESSION: 'mcp-agent-1', PATH: '' },
      )
      const post = received.find((one) => one.path === '/api/sessions')
      return (post?.body as { agent?: string } | undefined)?.agent
    }
    expect(await registeredAgent('')).toBe('codex')
    expect(await registeredAgent('unknown-agent')).toBe('other')
  })

  describe('Antigravity hooks', () => {
    const session = `agy-${process.pid}`
    let project = ''
    const canvas = () => join(project, 'design', 'canvas.json')
    const touch = (seconds: number) => utimesSync(canvas(), seconds, seconds)
    const agyEnv = () => ({ IRSIM_CACHE_DIR: join(project, 'cache'), IRSIM_ANTIGRAVITY_PID: `test-${process.pid}` })
    beforeEach(() => {
      project = mkdtempSync(join(tmpdir(), 'irsim-agy-'))
      mkdirSync(join(project, 'design'))
      writeFileSync(join(project, '.irsim.json'), '{}')
      writeFileSync(canvas(), '{}')
      touch(1_000)
    })
    afterEach(() => rmSync(project, { recursive: true, force: true }))
    const hook = async (event: string, extra: Record<string, unknown> = {}, extraEnv = {}) =>
      JSON.parse(
        await bridge(
          ['hook', 'antigravity', event],
          JSON.stringify({ conversationId: session, cwd: project, ...extra }),
          { ...agyEnv(), ...extraEnv },
        ),
      )

    it('registers Antigravity on SessionStart and injects the skills context', async () => {
      const out = await hook('SessionStart')
      expect(out.injectSteps[0].systemMessage.systemMessage).toContain('`irsim-design` skill')
      expect(out.injectSteps[0].systemMessage.systemMessage).toContain('`irsim-workflow` skill')
      const post = received.find((one) => one.path === '/api/sessions')
      expect((post?.body as { label?: string } | undefined)?.label).toBe(`Antigravity · ${project.split('/').at(-1)} ${session.slice(0, 6)}`)
    })

    it('delivers comments on PreInvocation and pauses after stop', async () => {
      await hook('SessionStart')
      const before = await hook('PreInvocation')
      expect(before).toEqual({ injectSteps: [{ systemMessage: { systemMessage: claimText } }] })
      const stopped = (await bridge(['tool', 'stop', '--agent', 'antigravity', '--cwd', project], '', agyEnv())).trim()
      expect(stopped).toBe('Stopped listening for irsim comments.')
      expect(received.some((one) => one.method === 'DELETE' && one.path === `/api/sessions/${session}`)).toBe(true)
      expect(await hook('PreInvocation')).toEqual({})
      expect(await hook('Stop')).toEqual({})
    })

    it('keeps a stopped conversation paused when it starts again', async () => {
      await hook('SessionStart')
      await bridge(['tool', 'stop', '--agent', 'antigravity', '--cwd', project], '', agyEnv())
      received.length = 0
      await hook('SessionStart')
      expect(received.some(({ path }) => path === '/api/sessions')).toBe(false)
      expect(await hook('PreInvocation')).toEqual({})
    })

    const inAgy = (pid: string) => ({ IRSIM_ANTIGRAVITY_PID: pid, IRSIM_CACHE_DIR: join(project, 'cache') })

    it('keeps one session per agy process, so stop acts on its own conversation', async () => {
      await hook('SessionStart', { conversationId: 'conv-a' }, inAgy('111'))
      await hook('SessionStart', { conversationId: 'conv-b' }, inAgy('222'))
      await hook('PreInvocation', { conversationId: 'conv-b' }, inAgy('222'))
      const dir = join(project, 'cache', 'antigravity-sessions')
      expect(readdirSync(dir).sort()).toEqual(['111', '222'])
      expect(JSON.parse(readFileSync(join(dir, '111'), 'utf8')).session).toBe('conv-a')
      received.length = 0
      await bridge(['tool', 'stop', '--agent', 'antigravity', '--cwd', project], '', inAgy('111'))
      expect(received.filter(({ method }) => method === 'DELETE').map(({ path }) => path)).toEqual([
        '/api/sessions/conv-a',
      ])
      expect(await hook('PreInvocation', { conversationId: 'conv-a' }, inAgy('111'))).toEqual({})
      expect(await hook('PreInvocation', { conversationId: 'conv-b' }, inAgy('222'))).toEqual({
        injectSteps: [{ systemMessage: { systemMessage: claimText } }],
      })
    })

    it('stops the conversation the hooks saw last, from any MCP working folder', async () => {
      await hook('SessionStart', { conversationId: 'conv-new' }, inAgy('333'))
      received.length = 0
      // The MCP server runs in the repo folder, not the project, and its env var is stale.
      const [out] = await mcp(
        'antigravity',
        [{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'design_canvas', arguments: { action: 'stop' } } }],
        { ...inAgy('333'), ANTIGRAVITY_CONVERSATION_ID: 'conv-old' },
      )
      expect((out.result as { content: Array<{ text: string }> }).content[0].text).toBe(
        'Stopped listening for irsim comments.',
      )
      const deleted = received.filter(({ method }) => method === 'DELETE').map(({ path }) => path)
      expect(deleted).toContain('/api/sessions/conv-new')
      expect(deleted).not.toContain('/api/sessions/conv-old')
      // The MCP server exited, so the file of its agy pid is gone; the pause stays.
      expect(readdirSync(join(project, 'cache', 'antigravity-sessions'))).not.toContain('333')
      expect(await hook('PreInvocation', { conversationId: 'conv-new' }, inAgy('333'))).toEqual({})
    })

    it('reports a hard quota on Stop, and only an answered turn ends it', async () => {
      const turns = () => received.filter((one) => one.path === `/api/sessions/${session}/turn`).map((one) => one.body)
      await hook('SessionStart')
      await hook('Stop', { terminationReason: 'ERROR', error: 'Individual quota reached. Resets later.' })
      await hook('Stop', { terminationReason: 'ERROR', error: 'MODEL_CAPACITY_EXHAUSTED' })
      expect(turns()).toEqual([{ limited: {} }])
      await hook('PreInvocation')
      await hook('Stop', { terminationReason: 'NO_TOOL_CALL' })
      expect(turns().slice(1)).toEqual([{ replied: true, finished: true }])
    })

    it('a design_canvas call over MCP ends the limit', async () => {
      await hook('SessionStart', { conversationId: 'conv-new' }, inAgy('444'))
      received.length = 0
      const call = { name: 'design_canvas', arguments: { action: 'lint', cwd: project } }
      await mcp('antigravity', [{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: call }], inAgy('444'))
      expect(received.find((one) => one.path === '/api/sessions/conv-new/turn')?.body).toEqual({ replied: true })
    })

    it('continues on Stop when comments or lint errors exist and respects continuationActive and cancellation', async () => {
      await hook('SessionStart')
      expect(await hook('Stop', { terminationReason: 'NO_TOOL_CALL' })).toEqual({
        decision: 'continue',
        reason: claimText,
      })
      expect(await hook('Stop', { continuationActive: true })).toEqual({})
      expect(await hook('Stop', { terminationReason: 'USER_CANCELED' })).toEqual({})
      claimed = false
      lintReport = { ok: false, problems: lintProblems }
      touch(2_000)
      const first = await hook('Stop', { terminationReason: 'NO_TOOL_CALL' })
      expect(first.decision).toBe('continue')
      expect(first.reason).toContain('error design/canvas.json')
      expect((await hook('Stop')).decision).toBe('continue')
      expect(await hook('Stop')).toEqual({})
    })

    it('remembers the conversation on PreInvocation even while the canvas is down', async () => {
      const out = await hook('PreInvocation', { conversationId: 'conv-offline' }, { ...inAgy('555'), IRSIM_PORT: '1' })
      expect(out).toEqual({})
      expect(JSON.parse(readFileSync(join(project, 'cache', 'antigravity-sessions', '555'), 'utf8'))).toEqual({
        session: 'conv-offline',
        root: project,
      })
    })

    it('keeps the Antigravity session alive with a heartbeat until stop pauses it', async () => {
      await hook('SessionStart', { conversationId: 'conv-hb' }, inAgy('444'))
      received.length = 0
      const child = spawn(process.execPath, [CLI, 'bridge', 'mcp', '--agent', 'antigravity'], {
        cwd: ROOT,
        env: { ...env(), ...inAgy('444'), IRSIM_HEARTBEAT_MS: '50' },
      })
      let buffer = ''
      const replies: Array<{ id?: number; result?: unknown }> = []
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk) => {
        buffer += chunk
        let newline = buffer.indexOf('\n')
        while (newline !== -1) {
          const line = buffer.slice(0, newline).trim()
          buffer = buffer.slice(newline + 1)
          newline = buffer.indexOf('\n')
          if (line) replies.push(JSON.parse(line))
        }
      })
      try {
        const deadline = Date.now() + 2_000
        while (
          !received.some(
            (one) =>
              one.method === 'POST' &&
              one.path === '/api/sessions' &&
              (one.body as { id?: string; agent?: string; cwd?: string } | null)?.id === 'conv-hb',
          )
        ) {
          if (Date.now() > deadline) throw new Error('timed out waiting for Antigravity heartbeat')
          await new Promise((done) => setTimeout(done, 20))
        }
        const post = received.find(
          (one) =>
            one.method === 'POST' &&
            one.path === '/api/sessions' &&
            (one.body as { id?: string } | null)?.id === 'conv-hb',
        )
        expect(post?.body).toMatchObject({ id: 'conv-hb', agent: 'antigravity', cwd: project })

        const stopped = new Promise<void>((done, fail) => {
          const started = Date.now()
          const check = () => {
            if (replies.some((one) => one.id === 1)) return done()
            if (Date.now() - started > 2_000) return fail(new Error('timed out waiting for stop reply'))
            setTimeout(check, 10)
          }
          check()
        })
        child.stdin.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'design_canvas', arguments: { action: 'stop' } } })}\n`,
        )
        await stopped
        expect(received.some((one) => one.method === 'DELETE' && one.path === '/api/sessions/conv-hb')).toBe(true)

        received.length = 0
        await new Promise((done) => setTimeout(done, 180))
        expect(received.some((one) => one.method === 'POST' && one.path === '/api/sessions')).toBe(false)

        const closed = new Promise<void>((done, fail) => {
          child.on('error', fail)
          child.on('close', () => done())
        })
        child.stdin.end()
        await closed
      } finally {
        child.kill('SIGKILL')
      }
    })

    it('waits for an in-flight heartbeat POST before stop sends DELETE', async () => {
      await hook('SessionStart', { conversationId: 'conv-race' }, inAgy('777'))
      let markPostStarted = () => {}
      const postStarted = new Promise<void>((done) => {
        markPostStarted = done
      })
      let releasePost = () => {}
      const postReleased = new Promise<void>((done) => {
        releasePost = done
      })
      let deleteBeforePostFinished = false
      onSessionPost = async () => {
        markPostStarted()
        await postReleased
        deleteBeforePostFinished = received.some(
          (one) => one.method === 'DELETE' && one.path === '/api/sessions/conv-race',
        )
      }
      const child = spawn(process.execPath, [CLI, 'bridge', 'mcp', '--agent', 'antigravity'], {
        cwd: ROOT,
        env: { ...env(), ...inAgy('777'), IRSIM_HEARTBEAT_MS: '50' },
      })
      let buffer = ''
      const replies: Array<{ id?: number; result?: unknown }> = []
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk) => {
        buffer += chunk
        let newline = buffer.indexOf('\n')
        while (newline !== -1) {
          const line = buffer.slice(0, newline).trim()
          buffer = buffer.slice(newline + 1)
          newline = buffer.indexOf('\n')
          if (line) replies.push(JSON.parse(line))
        }
      })
      try {
        await postStarted
        const stopped = new Promise<void>((done, fail) => {
          const started = Date.now()
          const check = () => {
            if (replies.some((one) => one.id === 1)) return done()
            if (Date.now() - started > 2_000) return fail(new Error('timed out waiting for stop reply'))
            setTimeout(check, 10)
          }
          check()
        })
        child.stdin.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'design_canvas', arguments: { action: 'stop' } } })}\n`,
        )
        await new Promise((done) => setTimeout(done, 40))
        releasePost()
        await stopped
        expect(deleteBeforePostFinished).toBe(false)
        expect(received.some((one) => one.method === 'DELETE' && one.path === '/api/sessions/conv-race')).toBe(true)
        const closed = new Promise<void>((done, fail) => {
          child.on('error', fail)
          child.on('close', () => done())
        })
        child.stdin.end()
        await closed
      } finally {
        releasePost()
        child.kill('SIGKILL')
      }
    })

    it('wakes an idle Antigravity session via agentapi send-message when comments are queued', async () => {
      await hook('SessionStart', { conversationId: 'conv-wake' }, inAgy('888'))
      const outFile = join(project, 'agentapi-call.json')
      const fakeBin = join(project, 'fake-agentapi')
      writeFileSync(
        fakeBin,
        `#!${process.execPath}\nconst { writeFileSync } = require('node:fs');\nwriteFileSync(${JSON.stringify(outFile)}, JSON.stringify(process.argv.slice(2)));\n`,
      )
      chmodSync(fakeBin, 0o755)
      claimBody = {
        count: 1,
        text: 'Please tighten the header spacing',
        comments: [{ id: 'c-wake-1', newReplies: [] }],
      }
      received.length = 0
      const child = spawn(process.execPath, [CLI, 'bridge', 'mcp', '--agent', 'antigravity'], {
        cwd: ROOT,
        env: { ...env(), ...inAgy('888'), IRSIM_POLL_MS: '40', IRSIM_AGENTAPI_BIN: fakeBin },
      })
      try {
        const deadline = Date.now() + 2_000
        while (!existsSync(outFile)) {
          if (Date.now() > deadline) throw new Error('timed out waiting for agentapi send-message')
          await new Promise((done) => setTimeout(done, 20))
        }
        expect(JSON.parse(readFileSync(outFile, 'utf8'))).toEqual([
          'send-message',
          '--title',
          'irsim canvas',
          'conv-wake',
          'Please tighten the header spacing',
        ])
        expect(received.some((one) => one.method === 'POST' && one.path === '/api/comments/release')).toBe(false)
        const closed = new Promise<void>((done, fail) => {
          child.on('error', fail)
          child.on('close', () => done())
        })
        child.stdin.end()
        await closed
      } finally {
        child.kill('SIGKILL')
      }
    })

    it('wakes an idle Antigravity session using the hook-captured agentapi and LS env when MCP lacks them', async () => {
      const appDataDir = join(project, 'agy-appdata')
      const binDir = join(appDataDir, 'bin')
      mkdirSync(binDir, { recursive: true })
      const outFile = join(project, 'agentapi-hook-env.json')
      const fakeBin = join(binDir, 'agentapi')
      writeFileSync(
        fakeBin,
        `#!${process.execPath}
const { writeFileSync } = require('node:fs');
writeFileSync(${JSON.stringify(outFile)}, JSON.stringify({
  argv: process.argv.slice(2),
  lsAddress: process.env.ANTIGRAVITY_LS_ADDRESS ?? null,
  csrfToken: process.env.ANTIGRAVITY_CSRF_TOKEN ?? null,
  appDataDir: process.env.ANTIGRAVITY_APP_DATA_DIR ?? null,
}));
`,
      )
      chmodSync(fakeBin, 0o755)
      await hook(
        'SessionStart',
        { conversationId: 'conv-wake-env' },
        {
          ...inAgy('893'),
          ANTIGRAVITY_APP_DATA_DIR: appDataDir,
          ANTIGRAVITY_LS_ADDRESS: 'localhost:45678',
          ANTIGRAVITY_CSRF_TOKEN: 'tok-123',
        },
      )
      const wakeFile = join(project, 'cache', 'antigravity-wake', '893')
      if (process.platform !== 'win32') {
        expect(statSync(wakeFile).mode & 0o777).toBe(0o600)
      }
      claimBody = {
        count: 1,
        text: 'Wake from hook-captured env',
        comments: [{ id: 'c-wake-env-1', newReplies: [] }],
      }
      received.length = 0
      const cleanEnv: NodeJS.ProcessEnv = { ...env(), ...inAgy('893'), IRSIM_POLL_MS: '40' }
      delete cleanEnv.IRSIM_AGENTAPI_BIN
      delete cleanEnv.ANTIGRAVITY_APP_DATA_DIR
      delete cleanEnv.ANTIGRAVITY_LS_ADDRESS
      delete cleanEnv.ANTIGRAVITY_CSRF_TOKEN
      cleanEnv.PATH = join(process.execPath, '..')
      const child = spawn(process.execPath, [CLI, 'bridge', 'mcp', '--agent', 'antigravity'], {
        cwd: ROOT,
        env: cleanEnv,
      })
      try {
        const deadline = Date.now() + 2_000
        while (!existsSync(outFile)) {
          if (Date.now() > deadline) throw new Error('timed out waiting for agentapi send-message via hook env')
          await new Promise((done) => setTimeout(done, 20))
        }
        expect(JSON.parse(readFileSync(outFile, 'utf8'))).toEqual({
          argv: ['send-message', '--title', 'irsim canvas', 'conv-wake-env', 'Wake from hook-captured env'],
          lsAddress: 'localhost:45678',
          csrfToken: 'tok-123',
          appDataDir,
        })
        expect(received.some((one) => one.method === 'POST' && one.path === '/api/comments/release')).toBe(false)
        const closed = new Promise<void>((done, fail) => {
          child.on('error', fail)
          child.on('close', () => done())
        })
        child.stdin.end()
        await closed
        expect(existsSync(wakeFile)).toBe(false)
      } finally {
        child.kill('SIGKILL')
      }
    })

    it('does not persist wake secrets inside the repo .irsim directory when antigravity pid is absent', async () => {
      const noPidEnv: NodeJS.ProcessEnv = {
        ...env(),
        IRSIM_CACHE_DIR: join(project, 'cache'),
        ANTIGRAVITY_LS_ADDRESS: 'localhost:45678',
        ANTIGRAVITY_CSRF_TOKEN: 'secret-tok',
      }
      delete noPidEnv.IRSIM_ANTIGRAVITY_PID
      await hook('SessionStart', { conversationId: 'conv-no-pid' }, noPidEnv)
      expect(existsSync(join(project, '.irsim', 'antigravity-wake'))).toBe(false)
    })

    it('releases claimed comments when agentapi send-message fails', async () => {
      await hook('SessionStart', { conversationId: 'conv-fail' }, inAgy('889'))
      const fakeBin = join(project, 'fake-agentapi-fail')
      writeFileSync(fakeBin, `#!${process.execPath}\nprocess.exit(1);\n`)
      chmodSync(fakeBin, 0o755)
      claimBody = {
        count: 1,
        text: 'Retry this comment',
        comments: [{ id: 'c-fail-1', newReplies: [{ at: '2026-01-01T00:00:00Z' }] }],
      }
      received.length = 0
      const child = spawn(process.execPath, [CLI, 'bridge', 'mcp', '--agent', 'antigravity'], {
        cwd: ROOT,
        env: { ...env(), ...inAgy('889'), IRSIM_POLL_MS: '40', IRSIM_AGENTAPI_BIN: fakeBin },
      })
      try {
        const deadline = Date.now() + 2_000
        while (!received.some((one) => one.method === 'POST' && one.path === '/api/comments/release')) {
          if (Date.now() > deadline) throw new Error('timed out waiting for comment release')
          await new Promise((done) => setTimeout(done, 20))
        }
        const releaseReq = received.find((one) => one.method === 'POST' && one.path === '/api/comments/release')
        expect(releaseReq?.body).toMatchObject({
          sessionId: 'conv-fail',
          comments: ['c-fail-1'],
          replies: [{ comment: 'c-fail-1', at: '2026-01-01T00:00:00Z' }],
        })
        const closed = new Promise<void>((done, fail) => {
          child.on('error', fail)
          child.on('close', () => done())
        })
        child.stdin.end()
        await closed
      } finally {
        child.kill('SIGKILL')
      }
    })

    it('releases the batch and keeps polling when execFile throws synchronously', async () => {
      await hook('SessionStart', { conversationId: 'conv-sync-throw' }, inAgy('891'))
      const outFile = join(project, 'agentapi-after-throw.json')
      const fakeBin = join(project, 'fake-agentapi-after-throw')
      writeFileSync(
        fakeBin,
        `#!${process.execPath}\nconst { writeFileSync } = require('node:fs');\nwriteFileSync(${JSON.stringify(outFile)}, JSON.stringify(process.argv.slice(2)));\n`,
      )
      chmodSync(fakeBin, 0o755)
      claimBody = {
        count: 1,
        text: 'bad\0payload',
        comments: [{ id: 'c-nul-1', newReplies: [] }],
      }
      received.length = 0
      const child = spawn(process.execPath, [CLI, 'bridge', 'mcp', '--agent', 'antigravity'], {
        cwd: ROOT,
        env: { ...env(), ...inAgy('891'), IRSIM_POLL_MS: '40', IRSIM_AGENTAPI_BIN: fakeBin },
      })
      try {
        const deadline = Date.now() + 2_000
        while (!received.some((one) => one.method === 'POST' && one.path === '/api/comments/release')) {
          if (Date.now() > deadline) throw new Error('timed out waiting for release after sync execFile throw')
          await new Promise((done) => setTimeout(done, 20))
        }
        const releaseReq = received.find((one) => one.method === 'POST' && one.path === '/api/comments/release')
        expect(releaseReq?.body).toMatchObject({ sessionId: 'conv-sync-throw', comments: ['c-nul-1'] })
        claimBody = {
          count: 1,
          text: 'valid follow-up comment',
          comments: [{ id: 'c-ok-2', newReplies: [] }],
        }
        const okDeadline = Date.now() + 2_000
        while (!existsSync(outFile)) {
          if (Date.now() > okDeadline) throw new Error('timed out waiting for subsequent poll after sync throw')
          await new Promise((done) => setTimeout(done, 20))
        }
        expect(JSON.parse(readFileSync(outFile, 'utf8'))).toEqual([
          'send-message',
          '--title',
          'irsim canvas',
          'conv-sync-throw',
          'valid follow-up comment',
        ])
        const closed = new Promise<void>((done, fail) => {
          child.on('error', fail)
          child.on('close', () => done())
        })
        child.stdin.end()
        await closed
      } finally {
        child.kill('SIGKILL')
      }
    })

    it('releases a claimed batch without waking when the session pauses during claim', async () => {
      await hook('SessionStart', { conversationId: 'conv-stale' }, inAgy('892'))
      const outFile = join(project, 'agentapi-stale.json')
      const fakeBin = join(project, 'fake-agentapi-stale')
      writeFileSync(
        fakeBin,
        `#!${process.execPath}\nconst { writeFileSync } = require('node:fs');\nwriteFileSync(${JSON.stringify(outFile)}, JSON.stringify(process.argv.slice(2)));\n`,
      )
      chmodSync(fakeBin, 0o755)
      claimBody = {
        count: 1,
        text: 'Do not wake paused session',
        comments: [{ id: 'c-stale-1', newReplies: [] }],
      }
      let markClaimStarted = () => {}
      const claimStarted = new Promise<void>((done) => {
        markClaimStarted = done
      })
      let releaseClaimWait = () => {}
      const claimReleased = new Promise<void>((done) => {
        releaseClaimWait = done
      })
      onClaimPost = async () => {
        markClaimStarted()
        await claimReleased
      }
      received.length = 0
      const child = spawn(process.execPath, [CLI, 'bridge', 'mcp', '--agent', 'antigravity'], {
        cwd: ROOT,
        env: { ...env(), ...inAgy('892'), IRSIM_POLL_MS: '40', IRSIM_AGENTAPI_BIN: fakeBin },
      })
      let buffer = ''
      const replies: Array<{ id?: number }> = []
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk) => {
        buffer += chunk
        let newline = buffer.indexOf('\n')
        while (newline !== -1) {
          const line = buffer.slice(0, newline).trim()
          buffer = buffer.slice(newline + 1)
          newline = buffer.indexOf('\n')
          if (line) replies.push(JSON.parse(line))
        }
      })
      try {
        await claimStarted
        const stopped = new Promise<void>((done, fail) => {
          const started = Date.now()
          const check = () => {
            if (replies.some((one) => one.id === 1)) return done()
            if (Date.now() - started > 2_000) return fail(new Error('timed out waiting for stop reply'))
            setTimeout(check, 10)
          }
          check()
        })
        child.stdin.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'design_canvas', arguments: { action: 'stop' } } })}\n`,
        )
        await new Promise((done) => setTimeout(done, 40))
        releaseClaimWait()
        await stopped
        expect(existsSync(outFile)).toBe(false)
        const releaseReq = received.find((one) => one.method === 'POST' && one.path === '/api/comments/release')
        expect(releaseReq?.body).toMatchObject({ sessionId: 'conv-stale', comments: ['c-stale-1'] })
        const closed = new Promise<void>((done, fail) => {
          child.on('error', fail)
          child.on('close', () => done())
        })
        child.stdin.end()
        await closed
      } finally {
        releaseClaimWait()
        child.kill('SIGKILL')
      }
    })

    it('skips comment polling when agentapi is unavailable or not executable', async () => {
      await hook('SessionStart', { conversationId: 'conv-no-bin' }, inAgy('890'))
      claimBody = {
        count: 1,
        text: 'Should stay queued for PreInvocation',
        comments: [{ id: 'c-skip-1', newReplies: [] }],
      }
      const nonExecFile = join(project, 'non-exec-agentapi')
      writeFileSync(nonExecFile, '#!/bin/sh\nexit 0\n')
      chmodSync(nonExecFile, 0o644)
      for (const binValue of ['', join(project, 'missing-agentapi'), nonExecFile]) {
        received.length = 0
        const child = spawn(process.execPath, [CLI, 'bridge', 'mcp', '--agent', 'antigravity'], {
          cwd: ROOT,
          env: { ...env(), ...inAgy('890'), IRSIM_POLL_MS: '30', IRSIM_AGENTAPI_BIN: binValue },
        })
        let buffer = ''
        const replies: Array<{ id?: number }> = []
        child.stdout.setEncoding('utf8')
        child.stdout.on('data', (chunk) => {
          buffer += chunk
          let newline = buffer.indexOf('\n')
          while (newline !== -1) {
            const line = buffer.slice(0, newline).trim()
            buffer = buffer.slice(newline + 1)
            newline = buffer.indexOf('\n')
            if (line) replies.push(JSON.parse(line))
          }
        })
        try {
          const ready = new Promise<void>((done, fail) => {
            const started = Date.now()
            const check = () => {
              if (replies.some((one) => one.id === 1)) return done()
              if (Date.now() - started > 2_000) return fail(new Error('timed out waiting for MCP ping'))
              setTimeout(check, 10)
            }
            check()
          })
          child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n`)
          await ready
          await new Promise((done) => setTimeout(done, 120))
          expect(received.some((one) => one.method === 'POST' && one.path === '/api/comments/claim')).toBe(false)
          const closed = new Promise<void>((done, fail) => {
            child.on('error', fail)
            child.on('close', () => done())
          })
          child.stdin.end()
          await closed
        } finally {
          child.kill('SIGKILL')
        }
      }
    })
  })

  describe('server keepalive recovery', () => {
    let dir = ''
    let installDir = ''
    let project = ''
    let installCli = ''
    const spawnedPids: number[] = []

    const makeInstall = (serverCode: string) => {
      mkdirSync(join(installDir, 'bin'), { recursive: true })
      cpSync(join(ROOT, 'bin', 'irsim'), join(installDir, 'bin', 'irsim'))
      chmodSync(join(installDir, 'bin', 'irsim'), 0o755)
      cpSync(join(ROOT, 'bin', 'package.json'), join(installDir, 'bin', 'package.json'))
      cpSync(join(ROOT, 'bin', 'lib'), join(installDir, 'bin', 'lib'), { recursive: true })
      writeFileSync(join(installDir, 'VERSION'), '1.0.0\n')
      mkdirSync(join(installDir, 'server'), { recursive: true })
      writeFileSync(join(installDir, 'server', 'server.js'), serverCode)
      installCli = join(installDir, 'bin', 'irsim')
    }

    const startExternalServer = async () => {
      const ext = createServer((req, res) => {
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          const json = (v: unknown) => {
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify(v))
          }
          if (req.url === '/api/health') return json({ ok: true, root: project })
          if (req.url === '/api/sessions' && req.method === 'POST') return json({ id: 'ok' })
          if (req.url?.startsWith('/api/sessions/') && req.method === 'DELETE') return json({ ok: true })
          if (req.url === '/api/lint') return json({ ok: true, problems: [] })
          res.writeHead(404)
          res.end()
        })
      })
      await new Promise<void>((done) => ext.listen(0, '127.0.0.1', done))
      const extPort = (ext.address() as AddressInfo).port
      return {
        port: extPort,
        close: () => new Promise<void>((done) => ext.close(() => done())),
      }
    }

    const mockServerCode = (logFile: string, pidFile: string) => `
import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'
appendFileSync(${JSON.stringify(pidFile)}, process.pid + '\\n')
const server = createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8')
    const body = raw ? JSON.parse(raw) : null
    appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ method: req.method, path: req.url, body }) + '\\n')
    const json = (v) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(v))
    }
    if (req.url === '/api/health') return json({ ok: true, root: process.env.IRSIM_ROOT })
    if (req.url === '/api/sessions' && req.method === 'POST') return json({ id: body?.id ?? 'ok' })
    if (req.url?.startsWith('/api/sessions/') && req.method === 'DELETE') return json({ ok: true })
    if (req.url === '/api/lint') return json({ ok: true, problems: [] })
    res.writeHead(404)
    res.end()
  })
})
server.listen(Number(process.env.PORT), '127.0.0.1')
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)))
`

    const startMcp = (extraEnv: Record<string, string>) => {
      const child = spawn(process.execPath, [installCli, 'bridge', 'mcp', '--agent', 'antigravity'], {
        cwd: project,
        env: {
          ...process.env,
          IRSIM_CACHE_DIR: join(dir, 'cache'),
          IRSIM_ANTIGRAVITY_PID: `keepalive-${process.pid}`,
          DISPLAY: '',
          WAYLAND_DISPLAY: '',
          ...extraEnv,
        },
      })
      let buffer = ''
      const replies: Array<{ id?: number; result?: { content?: Array<{ text?: string }>; isError?: boolean } }> = []
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk) => {
        buffer += chunk
        let newline = buffer.indexOf('\n')
        while (newline !== -1) {
          const line = buffer.slice(0, newline).trim()
          buffer = buffer.slice(newline + 1)
          newline = buffer.indexOf('\n')
          if (line) replies.push(JSON.parse(line))
        }
      })
      const call = async (id: number, argumentsObj: Record<string, unknown>) => {
        child.stdin.write(
          `${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'design_canvas', arguments: argumentsObj } })}\n`,
        )
        const deadline = Date.now() + 10_000
        while (Date.now() < deadline) {
          const found = replies.find((one) => one.id === id)
          if (found) return found
          await new Promise((done) => setTimeout(done, 20))
        }
        throw new Error(`timed out waiting for MCP reply ${id}`)
      }
      const close = () =>
        new Promise<void>((done) => {
          child.once('close', () => done())
          child.stdin.end()
        })
      return { child, call, close }
    }

    const collectPids = (pidFile: string) => {
      if (!existsSync(pidFile)) return
      for (const line of readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean)) {
        const pid = Number(line)
        if (Number.isInteger(pid) && pid > 0) spawnedPids.push(pid)
      }
    }

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'irsim-keepalive-'))
      installDir = join(dir, 'install')
      project = join(dir, 'project')
      mkdirSync(join(project, 'design'), { recursive: true })
      writeFileSync(join(project, '.irsim.json'), '{"designDir":"design"}\n')
      writeFileSync(join(project, 'design', 'canvas.json'), '{}')
      spawnedPids.length = 0
    })

    afterEach(() => {
      for (const pid of spawnedPids) {
        try {
          process.kill(pid, 'SIGTERM')
        } catch {}
      }
      rmSync(dir, { recursive: true, force: true })
    })

    it('respawns the server and re-registers the session on heartbeat when an external server dies after open', async () => {
      const logFile = join(dir, 'server.log')
      const pidFile = join(dir, 'server.pids')
      makeInstall(mockServerCode(logFile, pidFile))
      const ext = await startExternalServer()
      const mcpProc = startMcp({
        IRSIM_PORT: String(ext.port),
        IRSIM_HEARTBEAT_MS: '50',
        ANTIGRAVITY_CONVERSATION_ID: 'conv-recover-1',
      })
      try {
        const openRes = await mcpProc.call(1, { action: 'open' })
        expect(openRes.result?.isError).toBeUndefined()
        expect(existsSync(pidFile)).toBe(false)

        await ext.close()

        const deadline = Date.now() + 8_000
        let reregistered = false
        while (Date.now() < deadline) {
          if (existsSync(logFile)) {
            const entries = readFileSync(logFile, 'utf8')
              .trim()
              .split('\n')
              .filter(Boolean)
              .map((line) => JSON.parse(line) as Received)
            if (
              entries.some(
                (one) =>
                  one.method === 'POST' &&
                  one.path === '/api/sessions' &&
                  (one.body as { id?: string } | null)?.id === 'conv-recover-1',
              )
            ) {
              reregistered = true
              break
            }
          }
          await new Promise((done) => setTimeout(done, 50))
        }
        expect(reregistered).toBe(true)
        await mcpProc.close()
      } finally {
        mcpProc.child.kill('SIGKILL')
        await ext.close().catch(() => {})
        collectPids(pidFile)
      }
    })

    it('does not respawn the server after an explicit stop', async () => {
      const logFile = join(dir, 'server.log')
      const pidFile = join(dir, 'server.pids')
      makeInstall(mockServerCode(logFile, pidFile))
      const ext = await startExternalServer()
      const mcpProc = startMcp({
        IRSIM_PORT: String(ext.port),
        IRSIM_HEARTBEAT_MS: '40',
        ANTIGRAVITY_CONVERSATION_ID: 'conv-stop-1',
      })
      try {
        await mcpProc.call(1, { action: 'open' })
        await mcpProc.call(2, { action: 'stop' })
        await ext.close()
        await new Promise((done) => setTimeout(done, 250))
        expect(existsSync(pidFile)).toBe(false)
        await mcpProc.close()
      } finally {
        mcpProc.child.kill('SIGKILL')
        await ext.close().catch(() => {})
        collectPids(pidFile)
      }
    })

    it('does not respawn the server if open was never called', async () => {
      const logFile = join(dir, 'server.log')
      const pidFile = join(dir, 'server.pids')
      makeInstall(mockServerCode(logFile, pidFile))
      const ext = await startExternalServer()
      const mcpProc = startMcp({
        IRSIM_PORT: String(ext.port),
        IRSIM_HEARTBEAT_MS: '40',
        ANTIGRAVITY_CONVERSATION_ID: 'conv-noopen-1',
      })
      try {
        await ext.close()
        await new Promise((done) => setTimeout(done, 250))
        expect(existsSync(pidFile)).toBe(false)
        await mcpProc.close()
      } finally {
        mcpProc.child.kill('SIGKILL')
        await ext.close().catch(() => {})
        collectPids(pidFile)
      }
    })

    it('backs off and stops retrying after 5 consecutive failed respawns', async () => {
      const attemptsFile = join(dir, 'attempts.log')
      makeInstall(`
import { appendFileSync } from 'node:fs'
appendFileSync(${JSON.stringify(attemptsFile)}, '1\\n')
process.exit(1)
`)
      const ext = await startExternalServer()
      const mcpProc = startMcp({
        IRSIM_PORT: String(ext.port),
        IRSIM_HEARTBEAT_MS: '25',
        ANTIGRAVITY_CONVERSATION_ID: 'conv-limit-1',
      })
      try {
        await mcpProc.call(1, { action: 'open' })
        await ext.close()
        const deadline = Date.now() + 8_000
        let count = 0
        while (Date.now() < deadline) {
          if (existsSync(attemptsFile)) {
            count = readFileSync(attemptsFile, 'utf8').trim().split('\n').filter(Boolean).length
            if (count >= 5) break
          }
          await new Promise((done) => setTimeout(done, 40))
        }
        expect(count).toBe(5)
        await new Promise((done) => setTimeout(done, 650))
        const after = readFileSync(attemptsFile, 'utf8').trim().split('\n').filter(Boolean).length
        expect(after).toBe(5)
        await mcpProc.close()
      } finally {
        mcpProc.child.kill('SIGKILL')
        await ext.close().catch(() => {})
      }
    })

    it('recovers seamlessly on other design_canvas actions when the server died between heartbeats', async () => {
      const logFile = join(dir, 'server.log')
      const pidFile = join(dir, 'server.pids')
      makeInstall(mockServerCode(logFile, pidFile))
      const ext = await startExternalServer()
      const mcpProc = startMcp({
        IRSIM_PORT: String(ext.port),
        IRSIM_HEARTBEAT_MS: '60000',
        ANTIGRAVITY_CONVERSATION_ID: 'conv-action-1',
      })
      try {
        await mcpProc.call(1, { action: 'open' })
        await ext.close()
        const lintRes = await mcpProc.call(2, { action: 'lint' })
        expect(lintRes.result?.isError).toBeUndefined()
        expect(lintRes.result?.content?.[0]?.text).toBe('The design folder passes the lint.')
        expect(existsSync(pidFile)).toBe(true)
        await mcpProc.close()
      } finally {
        mcpProc.child.kill('SIGKILL')
        await ext.close().catch(() => {})
        collectPids(pidFile)
      }
    })

    it('does not attach to another project occupying the recorded port when IRSIM_PORT is unset', async () => {
      const logFile = join(dir, 'server.log')
      const pidFile = join(dir, 'server.pids')
      makeInstall(mockServerCode(logFile, pidFile))
      const otherProject = join(dir, 'other-project')
      mkdirSync(join(otherProject, 'design'), { recursive: true })
      const otherRequests: string[] = []
      const otherServer = createServer((req, res) => {
        otherRequests.push(`${req.method} ${req.url}`)
        res.writeHead(200, { 'content-type': 'application/json' })
        if (req.url === '/api/health') return res.end(JSON.stringify({ ok: true, root: otherProject }))
        if (req.url === '/api/lint') {
          return res.end(
            JSON.stringify({
              ok: false,
              problems: [{ severity: 'error', file: 'other.html', path: '', rule: 'other', message: 'wrong project' }],
            }),
          )
        }
        res.end(JSON.stringify({ ok: true }))
      })
      await new Promise<void>((done) => otherServer.listen(0, '127.0.0.1', done))
      const otherPort = (otherServer.address() as AddressInfo).port
      mkdirSync(join(project, '.irsim'), { recursive: true })
      writeFileSync(join(project, '.irsim', 'port'), `${otherPort}\n`)
      const mcpProc = startMcp({
        IRSIM_PORT: '',
        DESIGN_PORT: '',
        IRSIM_HEARTBEAT_MS: '60000',
        ANTIGRAVITY_CONVERSATION_ID: 'conv-other-root-1',
      })
      try {
        const openRes = await mcpProc.call(1, { action: 'open' })
        expect(openRes.result?.isError).toBeUndefined()
        const lintRes = await mcpProc.call(2, { action: 'lint' })
        expect(lintRes.result?.isError).toBeUndefined()
        expect(lintRes.result?.content?.[0]?.text).toBe('The design folder passes the lint.')
        expect(existsSync(pidFile)).toBe(true)
        expect(otherRequests.filter((one) => one !== 'GET /api/health')).toEqual([])
        await mcpProc.close()
      } finally {
        mcpProc.child.kill('SIGKILL')
        await new Promise<void>((done) => otherServer.close(() => done()))
        collectPids(pidFile)
      }
    })

    it('deduplicates concurrent recovery spawns between heartbeat and tool calls', async () => {
      const pidFile = join(dir, 'server.pids')
      makeInstall(`
import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'
appendFileSync(${JSON.stringify(pidFile)}, process.pid + '\\n')
setTimeout(() => {
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    if (req.url === '/api/health') return res.end(JSON.stringify({ ok: true, root: process.env.IRSIM_ROOT }))
    if (req.url === '/api/lint') return res.end(JSON.stringify({ ok: true, problems: [] }))
    res.end(JSON.stringify({ ok: true }))
  })
  server.on('error', () => process.exit(1))
  server.listen(Number(process.env.PORT), '127.0.0.1')
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)))
}, 300)
`)
      const ext = await startExternalServer()
      const mcpProc = startMcp({
        IRSIM_PORT: String(ext.port),
        IRSIM_HEARTBEAT_MS: '50',
        ANTIGRAVITY_CONVERSATION_ID: 'conv-dedupe-1',
      })
      try {
        await mcpProc.call(1, { action: 'open' })
        await ext.close()
        const deadline = Date.now() + 3_000
        while (!existsSync(pidFile) && Date.now() < deadline) {
          await new Promise((done) => setTimeout(done, 15))
        }
        expect(existsSync(pidFile)).toBe(true)
        const lintRes = await mcpProc.call(2, { action: 'lint' })
        expect(lintRes.result?.isError).toBeUndefined()
        expect(lintRes.result?.content?.[0]?.text).toBe('The design folder passes the lint.')
        await new Promise((done) => setTimeout(done, 150))
        const pids = readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean)
        expect(pids).toHaveLength(1)
        await mcpProc.close()
      } finally {
        mcpProc.child.kill('SIGKILL')
        await ext.close().catch(() => {})
        collectPids(pidFile)
      }
    })
  })
})

describe('agents', () => {
  it('treats a missing agent as the old Claude plugin', () => {
    expect(agentOf(undefined)).toBe('claude-code')
    expect(agentOf('codex')).toBe('codex')
    expect(agentOf('antigravity')).toBe('antigravity')
    expect(agentOf('unknown-agent')).toBe('other')
  })

  it('names each agent', () => {
    expect(agentName('command-code')).toBe('Command Code')
    expect(agentName('antigravity')).toBe('Antigravity')
    expect(agentName(undefined)).toBe('Claude Code')
  })
})
