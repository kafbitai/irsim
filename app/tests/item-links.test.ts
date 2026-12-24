import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const BIN = resolve(import.meta.dirname, '..', '..', 'bin')

const SERVER = `
import { createServer } from 'node:http'
const server = createServer((req, res) => {
  res.setHeader('content-type', 'application/json')
  if (req.url === '/api/health')
    return res.end(JSON.stringify({ ok: true, root: process.env.IRSIM_ROOT, host: process.env.HOSTNAME, viewers: 0 }))
  if (req.url === '/api/sessions') return res.end('[]')
  res.end('{}')
})
server.listen(Number(process.env.PORT), '127.0.0.1')
process.on('SIGTERM', () => process.exit(0))
`

const until = async <T>(read: () => T | Promise<T>, ms = 15_000): Promise<T> => {
  const deadline = Date.now() + ms
  for (;;) {
    const value = await read()
    if (value || Date.now() > deadline) return value
    await new Promise((done) => setTimeout(done, 50))
  }
}

type Answer = { status: number; location: string; text: string }

const ask = (url: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Promise<Answer>((done, failed) => {
    const req = httpRequest(url, { method, headers }, (res) => {
      let text = ''
      res.on('data', (chunk) => (text += String(chunk)))
      res.on('end', () => done({ status: res.statusCode ?? 0, location: res.headers.location ?? '', text }))
    })
    req.on('error', failed)
    req.end()
  })

describe('canvas links for work items', () => {
  let dir: string
  let project: string
  let launcher: string
  let items: string
  let env: NodeJS.ProcessEnv

  const irsim = (...args: string[]) =>
    spawnSync('node', [launcher, ...args], { cwd: project, env, encoding: 'utf8', timeout: 40_000 })
  const serverNote = () => join(project, '.irsim', 'server.json')
  const setItem = (status: string, links: string[]) =>
    writeFileSync(
      items,
      JSON.stringify([{ number: 7, status, snoozedUntil: null, links: links.map((ref) => ({ kind: 'url', ref })) }]),
    )

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'item-links-'))
    project = join(dir, 'project')
    items = join(dir, 'items.json')
    mkdirSync(join(project, 'design'), { recursive: true })
    writeFileSync(join(project, '.irsim.json'), '{"designDir":"design"}\n')
    const install = join(dir, 'prefix', '1.0.0')
    mkdirSync(join(install, 'server'), { recursive: true })
    cpSync(BIN, join(install, 'bin'), { recursive: true })
    writeFileSync(join(install, 'VERSION'), '1.0.0\n')
    writeFileSync(join(install, 'server', 'server.js'), SERVER)
    writeFileSync(join(install, 'server', 'package.json'), '{"type":"module"}')
    symlinkSync('1.0.0', join(dir, 'prefix', 'current'))
    launcher = join(install, 'bin', 'irsim')
    const orca = join(dir, 'orca')
    writeFileSync(
      orca,
      `#!/usr/bin/env node
const { readFileSync } = require('node:fs')
const args = process.argv.slice(2).join(' ')
const all = JSON.parse(readFileSync(${JSON.stringify(items)}, 'utf8'))
const closed = ['done', 'canceled']
const result = args.startsWith('bot list') ? { bots: [{ id: 'b1', name: 'bot' }] }
  : args.startsWith('bot item list') ? { items: all.filter((one) => !closed.includes(one.status)) }
  : { item: all[0] }
console.log(JSON.stringify({ ok: true, result }))
`,
    )
    chmodSync(orca, 0o755)
    setItem('planned', [])
    env = {
      ...process.env,
      IRSIM_STATE_DIR: join(dir, 'state'),
      IRSIM_LINK_POLL_MS: '300',
      IRSIM_LINK_GRACE_MS: '1',
      ORCA_CLI_COMMAND: orca,
    }
    for (const name of ['IRSIM_PORT', 'DESIGN_PORT', 'IRSIM_HOST', 'IRSIM_PUBLIC_HOST', 'IRSIM_AUTO_STARTED'])
      delete env[name]
  })

  afterEach(async () => {
    rmSync(join(dir, 'state', 'links'), { recursive: true, force: true })
    const pids = join(dir, 'prefix', '1.0.0', '.pids')
    for (const pid of existsSync(pids) ? readdirSync(pids) : []) {
      try {
        process.kill(Number(pid), 'SIGTERM')
      } catch {}
    }
    await until(() => !existsSync(pids) || readdirSync(pids).length === 0, 5_000)
    rmSync(dir, { recursive: true, force: true })
  })

  it('keeps one address, starts the canvas on demand and refuses other sites and hosts', async () => {
    const made = irsim('link', '--page', 'home')
    expect(made.status, made.stderr).toBe(0)
    const url = made.stdout.trim()
    const { origin, host } = new URL(url)
    expect(irsim('link', '--page', 'home').stdout.trim()).toBe(url)

    const foreign = await ask(url, { 'sec-fetch-site': 'cross-site' })
    expect(foreign.status).toBe(200)
    expect((await ask(url)).status).toBe(200)
    expect((await ask(url, { origin: 'http://evil.example' }, 'POST')).status).toBe(403)
    expect((await ask(url, { host: 'evil.example', 'sec-fetch-site': 'none' })).status).toBe(403)
    expect(existsSync(serverNote())).toBe(false)

    const clicked = await ask(url, { host, origin }, 'POST')
    expect(clicked.status).toBe(303)
    const { port, auto } = JSON.parse(readFileSync(serverNote(), 'utf8'))
    expect(auto).toBe(true)
    expect(clicked.location).toBe(`http://localhost:${port}/p/home`)
    expect((await ask(url, { 'sec-fetch-site': 'cross-site' })).location).toBe(clicked.location)

    rmSync(project, { recursive: true, force: true })
    const gone = await ask(url, { 'sec-fetch-site': 'none' })
    expect(gone.status).toBe(410)
    expect(gone.text).toContain('workspace was removed')
  }, 60_000)

  it('keeps the canvas of an open item up and stops it when the item is done', async () => {
    const url = irsim('link').stdout.trim()
    setItem('waiting', [`${url}/p/home`])
    expect(await until(() => existsSync(serverNote()))).toBe(true)
    const { pid } = JSON.parse(readFileSync(serverNote(), 'utf8'))
    await until(() => ask(url, { 'sec-fetch-site': 'cross-site' }).then((one) => one.status === 302))
    process.kill(pid, 'SIGTERM')
    expect(
      await until(() => existsSync(serverNote()) && JSON.parse(readFileSync(serverNote(), 'utf8')).pid !== pid),
    ).toBe(true)
    await until(() => ask(url, { 'sec-fetch-site': 'cross-site' }).then((one) => one.status === 302))
    setItem('done', [`${url}/p/home`])
    expect(await until(() => !existsSync(serverNote()))).toBe(true)
  }, 60_000)

  it('names this computer in the link after a person chose a network address', async () => {
    const local = new URL(irsim('link').stdout.trim())
    const chosen = irsim('link', '--host', '0.0.0.0', '--public-host', 'my-box')
    expect(chosen.status, chosen.stderr).toBe(0)
    const url = new URL(irsim('link', '--page', 'home').stdout.trim())
    expect(url.hostname).toBe('my-box')
    expect(url.pathname).toBe(`${local.pathname}/p/home`)
    const reached = `http://127.0.0.1:${url.port}${url.pathname}`
    expect((await ask(reached, { host: url.host })).text).toContain('Start the canvas')
    const clicked = await ask(reached, { host: url.host, origin: url.origin }, 'POST')
    const { port } = JSON.parse(readFileSync(serverNote(), 'utf8'))
    expect(clicked.location).toBe(`http://my-box:${port}/p/home`)
  }, 60_000)

  it('leaves a canvas that a person started when the item is done', async () => {
    const url = irsim('link').stdout.trim()
    const child = spawn('node', [launcher, 'serve'], { cwd: project, env, stdio: 'ignore' })
    await until(() => ask(url, { 'sec-fetch-site': 'cross-site' }).then((one) => one.status === 302))
    setItem('working', [url])
    const id = new URL(url).pathname.split('/')[2]
    const record = () => JSON.parse(readFileSync(join(dir, 'state', 'links', `${id}.json`), 'utf8'))
    await until(() => record().items?.length === 1)
    setItem('done', [url])
    expect(await until(() => record().closed)).toBe(true)
    await new Promise((done) => setTimeout(done, 1500))
    expect(child.exitCode).toBe(null)
    child.kill('SIGTERM')
  }, 60_000)
})
