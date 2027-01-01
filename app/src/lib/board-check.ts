import { mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, BrowserContext, ConsoleMessage, Page, Request, Response } from 'playwright-core'
import { BOARD_NAME } from './board-name'
import { findBrowser } from './browser-path'
import { dataDir } from './data-dir'
import { openIsolatedWorld, type IsolatedWorld } from './isolated-world'
import {
  groupPageFindings,
  matchedExceptions,
  openCheckWorld,
  resolvePageFindings,
  runPageChecks,
  splitFindingsByLevel,
  type PageCheckConfig,
  type PageCheckFinding,
} from './page-checks'
import { runMotionReducedCheck, runScriptMotionCheck, type RawClutterFinding } from './page-checks-clutter'

export const READY_TIMEOUT_MS = 15_000
export const SETTLE_MS = 300
export const IMAGES_TIMEOUT_MS = 2_000
const PAGE_CHECKS_TIMEOUT_MS = 20_000
/** `total` ends a check before the 120 s an agent waits for the answer, so the finished boards reach it. */
const LIMITS = { board: 45_000, total: 110_000 }
const IDLE_CLOSE_MS = 60_000

export const NO_CHROMIUM =
  'No Chromium-based browser found: install Chrome, Chromium, Brave or Edge, or set IRSIM_BROWSER to its executable'

export const EMPTY_WARNING = 'the board renders no text and no image'

/** Content this many pixels over the frame is not reported: subpixel layout and a 1 px border. */
export const OVERFLOW_TOLERANCE = 2

export type Theme = 'light' | 'dark'

export type BoardTarget = {
  name: string
  width: number
  height: number
  /** Default vertical scroll position in px, applied before capturing the screenshot. */
  scroll?: number
  /** The themes a check measures, the one of the screenshot first. Without it the board renders in its default. */
  themes?: Theme[]
}

/** What the page reported while the board booted. `fatal` is set when the board never became ready. */
export type Signals = {
  fatal?: string
  problems: string[]
  consoleErrors: string[]
  pageErrors: string[]
  failedRequests: string[]
  empty: boolean
  /** Layout warnings: the rendered content does not fit the frame. */
  layout: string[]
  /** Findings from rendered page checks (already resolved against rules.json). */
  findings?: PageCheckFinding[]
  /** Count of text elements whose contrast axe could not decide. */
  notMeasuredContrast?: number
  /** The index of each exception of rules.json that hid a finding. Missing when the page checks did not finish. */
  exceptions?: number[]
  /** Why the page checks stopped before the end. */
  pageChecksStopped?: string
}

/** `again` is set when another load can end differently: the board was not ready in time, or the network changed. */
export type Inspection = Signals & { png?: Buffer; again?: 'not ready' | 'network changed' }

export type CheckResult = {
  board: string
  ok: boolean
  ms: number
  errors: string[]
  warnings: string[]
  notes?: string[]
  screenshot?: string
  /** The check stopped at its time limit before it reached this board. */
  notChecked?: true
  exceptions?: number[]
}

const noSignals = (): Signals => ({
  problems: [],
  consoleErrors: [],
  pageErrors: [],
  failedRequests: [],
  empty: false,
  layout: [],
})

/** A copy, so a listener that fires while the page closes cannot change a returned result. */
const snapshot = (signals: Signals): Signals => ({
  ...signals,
  problems: [...signals.problems],
  consoleErrors: [...signals.consoleErrors],
  pageErrors: [...signals.pageErrors],
  failedRequests: [...signals.failedRequests],
  layout: [...signals.layout],
})

const unique = (values: string[]): string[] => [...new Set(values)]

/**
 * One warning per axis when the rendered content is larger than the frame. The canvas clips a frame,
 * so what is outside it is cut off on the canvas and in the thumbnail. A measurement that is not a
 * finite number reports nothing: a failed measure is not a layout problem.
 */
export const overflowWarnings = (
  content: { width: number; height: number },
  frame: { width: number; height: number },
  tolerance = OVERFLOW_TOLERANCE,
): string[] => {
  const sides = [
    { word: 'wide', content: content.width, frame: frame.width },
    { word: 'tall', content: content.height, frame: frame.height },
  ]
  return sides
    .filter(
      (side) =>
        Number.isFinite(side.content) &&
        Number.isFinite(side.frame) &&
        side.content - side.frame > tolerance,
    )
    .map(
      (side) =>
        `layout: the content is ${Math.round(side.content)} px ${side.word}, the frame is ${Math.round(side.frame)} px, and ${Math.round(side.content - side.frame)} px are cut off`,
    )
}

