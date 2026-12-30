import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BOARD_POLICY } from '../src/lib/board-access'
import { createTab, painted, withBrowser } from '../src/lib/board-check'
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
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': BOARD_POLICY,
    })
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
          connected() {
            window.name = 'leaked-name'
            try { localStorage.setItem('leaked', 'yes'); sessionStorage.setItem('leaked', 'yes') } catch {}
            document.cookie = 'leaked=yes; path=/'
          }
          renderVals() { return {} }
        }`,
      ),
      CheckLeak: boardHtml(
        '<div>Check</div>',
        `class Component extends BoardLogic {
          connected() {
            let ls = null, ss = null
            try { ls = localStorage.getItem('leaked'); ss = sessionStorage.getItem('leaked') } catch {}
            if (window.name || ls || ss || document.cookie.includes('leaked=yes')) {
              throw new Error('state leaked across boards')
            }
          }
          renderVals() { return {} }
        }`,
      ),
      Broken: boardHtml(
        '<div>Broken</div>',
        `throw new Error('intentional board failure')`,
      ),
      Clean: boardHtml('<div>Clean</div>'),
    })
  })

  afterAll(async () => {
    await server?.close()
  })

  it('reuses a single context across healthy boards and clears storage, cookies, and window.name', async () => {
    await withBrowser(async (browser) => {
      const before = browser.contexts().length
      const tab = createTab(browser)
      try {
        const first = await tab.inspect(server.base, { name: 'First', width: 320, height: 160 })
        expect(first.fatal).toBeUndefined()
        expect(first.png).toBeDefined()
        const afterFirst = browser.contexts().length
        expect(afterFirst).toBe(before + 1)

        const second = await tab.inspect(server.base, { name: 'CheckLeak', width: 400, height: 240 })
        expect(second.fatal).toBeUndefined()
        expect(second.problems).toEqual([])
        expect(second.png).toBeDefined()
        // Same context was reused instead of creating a new one.
        expect(browser.contexts().length).toBe(afterFirst)
      } finally {
        await tab.close()
      }
      expect(browser.contexts().length).toBe(before)
    })
  })

  it('disposes the poisoned tab after a fatal board error and recovers cleanly for the next board', async () => {
    await withBrowser(async (browser) => {
      const before = browser.contexts().length
      const tab = createTab(browser)
      try {
        const broken = await tab.inspect(server.base, { name: 'Broken', width: 320, height: 160 })
        expect(broken.fatal).toContain('intentional board failure')
        // Poisoned context was disposed immediately.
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

  it('does not sleep 300 ms on a static board and waits briefly for a running finite animation', async () => {
    await withBrowser(async (browser) => {
      const context = await browser.newContext({ viewport: { width: 320, height: 160 } })
      try {
        const page = await context.newPage()
        await page.setContent('<div id="box">static</div>')
        const staticStart = performance.now()
        await page.evaluate(painted, { imagesTimeout: 2000, settleTimeout: 300 })
        const staticMs = performance.now() - staticStart
        expect(staticMs).toBeLessThan(200)

        await page.setContent(
          '<style>@keyframes fade{from{opacity:0}to{opacity:1}}#a{animation:fade 180ms linear forwards}</style><div id="a">anim</div>',
        )
        const animStart = performance.now()
        await page.evaluate(painted, { imagesTimeout: 2000, settleTimeout: 300 })
        const animMs = performance.now() - animStart
        expect(animMs).toBeGreaterThanOrEqual(80)
      } finally {
        await context.close()
      }
    })
  })
})
