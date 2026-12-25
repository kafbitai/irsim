import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { GET as boardRoute } from '../src/app/b/[board]/route'
import { GET as sharedRoute } from '../src/app/b/shared/[...path]/route'
import { BOARD_FRAME } from '../src/canvas/board-frame'
import { parseChange, withChange } from '../src/canvas/board-storage'
import { boardKey, fromOutside, sharedHeaders } from '../src/lib/board-access'
import { findBrowser } from '../src/lib/browser-path'

const RUNTIME = resolve(__dirname, '../public/runtime')

const HOSTILE = `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script>
<style>@font-face{font-family:'BoardFont';src:url('./shared/fonts/board.woff2') format('woff2')}</style></head><body>
<board><p id="text" style="font-family:'SharedFont',sans-serif">board</p><p style="font-family:'BoardFont',sans-serif">board</p></board>
<script type="text/x-board" data-props='{}'>
class Component extends BoardLogic {
  constructor(props) { super(props); this.attack() }
  async attack() {
    const attempt = async (run) => { try { return await run() } catch { return 'refused' } }
    localStorage.setItem('cart', '2')
    window.result = {
      page: await attempt(() => parent === window ? 'refused' : parent.document.title),
      canvasStorage: await attempt(() => parent === window ? 'refused' : parent.localStorage.getItem('secret')),
      ownStorage: localStorage.getItem('secret'),
      read: await attempt(async () => (await fetch('/api/comments')).text()),
      write: await attempt(async () => (await fetch('/api/comments', { method: 'POST', mode: 'no-cors', body: '{}' })).type),
      otherBoard: await attempt(async () => (await fetch('/b/Hostile?raw=1')).text()),
      module: await attempt(() => shared.math.two),
      json: await attempt(async () => (await (await fetch('/b/shared/data.json')).json()).ok),
      cart: localStorage.getItem('cart'),
    }
  }
  renderVals() { return {} }
}
</script></body></html>`

const request = (method: string, headers: Record<string, string>) => fromOutside(method, new Headers(headers))

