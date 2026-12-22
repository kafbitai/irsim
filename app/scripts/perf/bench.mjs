// Canvas benchmark against a production build of this app.
// Usage: (cd app && bun run build) && node app/scripts/perf/bench.mjs --work <dir> [--sizes 20,100,300] [--runs 3] [--out file.json] [--names] [--profiles <dir>] [--only panFit,zoom] [--app <built app dir>]
// Run it with Node 26: on Node 24 the server stops seeing edits of canvas.json after its first save, so diskCanvas times out.
// --profiles writes a CPU profile of each scenario at the near view.
// --names counts rendered components per scenario; build with `next build --profile --no-mangling` for names and React durations.
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { writeFixture } from './fixture.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at === -1 ? fallback : args[at + 1]
}
/** `--app` points at another built copy of the app, for a before and after comparison. */
const APP = resolve(option('app', join(dirname(fileURLToPath(import.meta.url)), '../..')))
const work = resolve(option('work', '/tmp/irsim-perf'))
const sizes = option('sizes', '20,100,300').split(',').map(Number)
const runs = Number(option('runs', '3'))
const out = option('out', join(work, 'results.json'))
const only = option('only', '')
const names = args.includes('--names')
const profiles = option('profiles', '')
const executablePath = process.env.IRSIM_BROWSER || option('browser', '')
if (!executablePath) throw new Error('set IRSIM_BROWSER or --browser to a Chromium-family browser')

const design = join(work, 'project', 'design')
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })

mkdirSync(work, { recursive: true })
if (profiles) mkdirSync(profiles, { recursive: true })
writeFixture(design, sizes)
const port = await freePort()
const base = `http://localhost:${port}`
const server = spawn(join(APP, 'node_modules/.bin/next'), ['start', '--port', String(port)], {
  cwd: APP,
  env: {
    ...process.env,
    IRSIM_ROOT: join(work, 'project'),
    IRSIM_DESIGN_DIR: design,
    IRSIM_DATA_DIR: join(work, 'project', '.irsim'),
    IRSIM_THUMBS_DIR: join(work, 'thumbs'),
    IRSIM_BROWSER: executablePath,
  },
  stdio: 'ignore',
})
process.on('exit', () => server.kill())
for (let i = 0; ; i += 1) {
  if (await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false)) break
  if (i > 100) throw new Error('the server did not start')
  await sleep(200)
}

function instrument({ names }) {
  const perf = { commits: 0, react: 0, rendered: {}, longTasks: [], deltas: [] }
  window.__perf = perf
  let last = performance.now()
  perf.record = () => {
    cancelAnimationFrame(perf.ticker)
    const tick = (now) => {
      perf.deltas.push(now - last)
      last = now
      perf.ticker = requestAnimationFrame(tick)
    }
    perf.ticker = requestAnimationFrame(tick)
  }
  perf.record()
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) perf.longTasks.push(entry.duration)
  }).observe({ type: 'longtask', buffered: true })
  const count = (root) => {
    const stack = [root.current]
    while (stack.length > 0) {
      const fiber = stack.pop()
      const { alternate, tag, type } = fiber
      if ([0, 1, 11, 14, 15].includes(tag) && (!alternate || fiber.flags & 1)) {
        const name = type?.displayName || type?.name || type?.render?.name || type?.type?.name || '?'
        perf.rendered[name] = (perf.rendered[name] ?? 0) + 1
      }
      if (fiber.sibling) stack.push(fiber.sibling)
      if (fiber.child && !(alternate && fiber.child === alternate.child)) stack.push(fiber.child)
    }
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    isDisabled: false,
    renderers: new Map(),
    inject: () => 1,
    onScheduleFiberRoot() {},
    onCommitFiberRoot(_id, root) {
      perf.commits += 1
      perf.react += root.current.actualDuration ?? 0
      if (names) count(root)
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  }
}

const browser = await chromium.launch({ executablePath, headless: true })

