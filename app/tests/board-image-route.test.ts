import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser } from 'playwright-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deviceBodyOf } from '../src/lib/device-frame'
import { MAX_COPY_FULL_SCREENS } from '../src/lib/device-image'

const inspection = vi.fn()

vi.mock('../src/lib/board-check', () => ({
  NO_CHROMIUM: 'No Chromium-based browser found',
  NOT_READY: 'the board was not ready after 15 s (does it load ./support.js?)',
  READY_TIMEOUT_MS: 15_000,
  IMAGES_TIMEOUT_MS: 2_000,
  SETTLE_MS: 300,
  painted: () => Promise.resolve(),
  checkBoards: vi.fn(),
  openContext: async (browser: Browser, viewport: { width: number; height: number }) =>
    browser.newContext({ viewport, deviceScaleFactor: 1 }),
  withBrowser: async (use: (browser: unknown) => Promise<unknown>) => use({}),
  inspectBoard: (...args: unknown[]) => inspection(...args),
}))

const { GET, deviceWrapperHtml, renderFullPage } = await import(
  '../src/app/api/boards/[board]/image/route'
)

const fetchImage = (board: string, query = '') =>
  GET(new Request(`http://x:1234/api/boards/${board}/image${query}`), {
    params: Promise.resolve({ board }),
  })

