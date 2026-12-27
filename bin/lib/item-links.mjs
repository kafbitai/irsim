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
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { homedir, userInfo } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pidAlive, registerProcess } from './installs.mjs'
import { isLoopbackHost, resolvePublicHost } from './public-host.mjs'

/**
 * Canvas links for Orca work items. `irsim link` prints an address that stays the same for a project.
 * A small gateway process answers it: it starts the canvas when it is down and redirects to it. The
 * gateway also reads the items that carry a link, keeps the canvas of an open item up, and stops a
 * canvas that irsim started once every item is closed.
 *
 * The bot of an item can be on another computer than the canvas. Then the gateway next to the bot reads the
 * item, and reports the status to the computer of the canvas through the Orca pairing of the two computers.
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
const REPORT_STATES = ['open', 'closed', 'none']
/** The exit code of `irsim link --item-status` for a link that this computer did not make. */
export const UNKNOWN_LINK = 3
const REPORT_TIMEOUT_MS = 20_000
const REPORT_AGAIN_MS = 24 * 3_600_000

const pollMs = () => Number(process.env.IRSIM_LINK_POLL_MS) || 5 * 60_000
/** A canvas younger than this is not stopped, so a page that is still loading keeps it. */
const graceMs = () => Number(process.env.IRSIM_LINK_GRACE_MS) || 10 * 60_000

export const stateDir = (env = process.env) =>
  env.IRSIM_STATE_DIR || join(env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'irsim')

const linksDir = () => join(stateDir(), 'links')
const configFile = () => join(stateDir(), 'link-gateway.json')
const recordFile = (id) => join(linksDir(), `${id}.json`)
const remoteDir = () => join(stateDir(), 'remote')
const reportsFile = () => join(stateDir(), 'item-reports.json')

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
/** Names this computer in its reports, without a detail of it. */
const reportSource = (config) => createHash('sha256').update(`report ${config.secret}`).digest('hex').slice(0, 16)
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

/** Whether this computer has work for a gateway: a link, or items of its bots to report to other computers. */
const isNeeded = (config) => config.watch === true || readRecords().length > 0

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

