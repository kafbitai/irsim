import { execFile, spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync,
  existsSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pidAlive, registerProcess } from './installs.mjs'
import { isLoopbackHost, resolvePublicHost } from './public-host.mjs'

/**
 * Canvas links for Orca work items. `irsim link` prints an address that stays the same for a project.
 * A small gateway process answers it: it starts the canvas when it is down and redirects to it. The
 * gateway also reads the items that carry a link, keeps the canvas of an open item up, and stops a
 * canvas that irsim started once every item is closed.
 */

const ROOT = join(dirname(realpathSync(fileURLToPath(import.meta.url))), '..', '..')
const LAUNCHER = join(ROOT, 'bin', 'irsim')
const FIRST_PORT = 3199
const LAST_PORT = 3190
const START_TIMEOUT_MS = 30_000
const ORCA_TIMEOUT_MS = 30_000
const MAX_START_FAILURES = 3
const LINK_ID = /\/c\/([0-9a-f]{20})(?=[/?#]|$)/
const CLOSED = new Set(['done', 'canceled'])

const pollMs = () => Number(process.env.IRSIM_LINK_POLL_MS) || 5 * 60_000
/** A canvas younger than this is not stopped, so a page that is still loading keeps it. */
const graceMs = () => Number(process.env.IRSIM_LINK_GRACE_MS) || 10 * 60_000

export const stateDir = (env = process.env) =>
  env.IRSIM_STATE_DIR || join(env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'irsim')

const linksDir = () => join(stateDir(), 'links')
const configFile = () => join(stateDir(), 'link-gateway.json')
const recordFile = (id) => join(linksDir(), `${id}.json`)

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

const writeJson = (file, value) => {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, file)
}

const real = (path) => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

const portOpen = (port) =>
  new Promise((done) => {
    const socket = connect({ port, host: '127.0.0.1', timeout: 400 })
    socket.once('connect', () => (socket.destroy(), done(true)))
    socket.once('timeout', () => (socket.destroy(), done(true)))
    socket.once('error', () => done(false))
  })

const getJson = async (url) => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500), redirect: 'error' })
    return response.ok ? await response.json() : null
  } catch {
    return null
  }
}

const readConfig = () => {
  const config = readJson(configFile())
  return config && typeof config.secret === 'string' && Number.isInteger(config.port) ? config : null
}

const createConfig = async () => {
  let port = null
  for (let one = FIRST_PORT; one >= LAST_PORT && port === null; one--) if (!(await portOpen(one))) port = one
  if (port === null) throw new Error(`no free port for the link gateway in ${LAST_PORT}..${FIRST_PORT}`)
  const config = { secret: randomBytes(24).toString('hex'), port, host: '127.0.0.1', publicHost: 'localhost' }
  const temporary = `${configFile()}.${process.pid}.new`
  writeJson(temporary, config)
  try {
    // A link fails when the file exists, so two first runs agree on one secret and one port.
    linkSync(temporary, configFile())
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error
  } finally {
    rmSync(temporary, { force: true })
  }
  const saved = readConfig()
  if (!saved) throw new Error(`could not read ${configFile()}`)
  return saved
}

const configured = async () => readConfig() ?? (await createConfig())

/** The bind address and link host a person saved with `irsim link --host`, or null. */
export const savedHost = () => {
  const config = readConfig()
  return config && !isLoopbackHost(config.host) ? { host: config.host, publicHost: config.publicHost } : null
}

const keyOf = (config) => createHash('sha256').update(`key ${config.secret}`).digest('hex').slice(0, 16)
const idOf = (config, root) =>
  createHash('sha256').update(`link ${config.secret} ${real(root)}`).digest('hex').slice(0, 20)

const readRecords = () => {
  let names = []
  try {
    names = readdirSync(linksDir())
  } catch {}
  return names
    .filter((name) => /^[0-9a-f]{20}\.json$/.test(name))
    .map((name) => ({ ...readJson(join(linksDir(), name)), id: name.slice(0, 20) }))
    .filter((record) => typeof record.root === 'string' && typeof record.design === 'string')
}