describe('fromOutside', () => {
  it('lets the canvas, the CLI and a link through', () => {
    expect(request('POST', { origin: 'http://localhost:4400', 'sec-fetch-site': 'same-origin' })).toBe(false)
    expect(request('POST', {})).toBe(false)
    expect(request('GET', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' })).toBe(false)
  })

  it('refuses a board and another website, a form that posts too', () => {
    expect(request('POST', { origin: 'null' })).toBe(true)
    expect(request('GET', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' })).toBe(true)
    expect(request('POST', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' })).toBe(true)
  })
})

describe('sharedHeaders', () => {
  const allowed = (referer?: string, key?: string) =>
    sharedHeaders(
      new Request(`http://localhost:4400/b/shared/a.js${key ? `?key=${key}` : ''}`, {
        headers: { host: 'localhost:4400', origin: 'null', ...(referer ? { referer } : {}) },
      }),
    )['Access-Control-Allow-Origin']

  it('gives a shared file to a board of this server and not to a frame of another website', () => {
    expect(allowed('http://localhost:4400/b/Cart')).toBe('null')
    expect(allowed('https://example.com/')).toBeUndefined()
    expect(allowed()).toBeUndefined()
    expect(allowed(undefined, boardKey())).toBe('null')
    expect(allowed(undefined, 'guess')).toBeUndefined()
  })
})

describe('board storage', () => {
  it('applies a change and ignores a message with another shape', () => {
    const change = parseChange({ area: 'local', op: 'set', key: '__proto__', value: '1' })
    expect(change && Object.keys(withChange({ a: '1' }, change))).toEqual(['a', '__proto__'])
    expect(parseChange({ area: 'other', op: 'clear' })).toBeNull()
    expect(parseChange({ area: 'local', op: 'set', key: 'a', value: {} })).toBeNull()
  })
})

describe('a hostile board', () => {
  const saved = process.env.IRSIM_DESIGN_DIR
  let dir = ''
  let base = ''
  let server: Server | undefined
  let browser: Browser | undefined
  const reached: string[] = []

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'board-access-'))
    process.env.IRSIM_DESIGN_DIR = dir
    mkdirSync(join(dir, 'shared', 'fonts'), { recursive: true })
    writeFileSync(join(dir, 'Hostile.html'), HOSTILE)
    writeFileSync(join(dir, 'shared', 'math.js'), 'export const two = 2')
    writeFileSync(join(dir, 'shared', 'data.json'), '{"ok":true}')
    writeFileSync(join(dir, 'shared', 'fonts.css'), "@font-face{font-family:'SharedFont';src:url('./fonts/shared.woff2') format('woff2')}")
    writeFileSync(join(dir, 'shared', 'fonts', 'shared.woff2'), 'not-a-real-font')
    writeFileSync(join(dir, 'shared', 'fonts', 'board.woff2'), 'not-a-real-font')

    const answer = async (url: URL, method: string, headers: Headers): Promise<Response> => {
      const { pathname } = url
      if (pathname === '/') {
        return new Response(
          `<title>canvas</title><script>localStorage.setItem('secret', 'mine')</script><iframe sandbox="${BOARD_FRAME.sandbox}" src="/b/Hostile"></iframe>`,
          { headers: { 'Content-Type': 'text/html' } },
        )
      }
      if (pathname.startsWith('/api/')) {
        if (fromOutside(method, headers)) return new Response('refused', { status: 403 })
        reached.push(`${method} ${pathname}`)
        return new Response('comments')
      }
      if (pathname.startsWith('/runtime/')) {
        return new Response(readFileSync(join(RUNTIME, pathname.slice('/runtime/'.length))), {
          headers: { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' },
        })
      }
      const incoming = new Request(url, { headers })
      if (pathname.startsWith('/b/shared/')) {
        return sharedRoute(incoming, { params: Promise.resolve({ path: pathname.slice('/b/shared/'.length).split('/') }) })
      }
      return boardRoute(incoming, { params: Promise.resolve({ board: pathname.slice('/b/'.length) }) })
    }
    const created = createServer((incoming, outgoing) => {
      const headers = new Headers(Object.entries(incoming.headers).map(([key, value]) => [key, String(value)] as [string, string]))
      void answer(new URL(incoming.url ?? '/', base), incoming.method ?? 'GET', headers).then(async (response) => {
        outgoing.writeHead(response.status, Object.fromEntries(response.headers))
        outgoing.end(Buffer.from(await response.arrayBuffer()))
      })
    })
    server = created
    await new Promise<void>((done) => created.listen(0, '127.0.0.1', () => done()))
    const address = created.address()
    if (!address || typeof address === 'string') throw new Error('the server has no port')
    base = `http://127.0.0.1:${address.port}`
  })

  afterAll(async () => {
    await browser?.close()
    await new Promise((done) => (server ? server.close(done) : done(null)))
    if (saved === undefined) delete process.env.IRSIM_DESIGN_DIR
    else process.env.IRSIM_DESIGN_DIR = saved
    rmSync(dir, { recursive: true, force: true })
  })

  const resultOf = async (page: Page, inFrame: boolean) => {
    await page.goto(inFrame ? base : `${base}/b/Hostile`)
    const target = inFrame ? page.frames()[1] : page.mainFrame()
    if (!target) throw new Error('the page has no board frame')
    const handle = await target.waitForFunction(() => (window as unknown as { result?: Record<string, unknown> }).result)
    await target.evaluate(() => document.fonts.ready)
    return handle.jsonValue()
  }

  it('gets nothing from the canvas, in a frame or in a tab, and keeps its own files and storage', async () => {
    const executablePath = findBrowser()
    if (!executablePath) return
    const { chromium } = await import('playwright-core')
    try {
      browser = await chromium.launch({ executablePath })
    } catch {
      return
    }
    for (const inFrame of [true, false]) {
      const page = await browser.newPage()
      const corsErrors: string[] = []
      const fontResponses: { url: string; allowOrigin: string | null }[] = []
      page.on('console', (message) => {
        if (message.type() === 'error' && message.text().includes('CORS') && message.text().includes('Access to font')) {
          corsErrors.push(message.text())
        }
      })
      page.on('response', (response) => {
        if (response.url().includes('/b/shared/fonts/')) {
          fontResponses.push({
            url: response.url(),
            allowOrigin: response.headers()['access-control-allow-origin'] ?? null,
          })
        }
      })
      const result = await resultOf(page, inFrame)
      expect(result).toEqual({
        page: 'refused',
        canvasStorage: 'refused',
        ownStorage: null,
        read: 'refused',
        write: 'opaque',
        otherBoard: 'refused',
        module: 2,
        json: true,
        cart: '2',
      })
      expect(corsErrors).toEqual([])
      expect(fontResponses.map((r) => new URL(r.url).pathname).sort()).toEqual([
        '/b/shared/fonts/board.woff2',
        '/b/shared/fonts/shared.woff2',
      ])
      expect(fontResponses.every((r) => r.allowOrigin === 'null')).toBe(true)
    }
    expect(reached).toEqual([])
  }, 30_000)
})
