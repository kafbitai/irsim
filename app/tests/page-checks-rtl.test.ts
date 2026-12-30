import { createServer, type Server } from 'node:http'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BOARD_POLICY } from '../src/lib/board-access'
import { checkBoards } from '../src/lib/board-check'
import { resolveDesignRules } from '../src/lib/design-rules.mjs'
import { frameDocument } from '../src/lib/frame-document'
import { lintDesign } from '../src/lib/lint-design.mjs'
import { pageCheckConfigFrom } from '../src/lib/page-checks'

const RTL_DIR = resolve(__dirname, 'fixtures/rtl')
const RUNTIME_DIR = resolve(__dirname, '../public/runtime')

const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
}

const serveBoards = async (
  sourceOf: (name: string) => string | undefined,
): Promise<{ base: string; close: () => Promise<void> }> => {
  const boards: Server = createServer((req, res) => {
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
    const source = name && sourceOf(name)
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
        {
          boards: { [name]: source },
          missing: [],
          shared: { css: '', modules: [] },
          source: name,
        },
        (board) => `${board}.html`,
        'test-key',
      ),
    )
  })
  await new Promise<void>((done) => boards.listen(0, '127.0.0.1', () => done()))
  const address = boards.address()
  if (!address || typeof address === 'string') throw new Error('server failed to bind')
  return {
    base: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((done) => boards.close(() => done())),
  }
}

const rtlSideFindings = (file: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'irsim-rtl-lint-'))
  try {
    const name = file.replace(/\.html$/, '')
    writeFileSync(join(dir, file), readFileSync(join(RTL_DIR, file), 'utf8'))
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
        pages: [{ id: 'p', title: 'P', boards: [{ name, title: name, x: 0, y: 0, width: 640, height: 480 }] }],
      }),
    )
    return lintDesign(dir).problems.filter((p) => p.rule === 'rtl-side')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const rtlTextFindings = (warnings: string[] | undefined) =>
  (warnings ?? []).filter((line) => line.startsWith('rtl-text:'))