const saveRecord = (record) => writeJson(recordFile(record.id), record)

/**
 * The environment of a process that outlives the agent that asked for it. It does not carry the identity
 * of that agent, or the ports and folders of its project.
 */
const cleanEnv = (extra = {}) => {
  const env = {}
  for (const [name, value] of Object.entries(process.env)) {
    if (/^ORCA_/.test(name) && !/^ORCA_USER_DATA(_PATH)?$/.test(name)) continue
    if (/^(IRSIM_(PORT|DESIGN_DIR|DATA_DIR|ROOT|DETACHED|RELAUNCHED)|DESIGN_PORT|CANVAS_\w+|PORT|HOSTNAME)$/.test(name))
      continue
    env[name] = value
  }
  return { ...env, ...extra }
}

const isIrsim = (pid) => {
  if (!Number.isInteger(pid) || pid <= 1 || !pidAlive(pid)) return false
  const result = spawnSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 })
  return result.status === 0 && /\bbin\/irsim\b/.test(result.stdout)
}

const gatewayHealth = async (config) => {
  const body = await getJson(`http://127.0.0.1:${config.port}/health`)
  return body?.key === keyOf(config) ? body : null
}

const spawnGateway = (launcher = LAUNCHER) => {
  const log = openSync(join(stateDir(), 'link-gateway.log'), 'w', 0o600)
  const child = spawn(process.execPath, [launcher, 'link', '--gateway'], {
    cwd: stateDir(),
    detached: true,
    stdio: ['ignore', log, log],
    env: cleanEnv(),
  })
  child.on('error', () => {})
  child.unref()
  closeSync(log)
}

/** Starts the gateway when a project has a link and no gateway runs. Does nothing on a machine without links. */
export const ensureGateway = async () => {
  const config = readConfig()
  if (!config || readRecords().length === 0) return
  const running = await gatewayHealth(config)
  if (running) {
    if (running.host === config.host && running.publicHost === config.publicHost) return
    if (isIrsim(running.pid)) process.kill(running.pid, 'SIGTERM')
    for (let i = 0; i < 50 && (await portOpen(config.port)); i++) await wait(100)
  }
  if (await portOpen(config.port))
    throw new Error(`port ${config.port} of the link gateway is used by another program, stop that program first`)
  spawnGateway()
  for (let i = 0; i < 100; i++) {
    if (await gatewayHealth(config)) return
    await wait(100)
  }
  throw new Error(`the link gateway did not start, see ${join(stateDir(), 'link-gateway.log')}`)
}

export const setLinkHost = async (host, publicHost, env = process.env) => {
  const config = await configured()
  const loopback = isLoopbackHost(host)
  if (!loopback && host !== '0.0.0.0' && host !== '::')
    throw new Error('--host must be 127.0.0.1, 0.0.0.0 or ::, because irsim itself uses the loopback address')
  const shown = loopback
    ? 'localhost'
    : resolvePublicHost({ ...env, IRSIM_PUBLIC_HOST: publicHost || env.IRSIM_PUBLIC_HOST || 'auto' }, host)
  if (!loopback && (isLoopbackHost(shown) || !/^[A-Za-z0-9.-]+$/.test(shown)))
    throw new Error('pass --public-host with the name or IPv4 address that other computers use for this one')
  writeJson(configFile(), { ...config, host: loopback ? '127.0.0.1' : host, publicHost: shown.toLowerCase() })
  await ensureGateway()
  return readConfig()
}