/**
 * Console lines that repeat another signal: the runtime logs each problem as `[canvas:<where>]`,
 * and Chromium logs every failed request as `Failed to load resource`.
 */
const isEcho = (message: string): boolean =>
  message.startsWith('[canvas:') || message.startsWith('Failed to load resource')

export const summarize = (
  board: string,
  signals: Signals,
  ms: number,
  screenshot?: string,
): CheckResult => {
  // A problem is `<where>: <message>`; a page error or the boot error with the same message repeats it.
  const known = (message: string): boolean =>
    signals.problems.some((problem) => problem.endsWith(`: ${message}`))
  const fatal = signals.fatal?.replace(/^board error: /, '')
  const pageSplit = splitFindingsByLevel(signals.findings ?? [], signals.notMeasuredContrast ?? 0)
  const errors = unique([
    ...(signals.fatal && fatal !== undefined && !known(fatal) ? [signals.fatal] : []),
    ...signals.problems,
    ...signals.pageErrors.filter((message) => !known(message)),
    ...signals.consoleErrors.filter((message) => !isEcho(message)),
    ...signals.failedRequests,
    ...pageSplit.errors,
  ])
  const emptyWarning = signals.empty ? [EMPTY_WARNING] : []
  const stopped = signals.pageChecksStopped ? [`page checks: not finished, ${signals.pageChecksStopped}`] : []
  const warnings = unique([...signals.layout, ...emptyWarning, ...stopped, ...pageSplit.warnings])
  const notes = unique(pageSplit.notes)
  return {
    board,
    ok: errors.length === 0 && warnings.length === 0,
    ms,
    errors,
    warnings,
    ...(notes.length > 0 ? { notes } : {}),
    ...(signals.exceptions ? { exceptions: signals.exceptions } : {}),
    ...(screenshot ? { screenshot } : {}),
  }
}

export type BootState = {
  __checkDone: boolean
  __checkError?: string
  __checkProblems: string[]
}

const seconds = (ms: number): string => `${ms / 1000} s`

export const NOT_READY = `the board was not ready after ${seconds(READY_TIMEOUT_MS)} (does it load ./support.js?)`

const NETWORK_CHANGED = 'the network of this computer changed while the board loaded, and that cancels its requests'

/** How often a board is loaded at most, by what went wrong. */
const LOADS = { 'not ready': 2, 'network changed': 4 }

/** Waits for `work` no longer than `ms`, then throws `late`. The work itself goes on. */
const within = async <T>(work: Promise<T>, ms: number, late: Error): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const over = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(late), ms)
  })
  try {
    return await Promise.race([work, over])
  } finally {
    clearTimeout(timer)
  }
}

/** A board can replace the list, so what comes back is made a list of strings here. */
const readProblems = async (page: Page): Promise<string[]> => {
  const problems: unknown = await page.evaluate(() => (window as unknown as BootState).__checkProblems)
  return (Array.isArray(problems) ? problems : [problems]).map(String)
}

const firstLine = (error: unknown): string =>
  (error instanceof Error ? error.message.split('\n')[0] : String(error)) || 'check failed'

/**
 * Runs in the page: waits for fonts and images to load, waits briefly (up to `settleTimeout`) only if media is
 * still pending or a finite animation is running, then waits two animation frames so layout and paint settle.
 */
