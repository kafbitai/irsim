import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BOARD_POLICY } from '../src/lib/board-access'
import { createTab, inspectBoard, painted, withBrowser } from '../src/lib/board-check'
import { findBrowser } from '../src/lib/browser-path'
import { frameDocument } from '../src/lib/frame-document'

const RUNTIME_DIR = resolve(__dirname, '../public/runtime')

const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
}

const boardHtml = (body: string, script = ''): string =>
  '<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>T</title><script src="./support.js"></script></head>' +
  `<body><board><helmet><style>body{margin:0;background:#fff;font:14px sans-serif}</style></helmet>${body}</board>` +
  `<script type="text/x-board" data-props='{"$preview":{"width":320,"height":160}}'>${script}</script></body></html>`

const serve = async (sources: Record<string, string>) => {
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname.startsWith('/runtime/')) {
      const file = join(RUNTIME_DIR, url.pathname.slice('/runtime/'.length))
      res.writeHead(200, {
        'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
        'Access-Control-Allow-Origin': '*',
      })
      res.end(readFileSync(file))
      return
    }
    const name = /^\/b\/([A-Za-z][A-Za-z0-9]*)$/.exec(url.pathname)?.[1]
    const source = name && sources[name]
    if (!name || !source) {
      res.writeHead(404)
      res.end('not found')
      return
    }
    const isPlain = name.startsWith('Plain')
    const headers: Record<string, string> = { 'Content-Type': 'text/html; charset=utf-8' }
    if (!isPlain) headers['Content-Security-Policy'] = BOARD_POLICY
    if (name === 'PlainSet') headers['Set-Cookie'] = 'leaked=yes; Path=/'
    res.writeHead(200, headers)
    res.end(
      frameDocument(
        name,
        source,
        { boards: { [name]: source }, missing: [], shared: { css: '', modules: [] }, source: name },
        (board) => `${board}.html`,
        'reuse-test',
      ),
    )
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('server failed to bind')
  return {
    base: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((done) => server.close(() => done())),
  }
}

