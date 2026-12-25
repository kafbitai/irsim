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
    for (const state of ['state', 'bot-state']) rmSync(join(dir, state), { recursive: true, force: true })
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

  describe('with the bot on another computer', () => {
    let bot: NodeJS.ProcessEnv
    let down: string
    let sent: string
    let tabs: string
    let stuck: string
    const onBot = (...args: string[]) =>
      spawnSync('node', [launcher, ...args], { cwd: dir, env: bot, encoding: 'utf8', timeout: 40_000 })
    const received = () => (existsSync(sent) ? readFileSync(sent, 'utf8').trim().split('\n') : [])

    beforeEach(() => {
      down = join(dir, 'down')
      sent = join(dir, 'sent')
      tabs = join(dir, 'tabs.json')
      stuck = join(dir, 'stuck')
      const shims = join(dir, 'shims')
      mkdirSync(shims)
      writeFileSync(join(shims, 'irsim'), `#!/bin/sh\necho "$3" >> '${sent}'\nexec node '${launcher}' "$@"\n`)
      chmodSync(join(shims, 'irsim'), 0o755)
      const alone = join(dir, 'orca-alone')
      writeFileSync(alone, '#!/bin/sh\necho \'{"ok":true,"result":{"bots":[]}}\'\n')
      chmodSync(alone, 0o755)
      env.ORCA_CLI_COMMAND = alone
      const server = JSON.stringify({ ...env, PATH: `${shims}:${process.env.PATH}` })
      const paired = join(dir, 'orca-paired')
      writeFileSync(
        paired,
        `#!/usr/bin/env node
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { spawnSync } = require('node:child_process')
const argv = process.argv.slice(2)
const args = argv.join(' ')
const done = (result) => { console.log(JSON.stringify({ ok: true, result })); process.exit(0) }
if (args.startsWith('bot ')) {
  const out = spawnSync(${JSON.stringify(join(dir, 'orca'))}, argv, { encoding: 'utf8' })
  process.stdout.write(out.stdout)
  process.exit(out.status)
}
if (args.startsWith('environment list')) done({ environments: [{ id: 'srv', name: 'box', endpoints: [] }] })
if (existsSync(${JSON.stringify(down)})) process.exit(1)
if (args.startsWith('worktree list')) done({ worktrees: [{ id: 'w1', isMainWorktree: true }] })
const tabsFile = ${JSON.stringify(tabs)}
const tabs = existsSync(tabsFile) ? JSON.parse(readFileSync(tabsFile, 'utf8')) : []
const save = (next) => writeFileSync(tabsFile, JSON.stringify(next))
const handle = argv[argv.indexOf('--terminal') + 1]
if (args.startsWith('terminal list')) done({ terminals: tabs })
if (args.startsWith('terminal close')) {
  if (existsSync(${JSON.stringify(stuck)})) process.exit(1)
  save(tabs.filter((one) => one.handle !== handle))
  done({ close: {} })
}
if (args.startsWith('terminal create')) {
  const command = argv[argv.indexOf('--command') + 1]
  const ran = spawnSync('sh', ['-c', command], { env: ${server}, stdio: 'ignore' })
  const made = { handle: 'exit-' + ran.status, title: argv[argv.indexOf('--title') + 1] }
  save([...tabs, made])
  done({ terminal: made })
}
if (args.startsWith('terminal wait'))
  done({ wait: { satisfied: true, exitCode: Number(handle.slice(5)) } })
done({})
`,
      )
      chmodSync(paired, 0o755)
      bot = { ...env, IRSIM_STATE_DIR: join(dir, 'bot-state'), ORCA_CLI_COMMAND: paired }
    })

    it('keeps the canvas up and stops it by the item, and stops nothing while the computer is unreachable', async () => {
      const url = irsim('link').stdout.trim()
      const id = new URL(url).pathname.split('/')[2]
      expect(onBot('link', '--watch', 'on').status).toBe(0)
      setItem('working', [url])
      expect(await until(() => existsSync(serverNote()))).toBe(true)
      expect(received()).toEqual([`${id}:open`])

      writeFileSync(down, '')
      setItem('done', [url])
      const reports = () => JSON.parse(readFileSync(join(dir, 'bot-state', 'item-reports.json'), 'utf8'))
      expect(await until(() => reports()[id]?.tried === 'closed')).toBe(true)
      await new Promise((done) => setTimeout(done, 1000))
      expect(existsSync(serverNote())).toBe(true)

      rmSync(down)
      expect(await until(() => !existsSync(serverNote()))).toBe(true)
      expect(received()).toEqual([`${id}:open`, `${id}:closed`])
    }, 60_000)

    it('closes a report terminal later when its close failed, without a second report', async () => {
      const url = irsim('link').stdout.trim()
      const openTabs = () => (existsSync(tabs) ? JSON.parse(readFileSync(tabs, 'utf8')).length : 0)
      writeFileSync(stuck, '')
      onBot('link', '--watch', 'on')
      setItem('working', [url])
      expect(await until(() => existsSync(join(dir, 'bot-state', 'item-reports.json')))).toBe(true)
      expect(openTabs()).toBe(1)
      rmSync(stuck)
      expect(await until(() => openTabs() === 0)).toBe(true)
      expect(received()).toHaveLength(1)
    }, 60_000)

    it('forgets the reports with the link, so a new link starts without an open item', () => {
      const id = new URL(irsim('link').stdout.trim()).pathname.split('/')[2]
      const report = () => irsim('link', '--item-status', `${id}:open`, '--from', 'b'.repeat(16)).status
      const stored = () => readdirSync(join(dir, 'state', 'remote'))
      expect(report()).toBe(0)
      expect(stored()).toHaveLength(1)
      irsim('link', '--forget')
      expect(stored()).toEqual([])
      expect(report()).toBe(3)
      expect(new URL(irsim('link').stdout.trim()).pathname.split('/')[2]).toBe(id)
      expect(stored()).toEqual([])
    }, 30_000)

    it('refuses a report for a link that it did not make, or with other text in it', () => {
      irsim('link')
      expect(irsim('link', '--item-status', `${'a'.repeat(20)}:open`, '--from', 'b'.repeat(16)).status).toBe(3)
      expect(irsim('link', '--item-status', '../x:open', '--from', 'b'.repeat(16)).status).toBe(1)
      expect(irsim('link', '--item-status', `${'a'.repeat(20)}:open`, '--from', '../x').status).toBe(1)
    }, 30_000)
  })

  it.skipIf(process.platform === 'linux' && !existsSync('/run/systemd/system'))(
    'writes the login service only when asked, and removes it',
    () => {
      env.HOME = join(dir, 'home')
      env.XDG_CONFIG_HOME = join(dir, 'home', '.config')
      const service = () =>
        spawnSync('find', [env.HOME as string, '-name', '*irsim*'], { encoding: 'utf8' }).stdout.trim()
      mkdirSync(env.HOME)
      irsim('link')
      expect(service()).toBe('')
      const on = irsim('link', '--at-login', 'on')
      expect(on.status, on.stderr).toBe(0)
      expect(service()).not.toBe('')
      const file = service().split('\n').find((one) => !one.includes('.wants')) as string
      expect(readFileSync(file, 'utf8')).toContain(join(dir, 'prefix', 'current', 'bin', 'irsim'))
      expect(irsim('link', '--at-login', 'off').status).toBe(0)
      expect(service()).toBe('')
    },
    30_000,
  )
})