const failures = []
async function open(size, view) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(instrument, { names })
  if (view) {
    await context.addInitScript(
      ([id, stored]) => sessionStorage.setItem(`canvas:view:${id}`, stored),
      [`perf-${size}`, JSON.stringify(view)],
    )
  }
  const page = await context.newPage()
  const requests = { count: 0, bytes: 0, byPath: {} }
  page.on('requestfinished', async (request) => {
    const { pathname } = new URL(request.url())
    if (!pathname.startsWith('/api/') || pathname === '/api/events') return
    const sizesOf = await request.sizes().catch(() => null)
    const key = pathname.replace(/\/(P\d+B\d+|PerfPart)/, '/:board')
    requests.count += 1
    requests.bytes += sizesOf?.responseBodySize ?? 0
    requests.byPath[key] = (requests.byPath[key] ?? 0) + 1
  })
  page.on('response', (response) => {
    if (response.status() >= 500) failures.push(`${response.status()} ${response.url()}`)
  })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  if (profiles) await cdp.send('Profiler.enable')
  return { context, page, cdp, requests }
}

async function saveProfile(cdp, name) {
  const { profile } = await cdp.send('Profiler.stop')
  writeFileSync(join(profiles, `${name}.cpuprofile`), JSON.stringify(profile))
}

const metrics = async (cdp) =>
  Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))

const frames = (page, n = 2) =>
  page.evaluate(
    (n) =>
      new Promise((done) => {
        const step = () => (n-- > 0 ? requestAnimationFrame(step) : done())
        step()
      }),
    n,
  )

async function measure({ page, cdp, requests }, run) {
  await page.evaluate(() => {
    const perf = window.__perf
    Object.assign(perf, { commits: 0, react: 0, rendered: {}, longTasks: [], deltas: [] })
    perf.record()
  })
  Object.assign(requests, { count: 0, bytes: 0, byPath: {} })
  const before = await metrics(cdp)
  const started = Date.now()
  await run()
  await frames(page)
  const wall = Date.now() - started
  const after = await metrics(cdp)
  const perf = await page.evaluate(() => {
    cancelAnimationFrame(window.__perf.ticker)
    return window.__perf
  })
  const deltas = perf.deltas.slice(1).sort((a, b) => a - b)
  const at = (q) => deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * q))] ?? 0
  const ms = (name) => Math.round((after[name] - before[name]) * 1000)
  return {
    wall,
    frameP50: +at(0.5).toFixed(1),
    frameP95: +at(0.95).toFixed(1),
    frameMax: +(deltas.at(-1) ?? 0).toFixed(1),
    longTasks: perf.longTasks.length,
    longTaskMs: Math.round(perf.longTasks.reduce((sum, d) => sum + d, 0)),
    busyMs: ms('TaskDuration'),
    scriptMs: ms('ScriptDuration'),
    styleMs: ms('RecalcStyleDuration'),
    layoutMs: ms('LayoutDuration'),
    commits: perf.commits,
    reactMs: Math.round(perf.react),
    requests: requests.count,
    requestKB: Math.round(requests.bytes / 1024),
    ...(names
      ? { rendered: Object.fromEntries(Object.entries(perf.rendered).sort((a, b) => b[1] - a[1]).slice(0, 14)), byPath: requests.byPath }
      : {}),
  }
}

async function settled(page, size) {
  await page.waitForFunction((n) => document.querySelectorAll('[data-board]').length === n, size, {
    timeout: 120_000,
  })
  // The count of rendering thumbnails appears only after the first answers of the server.
  await sleep(1500)
  await page.waitForFunction(
    () => !/Rendering \d+ thumbnail/.test(document.body.innerText),
    null,
    { timeout: 600_000, polling: 500 },
  )
  await sleep(1200)
}

