import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { availableParallelism, freemem, homedir, tmpdir } from 'node:os'
import { extname, join, normalize, sep } from 'node:path'
import { browserOf } from './doctor.mjs'

/** Bump when a picture of the same board would look different, so no cached one is used again. */
const FORMAT = 'p2'
/** The thumbnail is for a page that is zoomed out, and the picture for a closer look. */
const SIZES = {
  thumb: { suffix: '-s', width: 240, height: 800, quality: 40 },
  picture: { suffix: '', width: 720, height: 2400, quality: 75 },
}
const READY_TIMEOUT_MS = 15_000
const START_TIMEOUT_MS = 30_000
const CALL_TIMEOUT_MS = 30_000
/** How long the browser gets to close by itself, and then to be gone after it is killed. */
const CLOSE_TIMEOUT_MS = 3_000
const KEEP_MS = 30 * 24 * 60 * 60 * 1000
const MB = 1024 * 1024
const RESERVED = 1024 * MB
const PER_BOARD = 600 * MB
const MOST_JOBS = 16
/** A new tab after this many boards, so its memory does not grow with the design folder. */
const BOARDS_PER_TAB = 50

export const pictureCacheDir = (env = process.env) =>
  join(env.IRSIM_CACHE_DIR || join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'irsim'), 'pictures')

/** How many boards to render at once: two for each CPU, because a board also waits, and no more than the free memory holds. */
export const jobsFor = ({ cpus, memory }) =>
  Math.max(1, Math.min(MOST_JOBS, cpus * 2, Math.floor((memory - RESERVED) / PER_BOARD)))

/** The limits of a container count too, where Node can read them. */
const resources = () => ({ cpus: availableParallelism(), memory: process.availableMemory?.() ?? freemem() })

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

