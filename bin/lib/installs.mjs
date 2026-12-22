import { spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const VERSION_FOLDER = /^\d+\.\d+\.\d+/
const EXTRA_BUILD = /\+(local|release)\./
const LEGACY_LOCAL = /-local$/
const CLOCK_TOLERANCE_MS = 60_000

const real = (path) => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

const read = (path) => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

const list = (path) => {
  try {
    return readdirSync(path)
  } catch {
    return []
  }
}

const pidOf = (name) => (/^[1-9]\d*$/.test(name) ? Number(name) : null)

export const pidAlive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

export const registerProcess = (root, pid, details) => {
  const file = join(root, '.pids', String(pid))
  try {
    mkdirSync(join(root, '.pids'), { recursive: true })
    writeFileSync(file, JSON.stringify(details))
    return file
  } catch {
    return null
  }
}

const elapsedMs = (etime) => {
  const [clock, days = '0'] = etime.split('-').reverse()
  const seconds = clock.split(':').reduce((total, part) => total * 60 + Number(part), 0)
  return (Number(days) * 86_400 + seconds) * 1000
}

const processTable = () => {
  const table = new Map()
  const result = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,etime=,command='], {
    encoding: 'utf8',
    timeout: 15_000,
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.error || result.status !== 0) return table
  const now = Date.now()
  for (const line of result.stdout.split('\n')) {
    const [, pid, etime, command] = /^\s*(\d+)\s+([\d:-]+)\s+(.*)$/.exec(line) ?? []
    if (pid) table.set(Number(pid), { started: now - elapsedMs(etime), command })
  }
  return table
}