describe('rtl-side lint check', () => {
  it('defaults to warning in design-rules', () => {
    const dir = mkdtempSync(join(tmpdir(), 'irsim-rtl-rules-'))
    try {
      const resolved = resolveDesignRules(dir)
      expect(resolved.checks['rtl-side']?.level).toBe('warning')
      expect(resolved.checks['rtl-text']?.level).toBe('warning')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('flags physical left/right CSS and Tailwind classes on RtlMistakes', () => {
    const hits = rtlSideFindings('RtlMistakes.html')
    expect(hits).toHaveLength(1)
    expect(hits[0]?.severity).toBe('warning')
    expect(hits[0]?.message).toContain('margin-left: 16px')
    expect(hits[0]?.message).toContain('padding-right: 12px')
    expect(hits[0]?.message).toContain('border-left: 3px solid #2563eb')
    expect(hits[0]?.message).toContain('left: 8px')
    expect(hits[0]?.message).toContain('and 3 more')
  })

  it('flags physical Tailwind classes and text-align on RTL boards', () => {
    const dir = mkdtempSync(join(tmpdir(), 'irsim-rtl-tw-'))
    try {
      writeFileSync(
        join(dir, 'TwRtl.html'),
        `<!doctype html><html lang="ar" dir="rtl"><head><title>TW</title></head>` +
          `<body><board><div class="ml-4 pr-2 text-left text-right">مرحبا</div></board>` +
          `<script type="text/x-board" data-props='{"$preview":{"width":400,"height":200}}'></script></body></html>`,
      )
      writeFileSync(
        join(dir, 'canvas.json'),
        JSON.stringify({
          version: 1,
          overrides: { colors: {}, radius: {}, type: {} },
          bindings: {},
          pages: [{ id: 'p', title: 'P', boards: [{ name: 'TwRtl', title: 'TW', x: 0, y: 0, width: 400, height: 200 }] }],
        }),
      )
      const hits = lintDesign(dir).problems.filter((p) => p.rule === 'rtl-side')
      expect(hits).toHaveLength(1)
      expect(hits[0]?.message).toContain('ml-4 (use ms-4)')
      expect(hits[0]?.message).toContain('pr-2 (use pe-2)')
      expect(hits[0]?.message).toContain('text-left (use text-start)')
      expect(hits[0]?.message).toContain('text-right (use text-end)')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('stays quiet on RtlQuiet (centered, symmetric, ltr, code, pre, map, svg, data-rtl-keep)', () => {
    expect(rtlSideFindings('RtlQuiet.html')).toEqual([])
  })

  it('stays quiet on an English-primary board with a single Arabic label', () => {
    expect(rtlSideFindings('EnglishWithArabicSample.html')).toEqual([])
  })

  it('supports exceptions and disabling via rules.json', () => {
    const dir = mkdtempSync(join(tmpdir(), 'irsim-rtl-off-'))
    try {
      writeFileSync(join(dir, 'RtlMistakes.html'), readFileSync(join(RTL_DIR, 'RtlMistakes.html'), 'utf8'))
      writeFileSync(
        join(dir, 'canvas.json'),
        JSON.stringify({
          version: 1,
          overrides: { colors: {}, radius: {}, type: {} },
          bindings: {},
          pages: [{ id: 'p', title: 'P', boards: [{ name: 'RtlMistakes', title: 'RTL', x: 0, y: 0, width: 640, height: 480 }] }],
        }),
      )
      writeFileSync(
        join(dir, 'rules.json'),
        JSON.stringify({
          exceptions: [{ check: 'rtl-side', board: 'RtlMistakes', match: 'margin-left', reason: 'Legacy layout' }],
        }),
      )
      expect(lintDesign(dir).problems.filter((p) => p.rule === 'rtl-side')).toEqual([])

      writeFileSync(join(dir, 'rules.json'), JSON.stringify({ checks: { 'rtl-side': 'off' } }))
      expect(lintDesign(dir).problems.filter((p) => p.rule === 'rtl-side')).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('stays quiet for ltr:/rtl: Tailwind variants, zero resets, and .leaflet-container CSS rules', () => {
    const dir = mkdtempSync(join(tmpdir(), 'irsim-rtl-quiet-'))
    try {
      writeFileSync(
        join(dir, 'QuietVariants.html'),
        `<!doctype html><html lang="ar" dir="rtl"><head><title>Quiet</title></head>` +
          `<body><board><style>.leaflet-container { left: 10px; text-align: left; }</style>` +
          `<div class="ltr:ml-4 ltr:text-left sm:ltr:pl-2 rtl:text-right ml-0 pr-0">مرحبا بكم</div></board>` +
          `<script type="text/x-board" data-props='{"$preview":{"width":400,"height":200}}'></script></body></html>`,
      )
      writeFileSync(
        join(dir, 'canvas.json'),
        JSON.stringify({
          version: 1,
          overrides: { colors: {}, radius: {}, type: {} },
          bindings: {},
          pages: [{ id: 'p', title: 'P', boards: [{ name: 'QuietVariants', title: 'Quiet', x: 0, y: 0, width: 400, height: 200 }] }],
        }),
      )
      expect(lintDesign(dir).problems.filter((p) => p.rule === 'rtl-side')).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('rtl-text page check', () => {
  let server: { base: string; close: () => Promise<void> }
  const boards = new Map<string, string>()

  beforeAll(async () => {
    for (const file of ['RtlMistakes.html', 'RtlMissingDir.html', 'RtlQuiet.html', 'EnglishWithArabicSample.html']) {
      boards.set(file.replace(/\.html$/, ''), readFileSync(join(RTL_DIR, file), 'utf8'))
    }
    boards.set(
      'RtlPersian',
      `<!doctype html><html lang="fa-IR" dir="rtl"><head><title>Persian</title><script src="./support.js"></script></head>` +
        `<body><board><p>به داشبورد مدیریت خوش آمدید و سفارش‌ها را بررسی کنید.</p></board>` +
        `<script type="text/x-board" data-props='{"$preview":{"width":640,"height":480}}'></script></body></html>`,
    )
    boards.set(
      'RtlUrdu',
      `<!doctype html><html lang="ur-PK" dir="rtl"><head><title>Urdu</title><script src="./support.js"></script></head>` +
        `<body><board><p>ڈیش بورڈ میں خوش آمدید اور نئے پیغامات یہاں دیکھیں۔</p></board>` +
        `<script type="text/x-board" data-props='{"$preview":{"width":640,"height":480}}'></script></body></html>`,
    )
    boards.set(
      'RtlStyleFirst',
      `<!doctype html><html><head><title>Style first</title><script src="./support.js"></script></head>` +
        `<body><board><style>body{margin:0;background:#fff;color:#111;font-family:sans-serif}</style>` +
        `<div dir="rtl" lang="ar"><p>مرحبا بكم في لوحة التحكم الجديدة للمتابعة اليومية.</p></div></board>` +
        `<script type="text/x-board" data-props='{"$preview":{"width":640,"height":480}}'></script></body></html>`,
    )
    boards.set(
      'RtlXdc',
      `<!doctype html><html><head><title>Xdc</title><script src="./support.js"></script></head>` +
        `<body><x-dc dir="rtl" lang="ar"><p>مرحبا بكم في لوحة التحكم الجديدة للمتابعة اليومية.</p></x-dc>` +
        `<script type="text/x-board" data-props='{"$preview":{"width":640,"height":480}}'></script></body></html>`,
    )
    server = await serveBoards((name) => boards.get(name))
  })

  afterAll(async () => {
    await server?.close()
  })

  it('catches positive letter-spacing and left-aligned Arabic text on RtlMistakes', async () => {
    const [res] = await checkBoards(
      server.base,
      [{ name: 'RtlMistakes', width: 640, height: 480 }],
      pageCheckConfigFrom(resolveDesignRules(RTL_DIR)),
    )
    const hits = rtlTextFindings(res?.warnings)
    expect(hits.some((h) => h.includes('letter-spacing'))).toBe(true)
    expect(hits.some((h) => h.includes('left-aligned'))).toBe(true)
  }, 30_000)

  it('catches missing dir="rtl" and lang="ar" on an Arabic-primary board', async () => {
    const [res] = await checkBoards(
      server.base,
      [{ name: 'RtlMissingDir', width: 640, height: 480 }],
      pageCheckConfigFrom(resolveDesignRules(RTL_DIR)),
    )
    const hits = rtlTextFindings(res?.warnings)
    expect(hits.some((h) => h.includes('missing dir="rtl"'))).toBe(true)
    expect(hits.some((h) => h.includes('lang="en"') && h.includes('lang="ar"'))).toBe(true)
  }, 30_000)

  it('stays quiet on RtlQuiet and EnglishWithArabicSample', async () => {
    const results = await checkBoards(
      server.base,
      [
        { name: 'RtlQuiet', width: 640, height: 480 },
        { name: 'EnglishWithArabicSample', width: 640, height: 480 },
      ],
      pageCheckConfigFrom(resolveDesignRules(RTL_DIR)),
    )
    expect(rtlTextFindings(results[0]?.warnings)).toEqual([])
    expect(rtlTextFindings(results[1]?.warnings)).toEqual([])
  }, 30_000)

  it('accepts Persian (fa-IR), Urdu (ur-PK), style-first <board>, and <x-dc dir="rtl" lang="ar">', async () => {
    const results = await checkBoards(
      server.base,
      [
        { name: 'RtlPersian', width: 640, height: 480 },
        { name: 'RtlUrdu', width: 640, height: 480 },
        { name: 'RtlStyleFirst', width: 640, height: 480 },
        { name: 'RtlXdc', width: 640, height: 480 },
      ],
      pageCheckConfigFrom(resolveDesignRules(RTL_DIR)),
    )
    for (const res of results) {
      expect(rtlTextFindings(res?.warnings), res?.board).toEqual([])
    }
  }, 30_000)
})