/** Starts the gateway when this computer needs one and none runs. Does nothing on a machine without links. */
export const ensureGateway = async () => {
  const config = readConfig()
  if (!config || !isNeeded(config)) return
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

/** The saved settings, with the Orca command. It is known only inside Orca: on Linux a plain `orca` can be the screen reader. */
const noteOrca = async (env) => {
  const config = await configured()
  const orca = env.ORCA_CLI_COMMAND?.trim()
  if (!orca || orca === config.orca) return config
  const next = { ...config, orca }
  writeJson(configFile(), next)
  return next
}

/** Turns the reports to other computers on or off, on the computer of the bots. */
export const setWatch = async (on, env = process.env) => {
  const config = await noteOrca(env)
  if (on && !config.orca) throw new Error('run this in an Orca terminal or chat, so irsim knows the orca command')
  writeJson(configFile(), { ...config, watch: on })
  await ensureGateway()
}

/** The stable address of a project, with the page and board to open. Registers the project and starts the gateway. */
export const linkFor = async ({ root, design, page, board }, env = process.env) => {
  const config = await noteOrca(env)
  const id = idOf(config, root)
  const known = readJson(recordFile(id))
  // The id is the same as before a --forget, so what was reported then must not count again.
  if (!known) dropRemoteStates(id)
  if (known?.design !== design) saveRecord({ ...known, id, root: real(root), design })
  await ensureGateway()
  const path = page ? `/p/${encodeURIComponent(page)}${board ? `?board=${encodeURIComponent(board)}` : ''}` : ''
  return { url: `http://${config.publicHost}:${config.port}/c/${id}${path}`, local: isLoopbackHost(config.publicHost) }
}

export const forgetLink = (root) => {
  const config = readConfig()
  const id = config && idOf(config, root)
  if (!id || !existsSync(recordFile(id))) return false
  // The record goes first: a report that arrives now finds no link and is refused.
  rmSync(recordFile(id), { force: true })
  dropRemoteStates(id)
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
      [...args, '--json'],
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

const hostOf = (address) => {
  try {
    return new URL(address).hostname
  } catch {
    return ''
  }
}

const canvasLinks = (item) =>
  (Array.isArray(item?.links) ? item.links : [])
    .filter((link) => link?.kind === 'url')
    .map((link) => ({ id: LINK_ID.exec(String(link.ref))?.[1], host: hostOf(link.ref) }))
    .filter((link) => link.id)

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
const confirmItems = async (orca, { id, items }) => {
  let closed = false
  for (const number of items) {
    const { item } = await orcaJson(orca, ['bot', 'item', 'show', String(number)])
    if (!item) throw new Error('no item')
    if (CLOSED.has(item.status)) closed = true
    else if (canvasLinks(item).some((link) => link.id === id)) return 'open'
  }
  return closed ? 'closed' : 'none'
}

/** The open items of the bots on this computer, as the item numbers and the host per link id. */
const readOpenItems = async (orca) => {
  const { bots } = await orcaJson(orca, ['bot', 'list'])
  if (!Array.isArray(bots)) throw new Error('orca listed no bots')
  const open = new Map()
  for (const bot of bots) {
    const args = ['bot', 'item', 'list', '--bot', String(bot.id ?? bot.name), '--limit', '100']
    const { items } = await orcaJson(orca, args)
    for (const item of items ?? []) {
      if (CLOSED.has(item.status)) continue
      for (const { id, host } of canvasLinks(item))
        open.set(id, { host, items: [...new Set([...(open.get(id)?.items ?? []), item.number])] })
    }
  }
  return open
}

/** Stores what another computer says about the items of a link. False for a link that is not from here. */
export const noteItemStatus = async (report, source) => {
  const [, id, state] = /^([0-9a-f]{20}):([a-z]+)$/.exec(report) ?? []
  if (!id || !REPORT_STATES.includes(state) || !/^[0-9a-f]{16}$/.test(source ?? ''))
    throw new Error('--item-status needs <link id>:open, closed or none, and --from <computer id>')
  if (!existsSync(recordFile(id))) return false
  const file = join(remoteDir(), `${id}.${source}.json`)
  if (state === 'none') rmSync(file, { force: true })
  else writeJson(file, { state, at: Date.now() })
  await ensureGateway()
  return true
}

const remoteFiles = (id) => {
  let names = []
  try {
    names = readdirSync(remoteDir())
  } catch {}
  return names.filter((name) => name.startsWith(`${id}.`) && name.endsWith('.json')).map((name) => join(remoteDir(), name))
}

const remoteStates = (id) => remoteFiles(id).map((file) => readJson(file)?.state ?? 'unknown')

const dropRemoteStates = (id) => {
  for (const file of remoteFiles(id)) rmSync(file, { force: true })
}

/** What the items on this computer say about a link: open, closed, none, or unknown when they cannot be read. */
const localState = async (orca, open, record) => {
  if (!orca) return 'none'
  if (!open) return 'unknown'
  const items = open.get(record.id)?.items
  if (items) {
    if (record.closed || JSON.stringify(items) !== JSON.stringify(record.items))
      saveRecord({ ...record, items, closed: false })
    return 'open'
  }
  if (record.closed) return 'closed'
  if (!record.items?.length) return 'none'
  const state = await confirmItems(orca, record).catch(() => 'unknown')
  if (state === 'none' || state === 'closed') saveRecord({ ...record, items: [], closed: state === 'closed' })
  return state
}

/** The computers where a report terminal of this gateway may still be open. */
const untidy = new Set()

const reportTitle = (source) => `irsim item status ${source.slice(0, 8)}`

/**
 * Closes the report terminals of this gateway on a paired computer. They are found by title, because a slow
 * connection can lose the answer to a create or a close. Reports go out one at a time, so none is in use.
 */
const closeReportTerminals = async (orca, environment, source) => {
  const on = ['--environment', environment]
  const { terminals } = await orcaJson(orca, ['terminal', 'list', '--limit', '1000', ...on])
  for (const one of terminals ?? [])
    if (one.title === reportTitle(source))
      await orcaJson(orca, ['terminal', 'close', '--terminal', one.handle, '--tab', ...on])
  untidy.delete(environment)
}

/**
 * Runs `irsim link --item-status` on a paired computer, in a background terminal of its Orca. The exit code is
 * the answer, so nothing is read back. The pairing of the two computers protects the connection.
 */
const sendReport = async (orca, environment, id, state, source) => {
  const on = ['--environment', environment]
  await closeReportTerminals(orca, environment, source)
  const { worktrees } = await orcaJson(orca, ['worktree', 'list', ...on])
  const place = (worktrees ?? []).find((one) => one.isMainWorktree && !one.isArchived) ?? worktrees?.[0]
  if (!place) throw new Error('no workspace there')
  const command = `exec irsim link --item-status ${id}:${state} --from ${source}`
  const args = ['--worktree', `id:${place.id}`, '--title', reportTitle(source), '--command', command]
  untidy.add(environment)
  const { terminal } = await orcaJson(orca, ['terminal', 'create', ...on, ...args])
  const target = ['--terminal', terminal.handle, ...on]
  try {
    const timeout = ['--for', 'exit', '--timeout-ms', String(REPORT_TIMEOUT_MS)]
    const { wait: ended } = await orcaJson(orca, ['terminal', 'wait', ...target, ...timeout])
    if (ended?.satisfied === true && ended.exitCode === 0) return 'stored'
    if (ended?.satisfied === true && ended.exitCode === UNKNOWN_LINK) return 'unknown'
    throw new Error(`irsim gave no answer there (exit code ${ended?.exitCode ?? 'none'})`)
  } finally {
    await orcaJson(orca, ['terminal', 'close', ...target, '--tab']).then(
      () => untidy.delete(environment),
      (error) => console.log(`could not close a report terminal, the next check tries again: ${error.message}`),
    )
  }
}

/** Finds the computer of a link and reports to it. `unsure` when a computer gave no answer. */
const deliver = async (orca, environments, down, { id, entry, state, source }) => {
  const near = (one) => (one.endpoints ?? []).some((end) => entry.host && hostOf(end.endpoint) === entry.host)
  const known = environments.filter((one) => one.id === entry.environment)
  const targets = known.length > 0 ? known : [...environments].sort((a, b) => Number(near(b)) - Number(near(a)))
  let unsure = false
  for (const target of targets) {
    if (!down.has(target.id)) {
      try {
        if ((await sendReport(orca, target.id, id, state, source)) === 'stored') return { environment: target.id }
        continue
      } catch (error) {
        down.add(target.id)
        console.log(`could not report item status to ${target.name ?? target.id}: ${error.message}`)
      }
    }
    unsure = true
  }
  return { unsure }
}

/**
 * Reports the status of items here whose link was made on another computer: when it changes, and once a day
 * while an item is open. A report without an answer is sent again later.
 */
const reportItems = async (config, open) => {
  const mine = new Set(readRecords().map((record) => record.id))
  const reports = readJson(reportsFile()) ?? {}
  for (const [id, found] of open) if (!mine.has(id)) reports[id] = { ...reports[id], ...found }
  const down = new Set()
  for (const environment of [...untidy])
    await closeReportTerminals(config.orca, environment, reportSource(config)).catch(() => down.add(environment))
  let environments = null
  for (const [id, entry] of Object.entries(reports)) {
    const state = open.has(id)
      ? 'open'
      : await confirmItems(config.orca, { id, items: entry.items }).catch(() => 'unknown')
    if (state === 'unknown') continue
    const now = Date.now()
    const { items, host } = entry
    if (state !== 'open' && !entry.environment && !entry.unsure) delete reports[id]
    else if (entry.sent === state && now - entry.at < REPORT_AGAIN_MS) continue
    else if (entry.tried === state && entry.retry > now) continue
    else {
      environments ??= (await orcaJson(config.orca, ['environment', 'list'])).environments ?? []
      const result = await deliver(config.orca, environments, down, { id, entry, state, source: reportSource(config) })
      if (result.unsure) reports[id] = { ...entry, unsure: true, tried: state, retry: now + 3 * pollMs() }
      else if (state !== 'open') delete reports[id]
      else if (result.environment) reports[id] = { items, host, environment: result.environment, sent: state, at: now }
      else reports[id] = { items, host, tried: state, retry: now + 12 * pollMs() }
    }
    writeJson(reportsFile(), reports)
  }
}

const readItems = async () => {
  const config = readConfig()
  if (!config) return
  const { orca } = config
  let open = null
  if (orca)
    open = await readOpenItems(orca).catch((error) => {
      console.log(`could not read the Orca items: ${error.message}`)
      return null
    })
  for (const record of readRecords()) {
    const states = [await localState(orca, open, record), ...remoteStates(record.id)]
    if (states.includes('open')) await keepUp(record)
    else if (states.includes('closed') && !states.includes('unknown')) await stopIdleCanvas(record)
  }
  if (config.watch && open) await reportItems(config, open)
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
    if (next !== null || !isNeeded(readConfig() ?? config)) {
      server.close()
      server.closeAllConnections()
      if (next) spawnGateway(next)
      process.exit(0)
    }
    await readItems().catch((error) => console.log(`the item check failed: ${error.message}`))
  }
}

const configHome = (env = process.env) => env.XDG_CONFIG_HOME || join(homedir(), '.config')
const systemd = (text) => `"${text.replace(/[\\"]/g, '\\$&').replace(/%/g, '%%')}"`

/** The files of the login service: the first one is the service, and `wants` links it to the login. */
const loginFiles = () => {
  if (process.platform === 'darwin')
    return { file: join(homedir(), 'Library', 'LaunchAgents', 'com.kafbit.irsim.links.plist') }
  const dir = join(configHome(), 'systemd', 'user')
  return { file: join(dir, 'irsim-links.service'), wants: join(dir, 'default.target.wants', 'irsim-links.service') }
}

const removeFile = (file) => {
  if (!file) return false
  try {
    unlinkSync(file)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

/**
 * Off. Returns whether there was a service. The gateway that runs now keeps running. With a prefix, only the
 * service of that install.
 */
export const removeLoginService = (prefix = '') => {
  const { file, wants } = loginFiles()
  if (prefix && !(existsSync(file) && readFileSync(file, 'utf8').includes(`${prefix}/`))) return false
  const wanted = removeFile(wants)
  return removeFile(file) || wanted
}

/**
 * On: the system runs `irsim link --start` at login, with the PATH of now, because a login service has none of
 * the shell settings that find node, orca and the agents. It writes the files only and starts nothing.
 */
export const installLoginService = () => {
  if (process.platform === 'linux' && !existsSync('/run/systemd/system'))
    throw new Error('the login service needs systemd, run irsim link --start at login another way')
  if (process.platform !== 'linux' && process.platform !== 'darwin')
    throw new Error(`no login service for ${process.platform}`)
  const current = join(dirname(ROOT), 'current', 'bin', 'irsim')
  const launcher = existsSync(join(ROOT, 'VERSION')) && existsSync(current) ? current : LAUNCHER
  const command = ['/usr/bin/env', 'node', launcher, 'link', '--start']
  const names = ['PATH', 'IRSIM_STATE_DIR', 'XDG_STATE_HOME', 'ORCA_USER_DATA_PATH']
  const env = names.filter((name) => process.env[name]).map((name) => [name, process.env[name]])
  const { file, wants } = loginFiles()
  mkdirSync(dirname(file), { recursive: true })
  if (!wants) {
    const strings = command.map((one) => `<string>${escapeHtml(one)}</string>`).join('')
    const variables = env.map(([name, value]) => `<key>${name}</key><string>${escapeHtml(value)}</string>`).join('')
    writeFileSync(
      file,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.kafbit.irsim.links</string>
<key>ProgramArguments</key><array>${strings}</array>
<key>EnvironmentVariables</key><dict>${variables}</dict>
<key>RunAtLoad</key><true/>
<key>AbandonProcessGroup</key><true/>
</dict></plist>
`,
    )
    return { file }
  }
  // KillMode=process: the gateway and the canvases it starts live longer than this short command.
  writeFileSync(
    file,
    `[Unit]
Description=irsim canvas links

[Service]
Type=oneshot
RemainAfterExit=yes
KillMode=process
${env.map(([name, value]) => `Environment=${systemd(`${name}=${value}`)}`).join('\n')}
ExecStart=${command.map((one) => systemd(one).replace(/\$/g, '$$$$')).join(' ')}

[Install]
WantedBy=default.target
`,
  )
  mkdirSync(dirname(wants), { recursive: true })
  removeFile(wants)
  symlinkSync(file, wants)
  const user = userInfo().username
  const linger = spawnSync('loginctl', ['show-user', user, '--property=Linger', '--value'], { encoding: 'utf8', timeout: 5000 })
  return { file, needsLogin: linger.stdout?.trim() !== 'yes' }
}