const browserCdp = await browser.newBrowserCDPSession()
/** Proportional memory of the renderer processes, which holds the decoded images and live frames that the JS heap does not. */
const rendererMB = async () => {
  const { processInfo } = await browserCdp.send('SystemInfo.getProcessInfo')
  let kb = 0
  for (const { type, id } of processInfo) {
    if (type !== 'renderer') continue
    try {
      kb += Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${id}/smaps_rollup`, 'utf8'))?.[1] ?? 0)
    } catch {}
  }
  return Math.round(kb / 1024)
}

const heap = async (cdp) => {
  await cdp.send('HeapProfiler.collectGarbage')
  const m = await metrics(cdp)
  return {
    rendererMB: await rendererMB(),
    heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1),
    nodes: m.Nodes,
    listeners: m.JSEventListeners,
  }
}

const centre = async (locator) => {
  const box = await locator.boundingBox()
  if (!box) throw new Error(`not on screen: ${locator}`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function drag(page, from, dx, dy, steps = 60) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= steps; i += 1) {
    await page.mouse.move(from.x + (dx * i) / steps, from.y + (dy * i) / steps)
    await frames(page, 1)
  }
  await page.mouse.up()
  await sleep(500)
}

async function wheel(page, dx, dy, steps = 60, zoom = false) {
  await page.mouse.move(700, 450)
  if (zoom) await page.keyboard.down('Control')
  for (let i = 0; i < steps; i += 1) {
    const sign = i < steps / 2 ? 1 : -1
    await page.mouse.wheel(dx * sign, dy * sign)
    await frames(page, 1)
  }
  if (zoom) await page.keyboard.up('Control')
  await sleep(500)
}

const title = (page, size, index) =>
  page.locator(`[data-board="P${size}B${String(index).padStart(3, '0')}"] [data-frame-title]`)
const viewportBox = (page) => page.locator('[role="application"]').boundingBox()

const rewriteBoard = (size, index, token) => {
  const file = join(design, `P${size}B${String(index).padStart(3, '0')}.html`)
  writeFileSync(file, readFileSync(file, 'utf8').replace(/row 1( v\d+)?</, `row 1 v${token}<`))
}
const moveBoardOnDisk = (size, dx) => {
  const file = join(design, 'canvas.json')
  const canvas = JSON.parse(readFileSync(file, 'utf8'))
  canvas.pages.find((p) => p.id === `perf-${size}`).boards.at(-1).y += dx
  writeFileSync(file, `${JSON.stringify(canvas, null, 2)}\n`)
}

/** At this view the first sub-section fills the screen with readable titles. */
const NEAR = { x: 20, y: 80, k: 0.24 }
/** Above the scale at which visible boards run as live frames. */
const LIVE = { x: 20, y: 80, k: 0.4 }

async function scenarios(size, token) {
  const results = {}
  const wanted = (name) => !only || only.split(',').includes(name)
  writeFixture(design, sizes)
  await sleep(500)

  // load, pan, zoom at the fitted view
  const fitted = await open(size)
  if (profiles) await fitted.cdp.send('Profiler.start')
  results.load = await measure(fitted, async () => {
    await fitted.page.goto(`${base}/p/perf-${size}`)
    await fitted.page.waitForFunction((n) => document.querySelectorAll('[data-board]').length === n, size, { timeout: 120_000 })
    await sleep(1500)
  })
  if (profiles) await saveProfile(fitted.cdp, `${size}-load`)
  await settled(fitted.page, size)
  Object.assign(results.load, await heap(fitted.cdp))
  if (wanted('panFit')) results.panFit = await measure(fitted, () => wheel(fitted.page, 12, 8))
  if (wanted('zoom')) results.zoom = await measure(fitted, () => wheel(fitted.page, 0, -12, 60, true))
  await fitted.context.close()

  const near = await open(size, NEAR)
  const { page } = near
  await page.goto(`${base}/p/perf-${size}`)
  await settled(page, size)
  const view = await viewportBox(page)
  /** `effect` is read after the run: a scenario that changed nothing measures nothing. */
  const step = async (name, run, effect) => {
    if (!wanted(name)) return
    if (profiles) await near.cdp.send('Profiler.start')
    results[name] = await measure(near, run)
    if (profiles) await saveProfile(near.cdp, `${size}-${name}`)
    if (effect && !(await effect())) throw new Error(`${name} had no effect at size ${size}`)
    await page.keyboard.press('Escape')
    await sleep(700)
  }
  await step('idle', () => sleep(3000))
  await step('panNear', () => wheel(page, 14, 10))
  await step('hover', async () => {
    for (let i = 0; i < 60; i += 1) {
      await page.mouse.move(view.x + 40 + i * 12, view.y + 60 + (i % 20) * 18)
      await frames(page, 1)
    }
  })
  await step('select', async () => {
    for (let i = 1; i <= 8; i += 1) {
      await title(page, size, (i % 4) + 1).click()
      await frames(page, 2)
    }
  })
  const styleOf = (locator) => locator.evaluate((el) => `${el.style.left} ${el.style.top} ${el.style.width}`)
  const changes = async (name, locator, run) => {
    const before = await styleOf(locator)
    await step(name, run, async () => (await styleOf(locator)) !== before)
  }
  const boardAt = (index) => page.locator(`[data-board="P${size}B${String(index).padStart(3, '0')}"]`)
  await changes('dragFrame', boardAt(1), async () => drag(page, await centre(title(page, size, 1)), 90, 60))
  await changes('dragSection', boardAt(3), async () =>
    drag(page, await centre(page.locator('[data-section-label][data-section-id="s0-0"]')), 90, 60),
  )
  await changes('resizeSection', page.locator('[data-section="s0-0"]'), async () => {
    const label = page.locator('[data-section-label][data-section-id="s0-0"]')
    await label.click()
    await frames(page, 3)
    await drag(page, await centre(page.locator('[data-section="s0-0"] [data-section-handle="w"]')), -80, 0)
  })
  await step(
    'marquee',
    () => drag(page, { x: view.x + 6, y: view.y + 50 }, view.width - 60, view.height * 0.6),
    async () => (await page.locator('[data-selected]').count()) > 1,
  )
  await changes('dragMulti', boardAt(3), async () => {
    await page.keyboard.press('Control+a')
    await frames(page, 3)
    await drag(page, await centre(title(page, size, 2)), 70, 50)
  })
  await step('diskBoard', async () => {
    rewriteBoard(size, 2, token)
    await sleep(3000)
  })
  let shownMs = 0
  await step('diskCanvas', async () => {
    const before = await styleOf(boardAt(size))
    const started = Date.now()
    moveBoardOnDisk(size, 20)
    await page.waitForFunction(
      ([name, before]) => {
        const { style } = document.querySelector(`[data-board="${name}"]`)
        return `${style.left} ${style.top} ${style.width}` !== before
      },
      [`P${size}B${String(size).padStart(3, '0')}`, before],
      { timeout: 20_000 },
    )
    shownMs = Date.now() - started
    await sleep(Math.max(0, 3000 - shownMs))
  })
  if (results.diskCanvas) results.diskCanvas.shownMs = shownMs
  results.end = await heap(near.cdp)
  await near.context.close()

  if (wanted('panLive') || wanted('dragLive')) {
    const live = await open(size, LIVE)
    await live.page.goto(`${base}/p/perf-${size}`)
    await settled(live.page, size)
    await live.page.waitForFunction(() => document.querySelectorAll('[data-world] iframe').length > 1)
    await sleep(2500)
    if (wanted('panLive')) results.panLive = await measure(live, () => wheel(live.page, 14, 10))
    if (wanted('dragLive')) {
      results.dragLive = await measure(live, async () => drag(live.page, await centre(title(live.page, size, 1)), 90, 60))
    }
    results.endLive = await heap(live.cdp)
    await live.context.close()
  }
  return results
}

const median = (list) => {
  const sorted = [...list].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}
const merge = (samples) =>
  Object.fromEntries(
    Object.entries(samples[0]).map(([key, value]) => [
      key,
      typeof value === 'number'
        ? median(samples.map((s) => s[key]))
        : key === 'rendered' || key === 'byPath'
          ? value
          : merge(samples.map((s) => s[key])),
    ]),
  )

const report = {}
try {
  for (const size of sizes) {
    // The first pass renders the thumbnails, so it is not measured.
    const warm = await open(size)
    await warm.page.goto(`${base}/p/perf-${size}`)
    await settled(warm.page, size)
    await warm.context.close()
    const samples = []
    for (let run = 0; run < runs; run += 1) {
      samples.push(await scenarios(size, run + 1))
      if (failures.length > 0) throw new Error(`failed requests: ${failures.join(', ')}`)
      console.error(`size ${size} run ${run + 1}/${runs} done`)
    }
    report[size] = merge(samples)
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`)
  }
} finally {
  await browser.close()
  server.kill()
}
console.log(out)
process.exit(0)