describe('GET /api/boards/[board]/image', () => {
  let root: string
  const saved = process.env.IRSIM_DESIGN_DIR
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47])

  beforeEach(() => {
    inspection.mockReset()
    inspection.mockResolvedValue({ problems: [], empty: false, layout: [], png })
    root = mkdtempSync(join(tmpdir(), 'board-image-'))
    mkdirSync(join(root, 'design'))
    writeFileSync(join(root, 'design', 'Leads.html'), '<x-dc>leads</x-dc>')
    writeFileSync(
      join(root, 'design', 'canvas.json'),
      JSON.stringify({
        pages: [
          {
            id: 'main',
            title: 'Main',
            boards: [
              { name: 'Leads', width: 640, height: 480 },
              { name: 'PanelAlt', board: 'Leads', props: { mode: 'alt' }, width: 390, height: 844 },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    process.env.IRSIM_DESIGN_DIR = join(root, 'design')
  })

  afterEach(() => {
    if (saved === undefined) delete process.env.IRSIM_DESIGN_DIR
    else process.env.IRSIM_DESIGN_DIR = saved
    rmSync(root, { recursive: true, force: true })
  })

  it('returns the PNG of the board at the size it is placed at, uncached', async () => {
    const response = await fetchImage('Leads')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(png))
    expect(inspection.mock.calls[0]?.slice(1)).toEqual([
      'http://localhost:1234',
      { name: 'Leads', width: 640, height: 480 },
    ])
  })

  it('is 502 when the board renders no picture', async () => {
    inspection.mockResolvedValue({
      problems: [],
      empty: false,
      layout: [],
      fatal: 'the board was not ready',
    })
    const response = await fetchImage('Leads')
    expect(response.status).toBe(502)
    expect(await response.text()).toBe('the board was not ready')
  })

  it('is 404 for a board that does not exist', async () => {
    expect((await fetchImage('Missing')).status).toBe(404)
  })

  it('returns the PNG of a frame that renders another board with fixed props', async () => {
    const response = await fetchImage('PanelAlt', '?mode=screen')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(inspection.mock.calls[0]?.slice(1)).toEqual([
      'http://localhost:1234',
      { name: 'PanelAlt', width: 390, height: 844 },
    ])
  })
})

describe('deviceWrapperHtml', () => {
  const camRect = (html: string) => {
    const match = /data-device-cam style="([^"]+)"/.exec(html)
    expect(match).not.toBeNull()
    const style = match![1]!
    const num = (prop: string) => Number(new RegExp(`${prop}:(-?[\\d.]+)px`).exec(style)?.[1])
    return { left: num('left'), top: num('top'), width: num('width'), height: num('height') }
  }

  it('positions the camera pill inside the portrait status bar above the board screen', () => {
    const body = deviceBodyOf('phone', 390, 844)!
    const html = deviceWrapperHtml(body, 390, 844, '', '#ffffff', '#14161a')
    const cam = camRect(html)
    expect(cam.left).toBe(body.cam!.x)
    expect(cam.top).toBe(body.cam!.y)
    expect(cam.top + cam.height / 2).toBeLessThanOrEqual(body.top)
    expect(cam.top - cam.height / 2).toBeGreaterThanOrEqual(0)
  })

  it('positions the camera pill inside the landscape left edge beside the board screen', () => {
    const body = deviceBodyOf('phone', 844, 390, 'landscape')!
    const html = deviceWrapperHtml(body, 844, 390, '', '#ffffff', '#14161a')
    const cam = camRect(html)
    expect(cam.left).toBe(body.cam!.x)
    expect(cam.top).toBe(body.cam!.y)
    expect(cam.left + cam.width / 2).toBeLessThanOrEqual(body.left)
    expect(cam.left - cam.width / 2).toBeGreaterThanOrEqual(0)
  })
})

describe('renderFullPage', () => {
  const makeFakeBrowser = (opts: {
    ready?: boolean
    bootError?: string
    scrollHeight: number
    isInner?: boolean
  }) => {
    const viewportCalls: { width: number; height: number }[] = []
    let evalCount = 0
    const page = {
      goto: vi.fn().mockResolvedValue(undefined),
      waitForFunction: vi
        .fn()
        .mockImplementation(() =>
          opts.ready === false ? Promise.reject(new Error('timeout')) : Promise.resolve(true),
        ),
      evaluate: vi.fn().mockImplementation(async () => {
        evalCount += 1
        // 1: bootError check, 2: painted, 3: measure scroller, 4: expand inner (if isInner), last: painted
        if (evalCount === 1) return opts.bootError
        if (evalCount === 3) {
          return { scrollHeight: opts.scrollHeight, isInner: Boolean(opts.isInner) }
        }
        return undefined
      }),
      setViewportSize: vi.fn().mockImplementation(async (size: { width: number; height: number }) => {
        viewportCalls.push(size)
      }),
      screenshot: vi.fn().mockResolvedValue(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
    }
    const context = {
      addInitScript: vi.fn().mockResolvedValue(undefined),
      newPage: vi.fn().mockResolvedValue(page),
      close: vi.fn().mockResolvedValue(undefined),
    }
    const browser = {
      newContext: vi.fn().mockResolvedValue(context),
    } as unknown as Browser
    return { browser, page, viewportCalls }
  }

  it('returns 502 on a board boot error', async () => {
    const { browser } = makeFakeBrowser({ bootError: 'boom', scrollHeight: 844 })
    const result = await renderFullPage(browser, 'http://localhost:1234', 'Home', 390, 844)
    expect(result.status).toBe(502)
    expect(result.error).toContain('boom')
    expect(result.png).toBeUndefined()
  })

  it('expands an inner scroller and resizes the viewport including non-scrolling chrome height', async () => {
    const { browser, viewportCalls } = makeFakeBrowser({ scrollHeight: 2336, isInner: true })
    const result = await renderFullPage(browser, 'http://localhost:1234', 'Home', 390, 844)
    expect(result.png).toBeDefined()
    expect(viewportCalls).toEqual([{ width: 390, height: 2336 }])
  })

  it('rejects pages taller than 5 screens with status 400', async () => {
    const tooTall = 844 * (MAX_COPY_FULL_SCREENS + 1)
    const { browser } = makeFakeBrowser({ scrollHeight: tooTall, isInner: false })
    const result = await renderFullPage(browser, 'http://localhost:1234', 'Home', 390, 844)
    expect(result.status).toBe(400)
    expect(result.error).toBe(`6 screens tall. The limit is ${MAX_COPY_FULL_SCREENS}.`)
  })
})