/** The stable address of a project, with the page and board to open. Registers the project and starts the gateway. */
export const linkFor = async ({ root, design, page, board }, env = process.env) => {
  let config = await configured()
  // The command is known only inside Orca. On Linux a plain `orca` can be the screen reader.
  const orca = env.ORCA_CLI_COMMAND?.trim()
  if (orca && orca !== config.orca) {
    config = { ...config, orca }
    writeJson(configFile(), config)
  }
  const id = idOf(config, root)
  const known = readJson(recordFile(id))
  if (known?.design !== design) saveRecord({ ...known, id, root: real(root), design })
  await ensureGateway()
  const path = page ? `/p/${encodeURIComponent(page)}${board ? `?board=${encodeURIComponent(board)}` : ''}` : ''
  return { url: `http://${config.publicHost}:${config.port}/c/${id}${path}`, local: isLoopbackHost(config.publicHost) }
}

export const forgetLink = (root) => {
  const config = readConfig()
  if (!config || !existsSync(recordFile(idOf(config, root)))) return false
  rmSync(recordFile(idOf(config, root)), { force: true })
  return true
}

/** `serve` notes its process here, so the gateway knows the port and whether irsim or a person started it. */
export const serverFile = (root) => join(root, '.irsim', 'server.json')

export const noteServer = (root, port, env = process.env) => {
  const file = serverFile(root)
  try {
    writeJson(file, { pid: process.pid, port, auto: env.IRSIM_AUTO_STARTED === '1', at: Date.now() })
  } catch {
    return
  }
  process.on('exit', () => {
    if (readJson(file)?.pid === process.pid) rmSync(file, { force: true })
  })
}

const runningCanvas = async (root) => {
  let recorded = NaN
  try {
    recorded = Number(readFileSync(join(root, '.irsim', 'port'), 'utf8').trim())
  } catch {}
  for (const port of new Set([readJson(serverFile(root))?.port, recorded])) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) continue
    const health = await getJson(`http://localhost:${port}/api/health`)
    if (health?.ok === true && typeof health.root === 'string' && real(health.root) === real(root))
      return { port, host: health.host, viewers: health.viewers }
  }
  return null
}

const isRemoved = (record) => !existsSync(record.root) || !existsSync(record.design)

const starting = new Map()

const startCanvas = (record) => {
  const pending = starting.get(record.id)
  if (pending) return pending
  const run = async () => {
    const found = await runningCanvas(record.root)
    if (found) return found
    mkdirSync(join(record.root, '.irsim'), { recursive: true })
    const log = openSync(join(record.root, '.irsim', 'canvas.log'), 'w')
    let failed = false
    const child = spawn(process.execPath, [LAUNCHER, 'serve', '--design-dir', record.design], {
      cwd: record.root,
      detached: true,
      stdio: ['ignore', log, log],
      env: cleanEnv({ IRSIM_DETACHED: '1', IRSIM_AUTO_STARTED: '1' }),
    })
    closeSync(log)
    child.on('error', () => (failed = true))
    child.on('exit', () => (failed = true))
    child.unref()
    const deadline = Date.now() + START_TIMEOUT_MS
    while (Date.now() < deadline) {
      await wait(200)
      const canvas = await runningCanvas(record.root)
      if (canvas) return canvas
      if (failed) break
    }
    throw new Error(`The canvas did not start. The log is in ${join(record.root, '.irsim', 'canvas.log')}`)
  }
  const promise = run().finally(() => starting.delete(record.id))
  starting.set(record.id, promise)
  return promise
}

const orcaJson = (command, args) =>
  new Promise((done, failed) => {
    execFile(
      command,
      ['bot', ...args, '--json'],
      { timeout: ORCA_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024, env: cleanEnv() },
      (error, stdout) => {
        try {
          const body = JSON.parse(stdout)
          if (body.ok === true && body.result) return done(body.result)
        } catch {}
        failed(error ?? new Error('orca gave no result'))
      },
    )
  })

const linkIds = (item) =>
  (Array.isArray(item?.links) ? item.links : [])
    .filter((link) => link?.kind === 'url')
    .map((link) => LINK_ID.exec(String(link.ref))?.[1])
    .filter(Boolean)