export const painted = async (options: { imagesTimeout: number; settleTimeout: number }): Promise<void> => {
  const { imagesTimeout, settleTimeout } = options
  const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
  let timedOut = false
  const resources: Promise<unknown>[] = []
  try {
    if (document.fonts?.ready) resources.push(document.fonts.ready.catch(() => undefined))
  } catch {
    // A board may tamper with document.fonts.
  }
  try {
    for (const image of document.images) resources.push(image.decode().catch(() => undefined))
  } catch {
    // A board may tamper with document.images.
  }
  if (resources.length > 0) {
    await Promise.race([
      Promise.all(resources),
      pause(imagesTimeout).then(() => {
        timedOut = true
      }),
    ])
  }
  if (!timedOut && settleTimeout > 0) {
    let pendingMedia = false
    try {
      pendingMedia = [...document.images].some((image) => !image.complete)
    } catch {
      pendingMedia = false
    }
    if (!pendingMedia) {
      try {
        pendingMedia = document.fonts ? [...document.fonts].some((font) => font.status === 'loading') : false
      } catch {
        pendingMedia = false
      }
    }
    let finiteRunning: Promise<unknown>[] = []
    try {
      const getAnims = document.getAnimations as ((options?: { subtree?: boolean }) => Animation[]) | undefined
      if (typeof getAnims === 'function') {
        finiteRunning = getAnims
          .call(document, { subtree: true })
          .filter((animation) => {
            if (animation.playState !== 'running') return false
            const timing = animation.effect?.getComputedTiming?.()
            return timing ? timing.iterations !== Number.POSITIVE_INFINITY : false
          })
          .map((animation) => animation.finished.catch(() => undefined))
      }
    } catch {
      finiteRunning = []
    }
    if (pendingMedia) {
      await pause(settleTimeout)
    } else if (finiteRunning.length > 0) {
      await Promise.race([Promise.all(finiteRunning), pause(settleTimeout)])
    }
  }
  const frames = new Promise<void>((done) => {
    try {
      requestAnimationFrame(() => requestAnimationFrame(() => done()))
    } catch {
      done()
    }
  })
  await Promise.race([frames, pause(Math.max(settleTimeout, 500))])
}

const switchTheme = async (_page: Page, world: IsolatedWorld, theme: Theme): Promise<void> => {
  await world.run(
    (next) =>
      new Promise<void>((resolve) => {
        const onMessage = (event: MessageEvent) => {
          if (event.data?.type !== 'theme-set' || event.data.details?.theme !== next) return
          window.removeEventListener('message', onMessage)
          resolve()
        }
        window.addEventListener('message', onMessage)
        window.postMessage({ type: 'set-theme', theme: next }, '*')
      }),
    theme,
  )
  await world.run(painted, { imagesTimeout: IMAGES_TIMEOUT_MS, settleTimeout: SETTLE_MS })
}

/**
 * Looks for movement made by a script in a second page that has reduced motion from the start. A script that
 * reads the setting once, when the board opens, keeps moving in a page where the setting changed later.
 */
const scriptMotionFromStart = async (page: Page): Promise<RawClutterFinding[]> => {
  const fresh = await page.context().newPage()
  try {
    const size = page.viewportSize()
    if (size) await fresh.setViewportSize(size)
    await fresh.emulateMedia({ reducedMotion: 'reduce' })
    await fresh.goto(page.url(), { waitUntil: 'load' })
    await fresh.waitForFunction(() => (window as unknown as BootState).__checkDone, undefined, {
      timeout: READY_TIMEOUT_MS,
    })
    await fresh.evaluate(painted, { imagesTimeout: IMAGES_TIMEOUT_MS, settleTimeout: SETTLE_MS })
    const world = await openIsolatedWorld(fresh)
    try {
      return await runScriptMotionCheck(world)
    } finally {
      await world.close()
    }
  } finally {
    await fresh.close()
  }
}

/**
 * Measures the page in each theme and writes what it finds to `signals`. The page shows the first theme. A
 * check that fails or takes too long becomes a warning, so a board cannot stop it unnoticed.
 */