/** Serves the exported folder to the browser on this machine, because modules do not load from file://. */
const serve = async (root) => {
  const server = createServer((request, response) => {
    let content
    try {
      const file = normalize(join(root, decodeURIComponent(new URL(request.url, 'http://localhost').pathname)))
      if (file.startsWith(root + sep)) content = readFileSync(file)
      if (content) {
        response.setHeader('content-type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream')
        // The site does not change while its pictures are made, and every board loads the same runtime.
        response.setHeader('cache-control', 'max-age=3600')
      }
    } catch {
      content = undefined
    }
    if (content === undefined) response.statusCode = 404
    response.end(content)
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}

const filesBelow = (root, prefix = '') =>
  readdirSync(join(root, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    return entry.isDirectory() ? filesBelow(root, path) : [path]
  })

/**
 * The name of the picture of a frame: a hash of everything the frame loads from the site. The frame
 * names each imported board by its content. The shared files and the runtime reach every frame. The
 * main version of the browser is part of it, because browsers draw text differently.
 */
const keysOf = (out, runtimeDir, frames, browserVersion) => {
  const common = createHash('sha256').update(JSON.stringify([FORMAT, SIZES, browserVersion]))
  const add = (root) => {
    if (!existsSync(root)) return
    for (const path of filesBelow(root).sort()) common.update(`\0${path}\0`).update(readFileSync(join(root, path)))
  }
  add(join(out, 'b', 'shared'))
  // Not the runtime of the site: with `base` it has more files, which no frame of the new version loads.
  add(runtimeDir)
  const css = join(out, 'b', 'shared.css')
  if (existsSync(css)) common.update('\0css\0').update(readFileSync(css))
  const base = common.digest('hex')
  return new Map(
    frames.map((frame) => {
      const hash = createHash('sha256').update(`${base} ${frame.width}x${frame.height}\0`)
      return [frame.name, hash.update(readFileSync(join(out, 'b', `${frame.name}.html`))).digest('hex').slice(0, 24)]
    }),
  )
}

const waitAtMost = (work, ms) => {
  let timer
  return Promise.race([work, new Promise((resolve) => { timer = setTimeout(resolve, ms) })]).finally(() => clearTimeout(timer))
}

const kill = (pid) => {
  try {
    process.kill(pid, 'SIGKILL')
  } catch {
    // It is gone already.
  }
}

/**
 * Kills every process of the browser. The one we start can be a script that starts the browser as its
 * child, as the one of Brave does, so killing only that one leaves the browser running. A process can
 * also leave the group or lose its parent, so the list has the group, the descendants, and each
 * command line with our profile folder.
 */
const killTree = (root, profile) => {
  const { stdout } = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', timeout: 5000, maxBuffer: 64 * MB })
  const rows = [...(stdout ?? '').matchAll(/^\s*(\d+)\s+(\d+)\s(.*)$/gm)].map(([, pid, parent, command]) => ({ pid: Number(pid), parent: Number(parent), command }))
  const found = new Set([root])
  for (const pid of found) for (const row of rows) if (row.parent === pid) found.add(row.pid)
  for (const { pid, command } of rows) if (command.includes(profile)) found.add(pid)
  found.delete(process.pid)
  kill(-root)
  for (const pid of found) if (pid !== root) kill(pid)
}

/** A browser over the DevTools protocol. It needs nothing but Node, so CI has no package to install. */
const openBrowser = async (path) => {
  const profile = mkdtempSync(join(tmpdir(), 'irsim-pictures-'))
  // The same choice as the canvas makes for its thumbnails: the sandbox does not start in many containers.
  const child = spawn(path, [
    '--headless',
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-dev-shm-usage',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    // Pages that nobody goes back to would stay in memory.
    '--disable-features=BackForwardCache',
    '--force-color-profile=srgb',
    '--hide-scrollbars',
    '--mute-audio',
    'about:blank',
    // A group of its own, which `killTree` can kill as a whole.
  ], { stdio: ['ignore', 'ignore', 'pipe'], detached: true })
  const gone = new Promise((resolve) => {
    child.once('exit', resolve)
    child.once('error', resolve)
  })
  let socket
  const removeProfile = () => {
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {
      // A file that is still in use stays in the temporary folder of the system. The site is complete.
    }
  }
  // In a group of its own, the browser does not get the Ctrl+C of the terminal.
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']
  const onSignal = (signal) => {
    if (child.pid) killTree(child.pid, profile)
    removeProfile()
    for (const name of signals) process.off(name, onSignal)
    process.kill(process.pid, signal)
  }
  for (const name of signals) process.on(name, onSignal)
  /** Always ends, whatever the browser does, and leaves nothing that keeps Node running. */
  const close = async () => {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ id: 0, method: 'Browser.close' }))
      await waitAtMost(gone, CLOSE_TIMEOUT_MS)
    }
    if (child.pid) killTree(child.pid, profile)
    await waitAtMost(gone, CLOSE_TIMEOUT_MS)
    // A process that lived on would hold the pipe open, and with it this one.
    child.stderr.destroy()
    child.unref()
    socket?.close()
    for (const name of signals) process.off(name, onSignal)
    removeProfile()
  }
  try {
    const address = await new Promise((resolve, reject) => {
      let log = ''
      const fail = () => reject(new Error(`the browser ${path} did not start: ${log.trim().split('\n').at(-1) || 'no message'}`))
      const timer = setTimeout(fail, START_TIMEOUT_MS)
      child.stderr.on('data', (chunk) => {
        // Read to the end, or the browser stops when the pipe is full.
        if (log.length < 20_000) log += chunk
        const found = /DevTools listening on (ws:\S+)/.exec(log)
        if (!found) return
        clearTimeout(timer)
        resolve(found[1])
      })
      void gone.then(() => {
        clearTimeout(timer)
        fail()
      })
    })
    socket = new WebSocket(address)
    await new Promise((resolve, reject) => {
      const refuse = () => reject(new Error(`no connection to the browser ${path}`))
      const timer = setTimeout(refuse, START_TIMEOUT_MS)
      socket.onopen = () => {
        clearTimeout(timer)
        resolve()
      }
      socket.onerror = () => {
        clearTimeout(timer)
        refuse()
      }
    })
    const calls = new Map()
    const listeners = new Map()
    let last = 0
    let closed = false
    socket.onclose = () => {
      closed = true
      for (const { reject, timer } of calls.values()) {
        clearTimeout(timer)
        reject(new Error('the browser stopped'))
      }
      calls.clear()
    }
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data)
      if (message.id === undefined) {
        listeners.get(message.sessionId)?.(message)
        return
      }
      const call = calls.get(message.id)
      calls.delete(message.id)
      clearTimeout(call?.timer)
      if (message.error) call?.reject(new Error(message.error.message))
      else call?.resolve(message.result)
    }
    const send = (method, params = {}, sessionId) =>
      new Promise((resolve, reject) => {
        if (closed) {
          reject(new Error('the browser stopped'))
          return
        }
        last += 1
        const id = last
        const timer = setTimeout(() => {
          calls.delete(id)
          reject(new Error(`the browser did not answer ${method}`))
        }, CALL_TIMEOUT_MS)
        calls.set(id, { resolve, reject, timer })
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
      })
    return { send, listeners, close }
  } catch (error) {
    await close()
    throw error
  }
}