/** The working folder of each process, or null where the system cannot list them. */
const workingFolders = () => {
  const folders = new Map()
  if (process.platform === 'linux') {
    for (const name of list('/proc')) {
      const pid = pidOf(name)
      if (pid === null) continue
      try {
        folders.set(pid, readlinkSync(`/proc/${pid}/cwd`).replace(/ \(deleted\)$/, ''))
      } catch {}
    }
    return folders
  }
  const result = spawnSync('lsof', ['-w', '-d', 'cwd', '-Fpn'], {
    encoding: 'utf8',
    timeout: 15_000,
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.error || !result.stdout) return null
  let pid = null
  for (const line of result.stdout.split('\n')) {
    if (line.startsWith('p')) pid = pidOf(line.slice(1))
    else if (line.startsWith('n') && pid !== null) folders.set(pid, line.slice(1))
  }
  return folders
}

/**
 * The processes that run from each folder of the prefix. A server is found by the file it writes in
 * `.pids` and by its working folder, because an in-place install of an older irsim removed `.pids`
 * under running servers. A pid file older than the process that has its pid is left over from a
 * process that is gone. `unplaced` is true when a process may run from a folder that cannot be told.
 */
export const processesOf = (prefix) => {
  const root = real(prefix)
  const table = processTable()
  const folders = new Map()
  const registered = new Set()
  const add = (folder, pid) => folders.set(folder, (folders.get(folder) ?? new Set()).add(pid))
  for (const folder of list(root)) {
    if (folder === 'current') continue
    for (const name of list(join(root, folder, '.pids'))) {
      const pid = pidOf(name)
      const file = join(root, folder, '.pids', name)
      let written = 0
      try {
        written = statSync(file).mtimeMs
      } catch {
        continue
      }
      const started = table.get(pid)?.started ?? 0
      if (pid !== null && pidAlive(pid) && started <= written + CLOCK_TOLERANCE_MS) {
        add(folder, pid)
        registered.add(pid)
      } else rmSync(file, { force: true })
    }
  }
  const working = workingFolders()
  for (const [pid, path] of working ?? []) {
    if (path.startsWith(root + sep)) add(path.slice(root.length + 1).split(sep)[0], pid)
  }
  const oldBridge = [...table].some(([pid, { command }]) => {
    const launcher = /(\/\S*\/irsim) bridge mcp\b/.exec(command)?.[1]
    return launcher && !registered.has(pid) && real(launcher).startsWith(root + sep)
  })
  return { folders, unplaced: working === null || oldBridge }
}

const currentOf = (prefix) => basename(real(join(prefix, 'current')))

/** Removes a folder in two steps, so an interrupted removal never leaves half an install under its name. */
export const removeInstall = (prefix, folder) => {
  const doomed = join(prefix, `${folder}.partial`)
  rmSync(doomed, { recursive: true, force: true })
  renameSync(join(prefix, folder), doomed)
  rmSync(doomed, { recursive: true, force: true })
}

/**
 * Removes the builds that no process runs from. The current build, the one before it and every
 * plain release stay, unless `--force` installed the same release again. The caller holds
 * `.update.lock`.
 */
export const pruneInstalls = (prefix, previous) => {
  const { folders, unplaced } = processesOf(prefix)
  const current = currentOf(prefix)
  const entries = list(prefix).filter(
    (entry) => VERSION_FOLDER.test(entry) && lstatSync(join(prefix, entry)).isDirectory(),
  )
  const removed = []
  for (const entry of entries) {
    if (entry.endsWith('.partial')) {
      rmSync(join(prefix, entry), { recursive: true, force: true })
      continue
    }
    const legacy = LEGACY_LOCAL.test(entry)
    const replaced = entries.some((other) => other.startsWith(`${entry}+release.`))
    if (!legacy && !EXTRA_BUILD.test(entry) && !replaced) continue
    if (entry === current || entry === previous || folders.has(entry)) continue
    if (legacy && unplaced) continue
    removeInstall(prefix, entry)
    removed.push(entry)
  }
  return removed
}

const detailsOf = (prefix, folder, pid) => {
  try {
    const details = JSON.parse(read(join(prefix, folder, '.pids', String(pid))))
    if (details && typeof details === 'object') return details
  } catch {}
  const env = Object.fromEntries(
    read(`/proc/${pid}/environ`)
      .split('\0')
      .map((line) => line.split(/=(.*)/s, 2)),
  )
  if (!env.IRSIM_ROOT || !env.PORT) return { kind: 'unknown' }
  return { kind: 'server', root: env.IRSIM_ROOT, port: Number(env.PORT), design: env.IRSIM_DESIGN_DIR }
}

export const olderServers = (prefix) => {
  const current = currentOf(prefix)
  const servers = new Map()
  for (const [folder, pids] of processesOf(prefix).folders) {
    if (folder === current) continue
    for (const pid of [...pids].sort((a, b) => a - b)) {
      const { kind, root, port, design } = detailsOf(prefix, folder, pid)
      const known = kind === 'server'
      const unreadable = kind === 'unknown' && existsSync(join(prefix, folder, '.pids', String(pid)))
      const key = known ? port : `pid ${pid}`
      if ((known || unreadable) && !servers.has(key)) servers.set(key, { pid, folder, root, port, design })
    }
  }
  return [...servers.values()]
}

const quote = (text) => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`)

const restartCommand = ({ root, port, design }) => {
  const custom = design && design !== join(root, 'design') && !existsSync(join(root, '.irsim.json'))
  return `cd ${quote(root)} && irsim serve --port ${port}${custom ? ` --design-dir ${quote(design)}` : ''}`
}

export const olderServersText = (servers) => {
  if (servers.length === 0) return ''
  const lines = [
    '',
    `running servers on an older build: ${servers.length}`,
    'They keep working on that build until they restart. To move one to the new build, run its command:',
  ]
  for (const server of servers) {
    lines.push(
      server.root
        ? `  ${restartCommand(server)}  # pid ${server.pid}, ${server.folder}`
        : `  pid ${server.pid}, ${server.folder}: run irsim serve in its project`,
    )
  }
  lines.push('If a server does not come back on the new build, stop its pid and run the command again.')
  return lines.join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(real(process.argv[1])).href) {
  const [command, prefix, previous = ''] = process.argv.slice(2)
  if (command === 'prune') {
    for (const folder of pruneInstalls(prefix, previous)) console.log(`install: removed the unused build ${folder}`)
  } else if (command === 'servers') {
    const text = olderServersText(olderServers(prefix))
    if (text) console.log(text)
  }
}