const measurePage = async (
  page: Page,
  opening: Promise<IsolatedWorld>,
  target: BoardTarget,
  config: PageCheckConfig,
  signals: Signals,
): Promise<void> => {
  const findings: PageCheckFinding[] = []
  let notMeasured = 0
  const measure = async (): Promise<void> => {
    const world = await opening
    const [first, ...others] = target.themes ?? []
    for (const theme of [first, ...others]) {
      if (theme && theme !== first) {
        await switchTheme(page, world, theme)
        signals.problems = await readProblems(page)
      }
      const found = await runPageChecks(world, target.name, config, {
        ...(theme ? { theme } : {}),
        width: target.width,
        markup: theme === first,
      })
      findings.push(...found.findings)
      notMeasured += found.notMeasuredContrast
    }
    if (config.levels['motion-reduced'] === 'off') return
    const hasAnims = await page.evaluate(() => {
      const getAnims = document.getAnimations as ((options?: { subtree?: boolean }) => Animation[]) | undefined
      return (typeof getAnims === 'function' ? getAnims.call(document, { subtree: true }).length : 0) > 0
    })
    const motion: RawClutterFinding[] = []
    await page.emulateMedia({ reducedMotion: 'reduce' })
    try {
      if (hasAnims) motion.push(...(await runMotionReducedCheck(world)))
      if ((await runScriptMotionCheck(world)).length > 0) motion.push(...(await scriptMotionFromStart(page)))
    } finally {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
    }
    findings.push(
      ...motion.map((item) => ({
        ...item,
        level: 'warning' as const,
        board: target.name,
        ...(first ? { theme: first } : {}),
      })),
    )
  }
  try {
    await within(measure(), PAGE_CHECKS_TIMEOUT_MS, new Error(`they took more than ${seconds(PAGE_CHECKS_TIMEOUT_MS)}`))
    signals.exceptions = matchedExceptions(findings, config)
  } catch (error) {
    signals.pageChecksStopped = firstLine(error)
  } finally {
    void opening.then((world) => world.close()).catch(() => undefined)
  }
  signals.findings = resolvePageFindings(findings, config)
  signals.notMeasuredContrast = notMeasured
}

type Still = { at: number; read?: (page: Page) => Promise<void> }

export const openContext = async (
  browser: Browser,
  viewport: { width: number; height: number },
  still?: Still,
): Promise<BrowserContext> => {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    ...(still === undefined ? {} : { reducedMotion: 'reduce' as const }),
  })
  if (still !== undefined) {
    await context.clock.setFixedTime(still.at)
    await context.addInitScript(() => {
      let seed = 1
      Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    })
  }
  await context.addInitScript(() => {
    const state = window as unknown as BootState
    state.__checkDone = false
    state.__checkProblems = []
    window.addEventListener('message', (event: MessageEvent) => {
      const data = event.data as {
        type?: string
        details?: { message?: string; problems?: { where: string; message: string }[] }
      } | null
      if (data?.type !== 'ready' && data?.type !== 'error') return
      state.__checkProblems.push(
        ...(data.details?.problems ?? []).map((problem) => `${problem.where}: ${problem.message}`),
      )
      if (data.type === 'error') state.__checkError = data.details?.message ?? 'board error'
      state.__checkDone = true
    })
    // Problems after `ready` (a later render, a timer) reach only the console: keep them too.
    const original = console.error.bind(console)
    console.error = (...args: unknown[]) => {
      const head = args[0]
      const where = typeof head === 'string' ? /^\[canvas:([^\]]+)\]$/.exec(head)?.[1] : undefined
      if (where && state.__checkDone) {
        const error = args[1] as { message?: unknown } | undefined
        state.__checkProblems.push(`${where}: ${String(error?.message ?? error)}`)
      }
      original(...args)
    }
  })
  return context
}

/**
 * Opens `<base>/b/<board>` at the board's size and waits for the runtime's `ready` or `error`
 * message. The frame has no parent here, so the runtime posts to its own window. `still` is for two
 * renders that are compared: it stops the clock at `at`, the animations and chance, and `read` can look
 * at the page before the picture is taken.
 */
export const inspectBoard = async (
  browser: Browser,
  base: string,
  target: BoardTarget,
  still?: Still,
): Promise<Inspection> => {
  const context = await openContext(browser, { width: target.width, height: target.height }, still)
  try {
    return await inspectPage(await context.newPage(), base, target, still)
  } finally {
    await context.close()
  }
}

