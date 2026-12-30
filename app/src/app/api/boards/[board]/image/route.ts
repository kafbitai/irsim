import type { Browser } from 'playwright-core'
import {
  type BootState,
  IMAGES_TIMEOUT_MS,
  NO_CHROMIUM,
  NOT_READY,
  READY_TIMEOUT_MS,
  SETTLE_MS,
  inspectBoard,
  openContext,
  painted,
  withBrowser,
} from '../../../../../lib/board-check'
import { BOARD_NAME, boardExists, boardNameOf } from '../../../../../lib/board-name'
import { readCanvasPages } from '../../../../../lib/canvas-pages'
import { selfBase, targetOf } from '../../../../../lib/check-route'
import { type DeviceBody, deviceBodyOf, deviceOf } from '../../../../../lib/device-frame'
import { MAX_COPY_FULL_SCREENS, imageSizeForMode, parseImageMode } from '../../../../../lib/device-image'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const NO_STORE = { 'Cache-Control': 'no-store' }

const toLinear = (c: number) => {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

const inkForRgb = (r: number, g: number, b: number) => {
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
  const onWhite = 1.05 / (lum + 0.05)
  const onDark = (lum + 0.05) / (0.0077 + 0.05)
  return onWhite >= onDark ? '#ffffff' : '#14161a'
}

/**
 * Generates the HTML document that wraps a rendered board PNG inside its transparent device mockup.
 * `body.cam.x` and `body.cam.y` are already glass-local coordinates matching `DeviceBody`.
 */
export const deviceWrapperHtml = (
  body: DeviceBody,
  width: number,
  height: number,
  boardPngBase64: string,
  screenBg: string,
  screenInk: string,
): string => {
  const dims = imageSizeForMode('device', width, height, body.spec.id, body.turned ? 'landscape' : undefined)
  const ox = -body.outer.x
  const oy = -body.outer.y
  const keys = body.keys
    .map(
      (k) =>
        `<div style="position:absolute;left:${k.x + ox}px;top:${k.y + oy}px;width:${k.width}px;height:${k.height}px;border-radius:3px;background:#9fa2a4"></div>`,
    )
    .join('')
  const deck = body.deck
    ? `<div style="position:absolute;left:${body.deck.x + ox}px;top:${body.deck.y + oy}px;width:${body.deck.width}px;height:${body.deck.height}px;border-radius:4px 4px 28px 28px;background:linear-gradient(#d6d7d2,#9fa2a4)"><div style="margin:0 auto;height:40%;width:220px;border-radius:0 0 12px 12px;background:#9fa2a4"></div></div>`
    : ''
  const eye = body.eye
    ? `<div style="position:absolute;left:${body.eye.x + ox}px;top:${body.eye.y + oy}px;width:9px;height:9px;transform:translate(-50%,-50%);border-radius:50%;background:#6b6e72"></div>`
    : ''
  const strip = body.strip
    ? `<div style="position:absolute;left:0;right:0;top:0;height:${body.strip.height}px;padding:0 ${body.strip.pad}px;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;background:${screenBg};color:${screenInk};font-family:system-ui,sans-serif;font-size:15px;font-weight:600;font-variant-numeric:tabular-nums"><span>10:24</span><span style="display:inline-flex;align-items:center;gap:6px"><svg width="17" height="13" viewBox="0 0 17 13" fill="currentColor"><rect x="0" y="8" width="3" height="5" rx="1"/><rect x="4.6" y="5.5" width="3" height="7.5" rx="1"/><rect x="9.2" y="3" width="3" height="10" rx="1"/><rect x="13.8" y="0" width="3" height="13" rx="1" opacity="0.35"/></svg><svg width="25" height="13" viewBox="0 0 25 13" fill="none"><rect x="0.5" y="0.5" width="21" height="12" rx="3.5" stroke="currentColor" opacity="0.5"/><rect x="2" y="2" width="14" height="9" rx="2" fill="currentColor"/><path d="M23 4.5v4a2 2 0 0 0 0-4z" fill="currentColor" opacity="0.5"/></svg></span></div>`
    : ''
  const cam = body.cam
    ? `<div data-device-cam style="position:absolute;left:${body.cam.x}px;top:${body.cam.y}px;width:${body.cam.width}px;height:${body.cam.height}px;transform:translate(-50%,-50%);border-radius:40px;background:#14161a"></div>`
    : ''
  const hinge = body.hinge
    ? `<div style="position:absolute;top:0;bottom:0;left:50%;margin-left:-7px;width:14px;background:linear-gradient(90deg,transparent,rgba(20,22,26,0.09),transparent)"></div>`
    : ''
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}</style></head><body><div style="position:relative;width:${dims.width}px;height:${dims.height}px;background:transparent">${keys}${deck}<div style="position:absolute;box-sizing:border-box;left:${body.shell.x + ox}px;top:${body.shell.y + oy}px;width:${body.shell.width}px;height:${body.shell.height}px;border:${body.ring}px solid #d6d7d2;border-radius:${body.shellRadius};background:#14161a"></div>${eye}<div data-device-glass style="position:absolute;overflow:hidden;left:${body.glass.x + ox}px;top:${body.glass.y + oy}px;width:${body.glass.width}px;height:${body.glass.height}px;border-radius:${body.glassRadius};background:${screenBg}"><img src="data:image/png;base64,${boardPngBase64}" style="position:absolute;left:${body.left}px;top:${body.top}px;width:${width}px;height:${height}px;display:block"/>${strip}${cam}${hinge}</div></div></body></html>`
}

const renderDeviceComposite = async (
  browser: Browser,
  body: DeviceBody,
  width: number,
  height: number,
  boardPng: Buffer,
): Promise<Buffer> => {
  const b64 = boardPng.toString('base64')
  const dims = imageSizeForMode('device', width, height, body.spec.id, body.turned ? 'landscape' : undefined)
  const context = await browser.newContext({ viewport: { width: dims.width, height: dims.height }, deviceScaleFactor: 1 })
  try {
    const page = await context.newPage()
    await page.setContent(`<canvas id="c" width="1" height="1"></canvas><img id="i" src="data:image/png;base64,${b64}">`)
    const sampled = await page.evaluate(
      async (edge) => {
        const img = document.getElementById('i') as HTMLImageElement
        await img.decode().catch(() => undefined)
        const c = document.getElementById('c') as HTMLCanvasElement
        const ctx = c.getContext('2d')
        if (!ctx || !img.naturalWidth || !img.naturalHeight) return null
        const sx = edge === 'left' ? 0 : Math.floor(img.naturalWidth / 2)
        const sy = edge === 'left' ? Math.floor(img.naturalHeight / 2) : 0
        ctx.drawImage(img, sx, sy, 1, 1, 0, 0, 1, 1)
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
        return a === 0 ? null : { r: r ?? 20, g: g ?? 22, b: b ?? 26 }
      },
      body.slim ? 'left' : 'top',
    )
    const screenBg = sampled ? `rgb(${sampled.r}, ${sampled.g}, ${sampled.b})` : '#14161a'
    const screenInk = sampled ? inkForRgb(sampled.r, sampled.g, sampled.b) : '#ffffff'
    await page.setContent(deviceWrapperHtml(body, width, height, b64, screenBg, screenInk))
    await page.evaluate(async () => {
      await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)))
    })
    return await page.screenshot({ type: 'png', omitBackground: true })
  } finally {
    await context.close()
  }
}

/**
 * Renders the full scrollable length of a board (up to `MAX_COPY_FULL_SCREENS`).
 * Reuses `openContext` and `painted()` from `board-check.ts` so boot errors return 502,
 * and measures inner scroll containers using the same `pickScroller` heuristic as `scroll.js`.
 */
export const renderFullPage = async (
  browser: Browser,
  base: string,
  name: string,
  width: number,
  height: number,
): Promise<{ png?: Buffer; error?: string; status?: number }> => {
  const context = await openContext(browser, { width, height })
  try {
    const page = await context.newPage()
    await page.goto(`${base}/b/${name}`, { waitUntil: 'load' })
    const ready = await page
      .waitForFunction(() => (window as unknown as BootState).__checkDone, undefined, {
        timeout: READY_TIMEOUT_MS,
      })
      .then(() => true, () => false)
    if (!ready) {
      return { error: NOT_READY, status: 502 }
    }
    const bootError = await page.evaluate(() => (window as unknown as BootState).__checkError)
    if (bootError) {
      return { error: `board error: ${bootError}`, status: 502 }
    }
    await page.evaluate(painted, { imagesTimeout: IMAGES_TIMEOUT_MS, settleTimeout: SETTLE_MS })
    const measured = await page.evaluate(() => {
      const SCROLLS = /^(auto|scroll|overlay)$/
      const root = document.scrollingElement
      const styleOf = (node: Element) => getComputedStyle(node)
      const rootOverflow = root ? styleOf(root).overflowY : 'hidden'
      let target: Element | null = null
      if (
        root &&
        rootOverflow !== 'hidden' &&
        rootOverflow !== 'clip' &&
        root.scrollHeight - root.clientHeight >= 1
      ) {
        target = root
      } else {
        const sw = window.innerWidth
        const sh = window.innerHeight
        const minArea = sw * sh * 0.6
        let best: Element | null = null
        let bestArea = 0
        if (minArea > 0) {
          for (const node of document.querySelectorAll('div, main, section, article, aside, ul, ol')) {
            if (node === root) continue
            if (node.scrollHeight - node.clientHeight < 1) continue
            if (!SCROLLS.test(styleOf(node).overflowY)) continue
            const rect = node.getBoundingClientRect()
            const visibleW = Math.max(0, Math.min(rect.right, sw) - Math.max(rect.left, 0))
            const visibleH = Math.max(0, Math.min(rect.bottom, sh) - Math.max(rect.top, 0))
            const area = visibleW * visibleH
            if (area >= minArea && area > bestArea) {
              best = node
              bestArea = area
            }
          }
        }
        target = best ?? root
      }
      const isInner = Boolean(target && target !== root)
      const scrollHeight = target
        ? isInner
          ? window.innerHeight + Math.max(0, target.scrollHeight - target.clientHeight)
          : Math.max(target.scrollHeight, window.innerHeight)
        : Math.max(document.documentElement?.scrollHeight ?? 0, document.body?.scrollHeight ?? 0)
      if (isInner && target) {
        ;(target as HTMLElement).setAttribute('data-irsim-full-scroller', '1')
      }
      return { scrollHeight, isInner }
    })
    const screens = Math.ceil(measured.scrollHeight / Math.max(1, height))
    if (screens > MAX_COPY_FULL_SCREENS) {
      return {
        error: `${screens} screens tall. The limit is ${MAX_COPY_FULL_SCREENS}.`,
        status: 400,
      }
    }
    const targetHeight = Math.max(height, Math.min(measured.scrollHeight, height * MAX_COPY_FULL_SCREENS))
    if (measured.isInner) {
      await page.evaluate(() => {
        const el = document.querySelector<HTMLElement>('[data-irsim-full-scroller="1"]')
        if (!el) return
        el.style.setProperty('height', 'auto', 'important')
        el.style.setProperty('max-height', 'none', 'important')
        el.style.setProperty('overflow', 'visible', 'important')
        el.style.setProperty('flex', 'none', 'important')
        let parent = el.parentElement
        while (parent) {
          parent.style.setProperty('height', 'auto', 'important')
          parent.style.setProperty('max-height', 'none', 'important')
          parent.style.setProperty('overflow', 'visible', 'important')
          parent = parent.parentElement
        }
      })
    }
    await page.setViewportSize({ width, height: targetHeight })
    await page.evaluate(painted, { imagesTimeout: IMAGES_TIMEOUT_MS, settleTimeout: 0 })
    const png = await page.screenshot({ type: 'png' })
    return { png }
  } finally {
    await context.close()
  }
}

/**
 * Renders one board as a PNG. Supports `?mode=device` (default for device boards: board inside a
 * transparent device mockup), `?mode=screen` (exact board pixels, no mockup), and `?mode=full`
 * (full scrollable page, capped at 5 screens).
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ board: string }> },
): Promise<Response> {
  const name = boardNameOf((await params).board)
  if (!BOARD_NAME.test(name)) return new Response('invalid board name', { status: 400, headers: NO_STORE })
  const placed = (await readCanvasPages())
    .flatMap((page) => page.boards)
    .find((board) => board.name === name)
  if (!boardExists(placed?.board || name)) return new Response(`no board named ${name}`, { status: 404, headers: NO_STORE })
  const target = targetOf(name, placed)
  const resolvedDevice = deviceOf(placed?.device, target.width, target.height)
  const body = deviceBodyOf(resolvedDevice, target.width, target.height, placed?.turn)
  const url = new URL(request.url)
  const mode = parseImageMode(url.searchParams.get('mode'), body !== null)
  try {
    const outcome = await withBrowser(async (browser) => {
      if (mode === 'full') {
        return await renderFullPage(browser, selfBase(request), name, target.width, target.height)
      }
      const inspection = await inspectBoard(browser, selfBase(request), target)
      if (inspection.png === undefined) {
        return { error: inspection.fatal ?? 'the board did not render', status: 502 }
      }
      if (mode === 'device' && body !== null) {
        const composite = await renderDeviceComposite(
          browser,
          body,
          target.width,
          target.height,
          inspection.png,
        )
        return { png: composite }
      }
      return { png: inspection.png }
    })
    if (outcome.png === undefined) {
      return new Response(outcome.error ?? 'the board did not render', {
        status: outcome.status ?? 502,
        headers: NO_STORE,
      })
    }
    return new Response(new Uint8Array(outcome.png), {
      headers: { 'Content-Type': 'image/png', ...NO_STORE },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return new Response(message, { status: message === NO_CHROMIUM ? 503 : 500, headers: NO_STORE })
  }
}