/**
 * Runs in the frame before its own scripts. It waits for the board, its fonts and images, puts
 * animations at their end, clears what the board before it stored, and then calls `irsimDone` with an empty text or the error.
 */
const WAIT = `if (parent === window) try { localStorage.clear(); sessionStorage.clear() } catch {}
addEventListener('message', async ({ source, data }) => {
  if (source !== window || (data?.type !== 'ready' && data?.type !== 'error') || window.irsimSettled) return
  window.irsimSettled = true
  if (data.type === 'error') return irsimDone(String(data.details?.message || 'board error'))
  const pause = (ms) => new Promise((done) => setTimeout(done, ms))
  const loaded = [document.fonts.ready, ...[...document.images].map((image) => image.decode().catch(() => {}))]
  await Promise.race([Promise.all(loaded), pause(2000)])
  await pause(300)
  for (const animation of document.getAnimations()) {
    // One that never ends, such as a spinner, throws. It stays at its start, so each run gives the same picture.
    try { animation.finish() } catch { animation.pause(); animation.currentTime = 0 }
  }
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  irsimDone('')
})`

/**
 * A tab in a browser context of its own, so boards that render together share no storage. One tab
 * takes many boards, because a new one starts a process, which costs more than most boards.
 */
const openTab = async ({ send, listeners }, origin) => {
  const { browserContextId } = await send('Target.createBrowserContext')
  const close = () => send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
  let onDone = () => {}
  let session
  try {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
    session = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId
    listeners.set(session, ({ method, params }) => {
      if (method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', { accept: true }, session).catch(() => {})
      else if (method === 'Inspector.targetCrashed') onDone('the page crashed')
      else if (method === 'Runtime.bindingCalled' && params.name === 'irsimDone') onDone(params.payload)
    })
    await send('Page.enable', {}, session)
    await send('Runtime.enable', {}, session)
    await send('Inspector.enable', {}, session)
    await send('Runtime.addBinding', { name: 'irsimDone' }, session)
    await send('Page.addScriptToEvaluateOnNewDocument', { source: WAIT }, session)
  } catch (error) {
    await close()
    throw error
  }
  const inTime = (work, message) => {
    let timer
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), READY_TIMEOUT_MS)
    })
    return Promise.race([work, late]).finally(() => clearTimeout(timer))
  }
  const render = async (path, width, height) => {
    await send('Storage.clearDataForOrigin', { origin, storageTypes: 'cookies,indexeddb,service_workers,cache_storage' }, session)
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, session)
    const done = new Promise((resolve) => { onDone = resolve })
    const { errorText } = await send('Page.navigate', { url: `${origin}/${path}` }, session)
    const problem = errorText || (await done)
    if (problem) throw new Error(problem)
  }
  return {
    close: async () => {
      listeners.delete(session)
      await close()
    },
    picture: async (path, { width, height }) => {
      await inTime(render(path, width, height), `not ready after ${READY_TIMEOUT_MS / 1000} s`)
      const files = {}
      for (const [size, { suffix, quality, ...most }] of Object.entries(SIZES)) {
        const clip = { x: 0, y: 0, width, height, scale: Math.min(1, most.width / width, most.height / height) }
        const shot = send('Page.captureScreenshot', { format: 'webp', quality, clip }, session)
        files[size] = { suffix, content: Buffer.from((await inTime(shot, 'the browser did not return a picture')).data, 'base64') }
      }
      return files
    },
  }
}