/** Stops a canvas only when irsim started it, no tab shows it and no agent session uses it. */
const stopIdleCanvas = async (record) => {
  const note = readJson(serverFile(record.root))
  if (note?.auto !== true || !(Date.now() - note.at > graceMs())) return
  const canvas = await runningCanvas(record.root)
  if (!canvas || canvas.port !== note.port || canvas.viewers !== 0) return
  const sessions = await getJson(`http://localhost:${canvas.port}/api/sessions`)
  if (!Array.isArray(sessions) || sessions.length > 0 || !isIrsim(note.pid)) return
  console.log(`stopping the canvas of ${record.root}: its items are closed`)
  process.kill(note.pid, 'SIGTERM')
}

const failures = new Map()

const keepUp = async (record) => {
  if (isRemoved(record) || (failures.get(record.id) ?? 0) >= MAX_START_FAILURES) return
  if (await runningCanvas(record.root)) return failures.delete(record.id)
  try {
    console.log(`starting the canvas of ${record.root}: its item is open`)
    await startCanvas(record)
    failures.delete(record.id)
  } catch (error) {
    failures.set(record.id, (failures.get(record.id) ?? 0) + 1)
    console.log(error.message)
  }
}

/** What the known items of a link say now that none of them is in the list of open items. */
const confirmItems = async (orca, record) => {
  let closed = false
  for (const number of record.items) {
    const { item } = await orcaJson(orca, ['item', 'show', String(number)])
    if (!item) throw new Error('no item')
    if (CLOSED.has(item.status)) closed = true
    else if (linkIds(item).includes(record.id)) return 'open'
  }
  return closed ? 'closed' : 'unlinked'
}

const readItems = async () => {
  const orca = readConfig()?.orca
  if (!orca || readRecords().length === 0) return
  const { bots } = await orcaJson(orca, ['list'])
  const open = new Map()
  for (const bot of Array.isArray(bots) ? bots : []) {
    const { items } = await orcaJson(orca, ['item', 'list', '--bot', String(bot.id ?? bot.name), '--limit', '100'])
    for (const item of items ?? []) {
      if (CLOSED.has(item.status)) continue
      for (const id of linkIds(item)) open.set(id, [...(open.get(id) ?? []), item.number])
    }
  }
  for (const record of readRecords()) {
    const items = open.get(record.id)
    if (items) {
      if (record.closed || JSON.stringify(items) !== JSON.stringify(record.items))
        saveRecord({ ...record, items, closed: false })
      await keepUp(record)
    } else if (record.closed) {
      await stopIdleCanvas(record)
    } else if (record.items?.length) {
      const state = await confirmItems(orca, record).catch(() => 'unknown')
      if (state === 'open') await keepUp(record)
      if (state === 'unlinked') saveRecord({ ...record, items: [] })
      if (state === 'closed') {
        saveRecord({ ...record, items: [], closed: true })
        await stopIdleCanvas(record)
      }
    }
  }
}

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

const page = (response, status, title, text, hostname, button = '') => {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'same-origin',
    'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self' http://${hostname}:*`,
  })
  response.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escapeHtml(title)}</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:36rem;margin:20vh auto;padding:0 1rem;overflow-wrap:anywhere}button{font:inherit;padding:.4rem 1rem}</style>
