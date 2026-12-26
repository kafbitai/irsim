import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkBoards, summarize } from '../src/lib/board-check'
import { resolveDesignRules } from '../src/lib/design-rules.mjs'
import { frameDocument } from '../src/lib/frame-document'
import {
  groupPageFindings,
  pageCheckConfigFrom,
  resolvePageFindings,
  splitFindingsByLevel,
  type PageCheckFinding,
} from '../src/lib/page-checks'

const FIXTURE_DIR = resolve(__dirname, 'fixtures/design-checks')
const RUNTIME_DIR = resolve(__dirname, '../public/runtime')

const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
}

let server: Server
let base = ''

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname.startsWith('/runtime/')) {
      const file = join(RUNTIME_DIR, url.pathname.slice('/runtime/'.length))
      try {
        const body = readFileSync(file)
        res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' })
        res.end(body)
        return
      } catch {
        res.writeHead(404)
        res.end('not found')
        return
      }
    }
    const match = /^\/b\/([A-Za-z][A-Za-z0-9]*)$/.exec(url.pathname)
    if (match?.[1]) {
      const name = match[1]
      const file = join(FIXTURE_DIR, `${name}.html`)
      try {
        const source = readFileSync(file, 'utf8')
        const theme = url.searchParams.get('theme')
        const props = theme === 'light' || theme === 'dark' ? { theme } : undefined
        const html = frameDocument(
          name,
          source,
          { boards: { [name]: source }, missing: [], shared: { css: '', modules: [] }, source: name, props },
          (board) => `${board}.html`,
          'test-key',
        )
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(html)
        return
      } catch {
        res.writeHead(404)
        res.end('board not found')
        return
      }
    }
    res.writeHead(404)
    res.end('not found')
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', () => resolveListen()))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('server failed to bind')
  base = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
})

describe('page-checks helpers', () => {
  it('resolves levels, downgrades dimmed areas to note, and applies exceptions', () => {
    const config = pageCheckConfigFrom(resolveDesignRules(FIXTURE_DIR))
    config.levels['text-contrast'] = 'error'
    config.exceptions = [
      { check: 'control-name', board: 'EnglishMistakes', match: 'button', reason: 'Allowed for test' },
    ]
    const raw: PageCheckFinding[] = [
      {
        check: 'text-contrast',
        level: 'warning',
        board: 'EnglishMistakes',
        message: 'text "x" is 2.00:1 on #fff, needs 4.5:1',
        fix: 'raise contrast',
      },
      {
        check: 'disabled-not-marked',
        level: 'warning',
        board: 'EnglishMistakes',
        kind: 'area',
        message: 'dimmed area "Resolved" has low contrast',
        fix: 'keep intentional',
      },
      {
        check: 'disabled-not-marked',
        level: 'warning',
        board: 'EnglishMistakes',
        kind: 'control',
        message: 'control "Save" is dimmed',
        fix: 'add disabled',
      },
      {
        check: 'control-name',
        level: 'warning',
        board: 'EnglishMistakes',
        message: '<button> has no accessible name',
        fix: 'add label',
      },
    ]
    const resolved = resolvePageFindings(raw, config)
    expect(resolved.map((f) => [f.check, f.level])).toEqual([
      ['text-contrast', 'error'],
      ['disabled-not-marked', 'note'],
      ['disabled-not-marked', 'warning'],
    ])
    const split = splitFindingsByLevel(resolved, 3)
    expect(split.errors).toHaveLength(1)
    expect(split.warnings).toHaveLength(1)
    expect(split.notes).toHaveLength(2)
    expect(split.notes[1]).toContain('3 texts on a picture or gradient not measured')
  })

  it('groups repeated findings by source and keeps ok true for notes only', () => {
    const grouped = groupPageFindings([
      {
        check: 'text-contrast',
        level: 'warning',
        board: 'A',
        source: 'Chip:12',
        message: 'text is 3.00:1',
        fix: 'fix',
      },
      {
        check: 'text-contrast',
        level: 'warning',
        board: 'B',
        source: 'Chip:12',
        message: 'text is 3.00:1',
        fix: 'fix',
      },
    ])
    expect(grouped).toHaveLength(1)
    expect(grouped[0]?.boards).toEqual(['A', 'B'])

    const noteOnly = summarize(
      'Clean',
      {
        problems: [],
        consoleErrors: [],
        pageErrors: [],
        failedRequests: [],
        empty: false,
        layout: [],
        findings: [
          {
            check: 'disabled-not-marked',
            level: 'note',
            board: 'Clean',
            message: 'dimmed area',
            fix: 'ok',
          },
        ],
      },
      10,
    )
    expect(noteOnly.ok).toBe(true)
    expect(noteOnly.notes).toHaveLength(1)
  })
})