/** `inspectBoard` in a page from `openContext` that already has the size of the board. */
const inspectPage = async (
  page: Page,
  base: string,
  target: BoardTarget,
  still?: Still,
  pageChecks?: PageCheckConfig,
): Promise<Inspection> => {
  const signals = noSignals()
  const onConsole = (message: ConsoleMessage) => {
    if (message.type() === 'error') signals.consoleErrors.push(message.text())
  }
  const onPageError = (error: Error) => signals.pageErrors.push(error.message)
  // Chromium cancels the requests that wait for a connection when a network interface of the computer comes or
  // goes, also for localhost. A container that starts or stops is enough, and the runtime then never loads.
  let networkChanged = false
  let cancel = (): void => undefined
  const cancelled = new Promise<false>((resolve) => {
    cancel = () => resolve(false)
  })
  const onRequestFailed = (request: Request) => {
    signals.failedRequests.push(`request failed: ${request.url()}`)
    if (request.failure()?.errorText !== 'net::ERR_NETWORK_CHANGED') return
    networkChanged = true
    cancel()
  }
  const onResponse = (response: Response) => {
    if (response.status() >= 400)
      signals.failedRequests.push(`${response.status()} ${response.url()}`)
  }
  page.on('console', onConsole)
  page.on('pageerror', onPageError)
  page.on('requestfailed', onRequestFailed)
  page.on('response', onResponse)
  try {
    const theme = pageChecks && target.themes?.[0]
    const query = new URLSearchParams()
    if (theme) query.set('theme', theme)
    if (target.scroll && target.scroll > 0) query.set('scroll', String(Math.round(target.scroll)))
    const qs = query.toString()
    const address = `${base}/b/${target.name}${qs ? `?${qs}` : ''}`
    const load = async (): Promise<boolean> => {
      await page.goto(address, { waitUntil: 'load' })
      return page
        .waitForFunction(() => (window as unknown as BootState).__checkDone, undefined, { timeout: READY_TIMEOUT_MS })
        .then(() => true, () => false)
    }
    const loading = load()
    // `cancelled` can end the race first, and then nobody waits for this failure.
    loading.catch(() => undefined)
    const ready = await Promise.race([
      cancelled,
      loading.catch((error: unknown) => {
        if (networkChanged) return false
        throw error
      }),
    ])
    if (!ready) {
      signals.fatal = networkChanged ? NETWORK_CHANGED : NOT_READY
      return { ...snapshot(signals), again: networkChanged ? 'network changed' : 'not ready' }
    }
    const error = await page.evaluate(() => (window as unknown as BootState).__checkError)
    if (error) {
      signals.fatal = `board error: ${error}`
      signals.problems = await readProblems(page)
      return snapshot(signals)
    }
    await page.evaluate(painted, {
      imagesTimeout: IMAGES_TIMEOUT_MS,
      settleTimeout: still === undefined ? SETTLE_MS : 0,
    })
    const opening = pageChecks && openCheckWorld(page, pageChecks)
    // `measurePage` reports the failure; without this Node stops at a rejection nobody waits for yet.
    opening?.catch(() => undefined)
    const state = await page.evaluate(() => {
      // Anything that paints: text, media, a background, a border or a shadow.
      const paints = [...document.body.querySelectorAll('*')].some((element) => {
        const box = element.getBoundingClientRect()
        if (box.width <= 0 || box.height <= 0) return false
        if (element.matches('img, svg, canvas, video, input, button, select, textarea'))
          return true
        const style = getComputedStyle(element)
        if (style.visibility === 'hidden') return false
        return (
          (style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent') ||
          style.backgroundImage !== 'none' ||
          style.boxShadow !== 'none' ||
          ['Top', 'Right', 'Bottom', 'Left'].some(
            (side) =>
              Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 &&
              style.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none',
          )
        )
      })
      // The scroll box of the page, which holds what overflow-clip hides outside the viewport.
      const scrollOf = (element: Element | null | undefined) => ({
        width: element?.scrollWidth ?? 0,
        height: element?.scrollHeight ?? 0,
      })
      const html = scrollOf(document.documentElement)
      const body = scrollOf(document.body)
      return {
        empty: (document.body?.innerText ?? '').trim() === '' && !paints,
        content: {
          width: Math.max(html.width, body.width),
          height: Math.max(html.height, body.height),
        },
      }
    })
    signals.problems = await readProblems(page)
    signals.empty = state.empty
    signals.layout = overflowWarnings(state.content, {
      width: target.width,
      height: target.height,
    })
    await still?.read?.(page)
    const png = await page.screenshot({
      type: 'png',
      ...(still === undefined ? {} : { animations: 'disabled' as const }),
    })
    if (pageChecks && opening) await measurePage(page, opening, target, pageChecks, signals)
    const shown = new URL(page.url()).pathname
    if (pageChecks && shown !== new URL(address).pathname)
      return { ...noSignals(), fatal: `the board went to ${shown}, so it was not checked` }
    return { ...snapshot(signals), png, ...(networkChanged ? { again: 'network changed' as const } : {}) }
  } finally {
    page.off('console', onConsole)
    page.off('pageerror', onPageError)
    page.off('requestfailed', onRequestFailed)
    page.off('response', onResponse)
  }
}

/** Ends the requests and the timers of a board, and clears its storage, cookies and window name. */
const emptied = async (page: Page): Promise<boolean> => {
  try {
    await page.evaluate(() => {
      try {
        localStorage.clear()
        sessionStorage.clear()
      } catch {
        // Storage is blocked on opaque origins (e.g. sandboxed frames).
      }
    })
    await page.context().clearCookies()
    await page.goto('about:blank', { timeout: 5_000 })
    await page.evaluate(() => {
      window.name = ''
    })
    return true
  } catch {
    return false
  }
}

export type BoardTab = {
  close: () => Promise<void>
  inspect: (
    base: string,
    target: BoardTarget,
    pageChecks?: PageCheckConfig,
  ) => Promise<Inspection>
}

/**
 * One page that shows board after board, because a new page costs more than a board. The page is thrown away
 * after a board that did not finish or opened a window, so no board can reach the check of the next one.
 */
export const createTab = (browser: Browser, still?: Still): BoardTab => {
  let page: Page | undefined
  const drop = async (): Promise<void> => {
    const old = page
    page = undefined
    await old?.context().close().catch(() => undefined)
  }
  return {
    close: drop,
    inspect: async (
      base: string,
      target: BoardTarget,
      pageChecks?: PageCheckConfig,
    ): Promise<Inspection> => {
      const size = { width: target.width, height: target.height }
      let reusable = false
      try {
        if (page) await page.setViewportSize(size)
        else page = await (await openContext(browser, size, still)).newPage()
        const requestedPath = new URL(`${base}/b/${target.name}`).pathname
        const inspection = await inspectPage(page, base, target, still, pageChecks)
        const stayedOnBoard = (() => {
          try {
            return new URL(page.url()).pathname === requestedPath
          } catch {
            return false
          }
        })()
        reusable =
          stayedOnBoard &&
          !inspection.fatal &&
          !inspection.pageChecksStopped &&
          (await emptied(page)) &&
          page.context().pages().length === 1
        return inspection
      } finally {
        if (!reusable) await drop()
      }
    },
  }
}

export const launchChromium = async (): Promise<Browser> => {
  const { chromium } = await import('playwright-core')
  const executablePath = findBrowser()
  const chosen = process.env.IRSIM_BROWSER
  if (!executablePath && chosen) throw new Error(`IRSIM_BROWSER is not an executable file: ${chosen}`)
  try {
    return await chromium.launch(executablePath ? { executablePath } : {})
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/Executable doesn't exist/.test(message)) throw new Error(NO_CHROMIUM)
    throw error
  }
}

type Shared = {
  browser?: Promise<Browser> | undefined
  timer?: ReturnType<typeof setTimeout> | undefined
  users: number
}

/** One browser per server process, kept on globalThis so dev reloads reuse it. */
const shared = (): Shared => {
  const holder = globalThis as unknown as { __irsimCheckBrowser?: Shared }
  holder.__irsimCheckBrowser ??= { users: 0 }
  return holder.__irsimCheckBrowser
}

const browserOf = (state: Shared): Promise<Browser> => {
  if (state.browser) return state.browser
  const launching = launchChromium().then((browser) => {
    // A crashed or killed Chromium is dropped, so the next check starts a new one.
    browser.on('disconnected', () => {
      if (state.browser === launching) state.browser = undefined
    })
    return browser
  })
  launching.catch(() => {
    if (state.browser === launching) state.browser = undefined
  })
  state.browser = launching
  return launching
}

/** Closes the browser a minute after the last check in flight ends. */
export const withBrowser = async <T>(use: (browser: Browser) => Promise<T>): Promise<T> => {
  const state = shared()
  clearTimeout(state.timer)
  state.timer = undefined
  state.users += 1
  try {
    return await use(await browserOf(state))
  } finally {
    state.users -= 1
    if (state.users === 0) {
      state.timer = setTimeout(() => {
        state.timer = undefined
        if (state.users > 0) return
        const closing = state.browser
        state.browser = undefined
        void closing?.then((open) => open.close()).catch(() => undefined)
      }, IDLE_CLOSE_MS)
      state.timer.unref?.()
    }
  }
}

export const checksDir = (): string => join(dataDir(), 'checks')

const CONCURRENCY = 3

/**
 * Checks the boards, three at a time, and writes a PNG per rendered board to `checksDir()`. A board that does not
 * answer ends after `limits.board`, and one with `again` is loaded again. After `limits.total` the boards that are
 * left get the warning `not checked`.
 */
export const checkBoards = async (
  base: string,
  targets: BoardTarget[],
  pageChecks?: PageCheckConfig,
  limits = LIMITS,
): Promise<CheckResult[]> => {
  const end = performance.now() + limits.total
  return withBrowser(async (browser) => {
    const dir = checksDir()
    await mkdir(dir, { recursive: true })
    const raw: Array<{ target: BoardTarget; inspection: Inspection; screenshot?: string; ms: number }> = []
    const queue = [...targets]
    const notChecked: CheckResult[] = []
    const leave = (target: BoardTarget): void => {
      const warning = `not checked: the check stopped at its limit of ${seconds(limits.total)}, check this board on its own`
      notChecked.push({ board: target.name, ok: false, ms: 0, errors: [], warnings: [warning], notChecked: true })
    }
    const worker = async (): Promise<void> => {
      let tab = createTab(browser)
      for (let target = queue.shift(); target; target = queue.shift()) {
        const started = performance.now()
        const left = end - started
        if (left <= 0) {
          leave(target)
          continue
        }
        let inspection: Inspection
        if (!BOARD_NAME.test(target.name)) {
          inspection = { ...noSignals(), fatal: `invalid board name ${target.name}` }
        } else {
          const late = new Error(`the board did not answer in ${seconds(limits.board)}`)
          let over = false
          const inspect = async (): Promise<Inspection> => {
            for (let load = 1; ; load += 1) {
              const found = await tab.inspect(base, target, pageChecks)
              if (!found.again || over || load >= LOADS[found.again]) return found
            }
          }
          try {
            inspection = await within(inspect(), Math.min(limits.board, left), late)
          } catch (error) {
            over = true
            // The page may still run the board, so the next board gets another one.
            void tab.close().catch(() => undefined)
            tab = createTab(browser)
            if (error === late && left < limits.board) {
              leave(target)
              continue
            }
            inspection = { ...noSignals(), fatal: firstLine(error) }
          }
        }
        let screenshot: string | undefined
        if (inspection.png) {
          screenshot = join(dir, `${target.name}.png`)
          // Write then rename, so a reader never sees half a file when two checks overlap.
          const temporary = `${screenshot}.${process.pid}.${Math.random().toString(36).slice(2)}`
          await writeFile(temporary, inspection.png)
          await rename(temporary, screenshot)
        }
        const ms = Math.round(performance.now() - started)
        raw.push({ target, inspection, ...(screenshot ? { screenshot } : {}), ms })
      }
      void tab.close().catch(() => undefined)
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
    const order = new Map(targets.map((target, index) => [target.name, index]))
    const byOrder = (a: string, b: string): number => (order.get(a) ?? 0) - (order.get(b) ?? 0)
    raw.sort((a, b) => byOrder(a.target.name, b.target.name))
    if (raw.length > 1 && pageChecks) {
      const grouped = groupPageFindings(raw.flatMap((one) => one.inspection.findings ?? []))
      const byBoard = new Map<string, PageCheckFinding[]>()
      for (const finding of grouped) {
        const list = byBoard.get(finding.board) ?? []
        list.push(finding)
        byBoard.set(finding.board, list)
      }
      for (const one of raw) {
        one.inspection.findings = byBoard.get(one.target.name) ?? []
      }
    }
    return [...raw.map((one) => summarize(one.target.name, one.inspection, one.ms, one.screenshot)), ...notChecked].sort(
      (a, b) => byOrder(a.board, b.board),
    )
  })
}