<h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>${button}</html>`)
}

/**
 * A request from the person: typed, opened from another app, or from a page of this gateway. A browser leaves
 * the header out on a plain http address that is not localhost, and that request gets the button instead.
 */
const isDirect = (request) =>
  ['none', 'same-origin'].includes(request.headers['sec-fetch-site'] ?? '') && !request.headers['sec-purpose']

const answer = async (config, request, response) => {
  let hostname = ''
  try {
    const url = new URL(`http://${request.headers.host}`)
    if (Number(url.port || 80) === config.port) hostname = url.hostname
  } catch {}
  // Another site can point its own name at this address, so only the names of this gateway are answered.
  if (!isLoopbackHost(hostname) && hostname !== config.publicHost) hostname = ''
  if (!hostname) {
    response.writeHead(403).end()
    return
  }
  const url = new URL(request.url ?? '/', `http://${hostname}:${config.port}`)
  if (url.pathname === '/health') {
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    response.end(
      JSON.stringify({ ok: true, key: keyOf(config), pid: process.pid, host: config.host, publicHost: config.publicHost }),
    )
    return
  }
  const id = LINK_ID.exec(url.pathname)?.[1]
  const prefix = `/c/${id}`
  const record = id && url.pathname.startsWith(prefix) ? readRecords().find((one) => one.id === id) : null
  if (!record) return page(response, 404, 'Unknown canvas link', 'irsim has no project for this link on this computer.', hostname)
  if (isRemoved(record))
    return page(
      response,
      410,
      'This workspace was removed',
      `${basename(record.root)} is no longer on this computer, or its design folder moved. The link pointed at ${record.design}.`,
      hostname,
    )
  const post = request.method === 'POST'
  if (!post && request.method !== 'GET') {
    response.writeHead(request.method === 'HEAD' ? 200 : 405).end()
    return
  }
  if (post && request.headers.origin !== `http://${request.headers.host}`) {
    response.writeHead(403).end()
    return
  }
  let canvas = await runningCanvas(record.root)
  if (!canvas) {
    if (!post && !isDirect(request))
      return page(
        response,
        200,
        'The canvas is not running',
        `Start the canvas of ${basename(record.root)} to open it.`,
        hostname,
        '<form method="post"><button>Start the canvas</button></form>',
      )
    try {
      canvas = await startCanvas(record)
      failures.delete(record.id)
    } catch (error) {
      return page(response, 502, 'The canvas did not start', error.message, hostname)
    }
  }
  if (!isLoopbackHost(hostname) && isLoopbackHost(canvas.host))
    return page(
      response,
      409,
      'The canvas is open to its own computer only',
      `The canvas of ${basename(record.root)} was started on 127.0.0.1. Stop it, then open this link again.`,
      hostname,
    )
  const rest = url.pathname.slice(prefix.length) || '/'
  response.writeHead(post ? 303 : 302, {
    location: `http://${isLoopbackHost(hostname) ? 'localhost' : hostname}:${canvas.port}${rest}${url.search}`,
    'cache-control': 'no-store',
  })
  response.end()
}

/** The launcher that took over after an update, null while this one is current, or '' when this one is gone. */
const successor = () => {
  if (!existsSync(LAUNCHER)) return ''
  const current = join(dirname(ROOT), 'current')
  if (!existsSync(join(ROOT, 'VERSION')) || !existsSync(current) || real(current) === real(ROOT)) return null
  return join(current, 'bin', 'irsim')
}

export const runGateway = async () => {
  const config = readConfig()
  if (!config) throw new Error('no link was made on this computer, run irsim link')
  const server = createServer((request, response) => {
    answer(config, request, response).catch((error) => {
      console.error(error)
      if (!response.headersSent) response.writeHead(500)
      response.end()
    })
  })
  await new Promise((done, failed) => {
    server.once('error', failed)
    server.listen(config.port, config.host, done)
  })
  const pidFile = existsSync(join(ROOT, 'VERSION')) ? registerProcess(ROOT, process.pid, { kind: 'links' }) : null
  process.on('exit', () => pidFile && rmSync(pidFile, { force: true }))
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0))
  process.on('SIGHUP', () => {})
  for (;;) {
    await wait(pollMs())
    const next = successor()
    if (next !== null || readRecords().length === 0) {
      server.close()
      server.closeAllConnections()
      if (next) spawnGateway(next)
      process.exit(0)
    }
    await readItems().catch((error) => console.log(`could not read the Orca items: ${error.message}`))
  }
}