describe.skipIf(!findBrowser())('createTab reuse, isolation, recovery, and conditional wait', () => {
  let server: Awaited<ReturnType<typeof serve>>

  beforeAll(async () => {
    server = await serve({
      First: boardHtml(
        '<div>First</div>',
        `class Component extends BoardLogic {
          renderVals() {
            window.name = 'leaked-name'
            return {}
          }
        }`,
      ),
      CheckName: boardHtml(
        '<div>Check</div>',
        `class Component extends BoardLogic {
          renderVals() {
            if (window.name) throw new Error('window.name leaked: ' + window.name)
            return {}
          }
        }`,
      ),
      PlainSet: boardHtml(
        '<div>Set</div>',
        `class Component extends BoardLogic {
          renderVals() {
            window.name = 'leaked-name'
            localStorage.setItem('leaked', 'yes')
            sessionStorage.setItem('leaked', 'yes')
            document.cookie = 'clientLeaked=yes; path=/'
            return {}
          }
        }`,
      ),
      PlainCheck: boardHtml(
        '<div>Check</div>',
        `class Component extends BoardLogic {
          renderVals() {
            const leaked = []
            if (window.name) leaked.push('window.name=' + window.name)
            if (localStorage.getItem('leaked')) leaked.push('localStorage')
            if (sessionStorage.getItem('leaked')) leaked.push('sessionStorage')
            if (document.cookie.includes('leaked=yes')) leaked.push('setCookie')
            if (document.cookie.includes('clientLeaked=yes')) leaked.push('clientCookie')
            if (leaked.length > 0) throw new Error('state leaked: ' + leaked.join(', '))
            return {}
          }
        }`,
      ),
      Broken: boardHtml(
        '<div>Broken</div>',
        `throw new Error('intentional board failure')`,
      ),
      NavEscape: boardHtml(
        '<div>Escape</div>',
        `class Component extends BoardLogic {
          renderVals() {
            history.replaceState(null, '', '/b/OtherPlace')
            return {}
          }
        }`,
      ),
      HungRaf: boardHtml(
        '<div>HungRaf</div>',
        `class Component extends BoardLogic {
          renderVals() {
            window.requestAnimationFrame = () => 0
            return {}
          }
        }`,
      ),
      Clean: boardHtml('<div>Clean</div>'),
    })
  })

  afterAll(async () => {
    await server?.close()
  })

  it('reuses a single context across sandboxed boards and clears window.name', async () => {
    await withBrowser(async (browser) => {
      const before = browser.contexts().length
      const tab = createTab(browser)
      try {
        const first = await tab.inspect(server.base, { name: 'First', width: 320, height: 160 })
        expect(first.fatal).toBeUndefined()
        expect(first.problems).toEqual([])
        expect(first.png).toBeDefined()
        const afterFirst = browser.contexts().length
        expect(afterFirst).toBe(before + 1)

        const second = await tab.inspect(server.base, { name: 'CheckName', width: 400, height: 240 })
        expect(second.fatal).toBeUndefined()
        expect(second.problems).toEqual([])
        expect(second.png).toBeDefined()
        expect(browser.contexts().length).toBe(afterFirst)
      } finally {
        await tab.close()
      }
      expect(browser.contexts().length).toBe(before)
    })
  })

  it('clears localStorage, sessionStorage, cookies, and window.name between non-sandboxed boards', async () => {
    await withBrowser(async (browser) => {
      const before = browser.contexts().length
      const tab = createTab(browser)
      try {
        const first = await tab.inspect(server.base, { name: 'PlainSet', width: 320, height: 160 })
        expect(first.fatal).toBeUndefined()
        expect(first.problems).toEqual([])
        expect(browser.contexts().length).toBe(before + 1)

        const second = await tab.inspect(server.base, { name: 'PlainCheck', width: 320, height: 160 })
        expect(second.fatal).toBeUndefined()
        expect(second.problems).toEqual([])
        expect(browser.contexts().length).toBe(before + 1)
      } finally {
        await tab.close()
      }
      expect(browser.contexts().length).toBe(before)
    })
  })

  it('disposes the poisoned tab after a fatal board error or pathname change', async () => {
    await withBrowser(async (browser) => {
      const before = browser.contexts().length
      const tab = createTab(browser)
      try {
        const broken = await tab.inspect(server.base, { name: 'Broken', width: 320, height: 160 })
        expect(broken.fatal).toContain('intentional board failure')
        expect(browser.contexts().length).toBe(before)

        const escaped = await tab.inspect(server.base, { name: 'NavEscape', width: 320, height: 160 })
        expect(escaped.fatal).toBeUndefined()
        // Disposes even without pageChecks because pathname changed.
        expect(browser.contexts().length).toBe(before)

        const clean = await tab.inspect(server.base, { name: 'Clean', width: 320, height: 160 })
        expect(clean.fatal).toBeUndefined()
        expect(clean.png).toBeDefined()
        expect(browser.contexts().length).toBe(before + 1)
      } finally {
        await tab.close()
      }
      expect(browser.contexts().length).toBe(before)
    })
  })

  it('does not hang when a board overrides requestAnimationFrame', async () => {
    await withBrowser(async (browser) => {
      const started = performance.now()
      const result = await inspectBoard(browser, server.base, { name: 'HungRaf', width: 320, height: 160 })
      const elapsed = performance.now() - started
      expect(result.fatal).toBeUndefined()
      expect(result.png).toBeDefined()
      expect(elapsed).toBeLessThan(5_000)
    })
  })

  it('does not sleep settleTimeout on a static board and waits for a running finite animation', async () => {
    await withBrowser(async (browser) => {
      const context = await browser.newContext({ viewport: { width: 320, height: 160 } })
      try {
        const page = await context.newPage()
        await page.setContent('<div id="box">static</div>')
        const staticStart = performance.now()
        await page.evaluate(painted, { imagesTimeout: 2000, settleTimeout: 1500 })
        const staticMs = performance.now() - staticStart
        expect(staticMs).toBeLessThan(500)

        await page.setContent(
          '<style>@keyframes fade{from{opacity:0}to{opacity:1}}</style><div id="a" style="opacity:0">anim</div>',
        )
        await page.evaluate(() => {
          const el = document.getElementById('a')!
          el.style.animation = 'fade 120ms linear forwards'
        })
        await page.evaluate(painted, { imagesTimeout: 2000, settleTimeout: 1500 })
        const opacity = await page.evaluate(() => getComputedStyle(document.getElementById('a')!).opacity)
        expect(opacity).toBe('1')
      } finally {
        await context.close()
      }
    })
  })
})