/** Write then rename, so another run that uses the same cache never reads half a picture. */
const writeWhole = (path, content) => {
  const temporary = `${path}.${process.pid}`
  writeFileSync(temporary, content)
  renameSync(temporary, path)
}

const dropUnused = (dir, now) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (/^[0-9a-f]{24}(-s)?\.webp(\.\d+)?$/.test(name) && now - statSync(path).mtimeMs > KEEP_MS) rmSync(path, { force: true })
  }
}

/**
 * Puts a picture and a thumbnail of every frame of an exported site in `pictures/`. A frame whose content did not
 * change since an earlier run takes its picture from `cacheDir`. A board that does not render gets no
 * picture and is in `failed`; the viewer shows its live frame.
 */
export const makePictures = async ({ outDir, runtimeDir, frames, cacheDir = pictureCacheDir(), jobs, env = process.env }) => {
  const path = browserOf(env)
  if (!path) {
    throw new Error(
      env.IRSIM_BROWSER
        ? `IRSIM_BROWSER is not an executable file: ${env.IRSIM_BROWSER}`
        : 'pictures need Chrome, Chromium, Brave or Edge: install one, or set IRSIM_BROWSER to its executable',
    )
  }
  const { stdout } = spawnSync(path, ['--version'], { encoding: 'utf8', timeout: START_TIMEOUT_MS })
  const version = /(\d+)\.\d+\.\d+/.exec(stdout ?? '')?.[1]
  if (!version) throw new Error(`the browser ${path} did not print its version`)

  const now = Date.now()
  const keys = keysOf(outDir, runtimeDir, frames, version)
  const pictures = new Map()
  const failed = []
  mkdirSync(cacheDir, { recursive: true })
  mkdirSync(join(outDir, 'pictures'), { recursive: true })
  const use = (name) => {
    const paths = {}
    for (const [size, { suffix }] of Object.entries(SIZES)) {
      const file = `${keys.get(name)}${suffix}.webp`
      copyFileSync(join(cacheDir, file), join(outDir, 'pictures', file))
      // The time says when it was last used, for `dropUnused`.
      utimesSync(join(cacheDir, file), now / 1000, now / 1000)
      paths[size] = `pictures/${file}`
    }
    pictures.set(name, paths)
  }
  const cached = frames.filter(({ name }) =>
    Object.values(SIZES).every(({ suffix }) => existsSync(join(cacheDir, `${keys.get(name)}${suffix}.webp`))),
  )
  for (const { name } of cached) use(name)

  const waiting = frames.filter(({ name }) => !pictures.has(name))
  const rendered = waiting.length
  const atOnce = Math.min(jobs ?? jobsFor(resources()), rendered)
  if (rendered > 0) {
    const server = await serve(outDir)
    let browser
    try {
      browser = await openBrowser(path)
      const worker = async () => {
        let tab
        let taken = 0
        const leaveTab = async () => {
          await tab?.close()
          tab = undefined
          taken = 0
        }
        for (let frame = waiting.shift(); frame; frame = waiting.shift()) {
          try {
            tab ??= await openTab(browser, server.url)
            const files = await tab.picture(`b/${frame.name}.html`, frame)
            for (const { suffix, content } of Object.values(files)) writeWhole(join(cacheDir, `${keys.get(frame.name)}${suffix}.webp`), content)
            use(frame.name)
          } catch (error) {
            failed.push({ name: frame.name, message: error.message.split('\n')[0] })
            // What is left of a board that failed must not reach the next one.
            await leaveTab()
          }
          taken += 1
          if (taken >= BOARDS_PER_TAB) await leaveTab()
        }
      }
      await Promise.all(Array.from({ length: atOnce }, worker))
    } finally {
      await browser?.close()
      server.close()
    }
  }
  dropUnused(cacheDir, now)
  return { pictures, rendered: rendered - failed.length, reused: cached.length, failed, jobs: atOnce, ms: Date.now() - now }
}