describe('page-checks in Chromium', () => {
  const defaultConfig = () => pageCheckConfigFrom(resolveDesignRules(FIXTURE_DIR))

  it('passes CleanBoard with no errors or warnings', async () => {
    const [result] = await checkBoards(base, [{ name: 'CleanBoard', width: 640, height: 400 }], defaultConfig())
    expect(result?.errors).toEqual([])
    expect(result?.warnings).toEqual([])
    expect(result?.ok).toBe(true)
  }, 30_000)

  it('catches all 7 planted mistakes in EnglishMistakes and reports not-measured contrast', async () => {
    const [result] = await checkBoards(
      base,
      [{ name: 'EnglishMistakes', width: 640, height: 480 }],
      defaultConfig(),
    )
    expect(result?.ok).toBe(false)
    const warnings = result?.warnings ?? []
    expect(warnings.some((w) => w.startsWith('text-contrast:'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('disabled-not-marked:'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('control-name:'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('tap-size:'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('focus-visible:'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('text-cut:'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('font-count:'))).toBe(true)
    const notes = result?.notes ?? []
    expect(notes.some((n) => n.startsWith('disabled-not-marked:') && n.includes('dimmed area'))).toBe(true)
    expect(notes.some((n) => n.includes('not measured'))).toBe(true)
  }, 30_000)

  it('catches planted mistakes in ArabicMistakes (RTL)', async () => {
    const [result] = await checkBoards(
      base,
      [{ name: 'ArabicMistakes', width: 640, height: 480 }],
      defaultConfig(),
    )
    expect(result?.ok).toBe(false)
    const warnings = result?.warnings ?? []
    expect(warnings.some((w) => w.startsWith('text-contrast:'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('disabled-not-marked:'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('control-name:'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('tap-size:'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('text-cut:'))).toBe(true)
  }, 30_000)

  it('checks ThemedMistake in both light and dark themes', async () => {
    const [result] = await checkBoards(
      base,
      [{ name: 'ThemedMistake', width: 640, height: 320, themes: ['light', 'dark'] }],
      defaultConfig(),
    )
    expect(result?.ok).toBe(false)
    expect(result?.warnings.some((w) => w.startsWith('text-contrast:') && w.includes('[dark]'))).toBe(true)
    expect(result?.warnings.some((w) => w.startsWith('text-contrast:') && w.includes('[light]'))).toBe(false)
  }, 30_000)

  it('skips tap targets covered by another layer in CoveredTarget', async () => {
    const [result] = await checkBoards(
      base,
      [{ name: 'CoveredTarget', width: 640, height: 320 }],
      defaultConfig(),
    )
    expect(result?.warnings.filter((w) => w.startsWith('tap-size:'))).toEqual([])
    expect(result?.ok).toBe(true)
  }, 30_000)

  it('captures the screenshot before focus-visible mutates focus styles', async () => {
    const { chromium } = await import('playwright-core')
    const { findBrowser } = await import('../src/lib/browser-path')
    const { inspectBoard } = await import('../src/lib/board-check')
    const { createServer: createHttp } = await import('node:http')
    const sharp = (await import('sharp')).default
    const temp = createHttp((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname.startsWith('/runtime/')) {
        const file = join(RUNTIME_DIR, url.pathname.slice('/runtime/'.length))
        res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' })
        res.end(readFileSync(file))
        return
      }
      const boardHtml =
        '<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8" /><title>FocusShot</title><script src="./support.js"></script></head>' +
        '<body><board><style>body{margin:0;background:#ffffff}</style><button id="b" type="button" style="padding:12px">Focus me</button>' +
        '<script>document.getElementById("b")?.addEventListener("focus",()=>{document.body.style.background="#ff0000"})</script></board>' +
        '<script type="text/x-board" data-props=\'{"$preview":{"width":200,"height":120}}\'></script></body></html>'
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(
        frameDocument(
          'FocusShot',
          boardHtml,
          { boards: { FocusShot: boardHtml }, missing: [], shared: { css: '', modules: [] }, source: 'FocusShot' },
          (board) => `${board}.html`,
          'test-key',
        ),
      )
    })
    await new Promise<void>((r) => temp.listen(0, '127.0.0.1', () => r()))
    const addr = temp.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const browser = await chromium.launch({ executablePath: findBrowser() })
    try {
      const inspection = await inspectBoard(
        browser,
        `http://127.0.0.1:${port}`,
        { name: 'FocusShot', width: 200, height: 120 },
        undefined,
        { pageChecks: defaultConfig() },
      )
      expect(inspection.png).toBeDefined()
      const { data, info } = await sharp(inspection.png!).raw().toBuffer({ resolveWithObject: true })
      const corner = (info.width * (info.height - 2) + (info.width - 2)) * info.channels
      expect(data[corner]).toBeGreaterThan(240)
      expect(data[corner + 1]).toBeGreaterThan(240)
      expect(data[corner + 2]).toBeGreaterThan(240)
    } finally {
      await browser.close()
      await new Promise<void>((r) => temp.close(() => r()))
    }
  }, 30_000)

  it('merges runtime errors from the second theme and counts unparseable Arabic colors', async () => {
    const { chromium } = await import('playwright-core')
    const { findBrowser } = await import('../src/lib/browser-path')
    const { runPageChecks } = await import('../src/lib/page-checks')
    const { createServer: createHttp } = await import('node:http')
    const temp = createHttp((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname.startsWith('/runtime/')) {
        const file = join(RUNTIME_DIR, url.pathname.slice('/runtime/'.length))
        res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' })
        res.end(readFileSync(file))
        return
      }
      const theme = url.searchParams.get('theme')
      const boardHtml =
        '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8" /><title>DarkErr</title><script src="./support.js"></script></head>' +
        '<body><board><style>body{margin:0;background:#fff}</style>' +
        '<p style="color:oklch(0.85 0 0);font-size:14px">نص غير مقاس</p>' +
        '<div style="opacity:0.5;background:#000;color:#fff;padding:8px">نص شفاف على خلفية سوداء</div>' +
        '</board><script type="text/x-board" data-props=\'{"theme":{"editor":"enum","options":["light","dark"],"default":"light"},"$preview":{"width":320,"height":160}}\'>' +
        `class Component extends BoardLogic { renderVals() { if ('${theme}' === 'dark') console.error('dark boom'); return {} } }</script></body></html>`
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(
        frameDocument(
          'DarkErr',
          boardHtml,
          { boards: { DarkErr: boardHtml }, missing: [], shared: { css: '', modules: [] }, source: 'DarkErr', props: theme === 'dark' || theme === 'light' ? { theme } : undefined },
          (board) => `${board}.html`,
          'test-key',
        ),
      )
    })
    await new Promise<void>((r) => temp.listen(0, '127.0.0.1', () => r()))
    const addr = temp.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const browser = await chromium.launch({ executablePath: findBrowser() })
    try {
      const [result] = await checkBoards(
        `http://127.0.0.1:${port}`,
        [{ name: 'DarkErr', width: 320, height: 160, themes: ['light', 'dark'] }],
        defaultConfig(),
      )
      expect(result?.errors.some((e) => e.includes('dark boom'))).toBe(true)

      const ctx = await browser.newContext({ viewport: { width: 320, height: 160 } })
      const page = await ctx.newPage()
      await page.setContent(
        '<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#fff">' +
          '<p style="color:oklch(0.85 0 0);font-size:14px">نص فاتح جداً</p>' +
          '<div style="opacity:0.5;background:#000;color:#fff;padding:8px">نص شفاف على خلفية</div>' +
          '</body></html>',
      )
      const out = await runPageChecks(page, 'ArEdge', defaultConfig(), {})
      expect(out.notMeasuredContrast).toBeGreaterThanOrEqual(1)
      expect(out.findings.some((f) => f.check === 'disabled-not-marked' && f.message.includes('on #808080'))).toBe(true)
      await ctx.close()
    } finally {
      await browser.close()
      await new Promise<void>((r) => temp.close(() => r()))
    }
  }, 30_000)
})
