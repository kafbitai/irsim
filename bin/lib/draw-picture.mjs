// The code that decides how a picture looks. A hash of this file is part of the name of each picture,
// so any edit here renders every board again. Code that cannot change a picture goes in `pictures.mjs`,
// and a new import here needs its file in the hash too.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'

/** The thumbnail is for a page that is zoomed out, and the picture for a closer look. */
const SIZES = {
  thumb: { suffix: '-s', width: 240, height: 800, quality: 40 },
  picture: { suffix: '', width: 720, height: 2400, quality: 75 },
}
/** For a card of the changes view, about 550 px wide, on a screen with two pixels for each. */
const LARGE = { suffix: '-l', width: 1440, height: 4800, quality: 75 }
export const sizesOf = ({ sharp }) => (sharp ? { ...SIZES, large: LARGE } : SIZES)
const READY_TIMEOUT_MS = 15_000

export const BROWSER_FLAGS = [
  '--headless',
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
]

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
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

/** Serves the exported folder and the `documents` by path to the browser on this machine, because modules do not load from file://. */
export const serve = async (root, documents) => {
  const server = createServer((request, response) => {
    let content
    try {
      const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
      const file = normalize(join(root, path))
      if (file.startsWith(root + sep)) content = documents.get(path) ?? readFileSync(file)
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
  let timedOut = false
  const loaded = [document.fonts.ready, ...[...document.images].map((image) => image.decode().catch(() => {}))]
  await Promise.race([Promise.all(loaded), pause(2000).then(() => { timedOut = true })])
  for (const animation of document.getAnimations()) {
    // One that never ends, such as a spinner, throws. It stays at its start, so each run gives the same picture.
    try { animation.finish() } catch { animation.pause(); animation.currentTime = 0 }
  }
  if (!timedOut) {
    const pending = [...document.images].some((image) => !image.complete) || [...document.fonts].some((font) => font.status === 'loading')
    if (pending) await pause(300)
  }
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  irsimDone('')
})`

/**
 * A tab in a browser context of its own, so boards that render together share no storage. One tab
 * takes many boards, because a new one starts a process, which costs more than most boards.
 */
export const openTab = async ({ send, listeners }, origin) => {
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
    picture: async (path, { width, height, sharp }) => {
      await inTime(render(path, width, height), `not ready after ${READY_TIMEOUT_MS / 1000} s`)
      const files = {}
      for (const [size, { quality, ...most }] of Object.entries(sizesOf({ sharp }))) {
        const clip = { x: 0, y: 0, width, height, scale: Math.min(1, most.width / width, most.height / height) }
        const shot = send('Page.captureScreenshot', { format: 'webp', quality, clip }, session)
        files[size] = Buffer.from((await inTime(shot, 'the browser did not return a picture')).data, 'base64')
      }
      return files
    },
  }
}
