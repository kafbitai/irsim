import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BOARD_POLICY } from '../src/lib/board-access'
import { checkBoards } from '../src/lib/board-check'
import { resolveDesignRules } from '../src/lib/design-rules.mjs'
import { frameDocument } from '../src/lib/frame-document'
import { pageCheckConfigFrom } from '../src/lib/page-checks'

const REVIEW_DIR = resolve(__dirname, 'fixtures/design-review')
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
    const theme = url.searchParams.get('theme')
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
          props: theme === 'light' || theme === 'dark' ? { theme } : undefined,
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

const wrapBoard = (
  body: string,
  opts: {
    width?: number
    height?: number
    dir?: 'ltr' | 'rtl'
    lang?: string
    css?: string
  } = {},
): string => {
  const width = opts.width ?? 360
  const height = opts.height ?? 200
  const dir = opts.dir ?? 'ltr'
  const lang = opts.lang ?? (dir === 'rtl' ? 'ar' : 'en')
  return (
    `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><title>Sample</title><script src="./support.js"></script></head>` +
    `<body><board><helmet><style>` +
    `*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font:14px/20px sans-serif}` +
    `.dark{background:#111;color:#eee}` +
    `${opts.css ?? ''}` +
    `</style></helmet>` +
    `<div dir="${dir}" lang="${lang}" class="{{themeClass}}" style="width:${width}px;min-height:${height}px">${body}</div>` +
    `</board>` +
    `<script type="text/x-board" data-props='{"theme":{"editor":"enum","default":"light","options":["light","dark"]},"$preview":{"width":${width},"height":${height}}}'>` +
    `class Component extends BoardLogic { renderVals() { return { themeClass: this.props.theme === 'dark' ? 'dark' : '' } } }` +
    `</script></body></html>`
  )
}

const codeOf = (line: string): string => line.split(':')[0] ?? ''
const filterLines = (lines: string[] | undefined, code: string): string[] =>
  (lines ?? []).filter((line) => codeOf(line) === code)

const defaultConfig = () => pageCheckConfigFrom(resolveDesignRules(REVIEW_DIR))

describe('phone page checks', () => {
  let server: { base: string; close: () => Promise<void> }
  const boards = new Map<string, string>()

  beforeAll(async () => {
    const fixtureNames = [
      'SidewaysScrollBadEn',
      'SidewaysScrollGoodEn',
      'SidewaysScrollBadAr',
      'SidewaysScrollGoodAr',
      'WrappedLabelBadEn',
      'WrappedLabelGoodEn',
      'WrappedLabelBadAr',
      'WrappedLabelGoodAr',
      'CoveredContentBadEn',
      'CoveredContentGoodEn',
      'CoveredContentBadAr',
      'CoveredContentGoodAr',
      'TightTargetsBadEn',
      'TightTargetsGoodEn',
      'TightTargetsBadAr',
      'TightTargetsGoodAr',
      'TinyTextBadEn',
      'TinyTextGoodEn',
      'TinyTextBadAr',
      'TinyTextGoodAr',
      'CrushedTabBarEn',
      'CrushedTabBarAr',
      'PhoneTableBadEn',
      'PhoneTableGoodCompactEn',
      'PhoneTableGoodLabelledEn',
    ]
    for (const name of fixtureNames) {
      boards.set(name, readFileSync(join(REVIEW_DIR, `${name}.html`), 'utf8'))
    }
    server = await serveBoards((name) => boards.get(name))
  })

  afterAll(async () => {
    await server?.close()
  })

  const check = async (name: string, width: number, height: number, themes: Array<'light' | 'dark'> = ['light', 'dark']) => {
    const [result] = await checkBoards(server.base, [{ name, width, height, themes }], defaultConfig())
    if (!result) throw new Error(`no result for ${name}`)
    return result
  }

  it('reports sideways-scroll on uncontained wide content and ignores marked scrollers', async () => {
    for (const name of ['SidewaysScrollBadEn', 'SidewaysScrollBadAr']) {
      const res = await check(name, 360, 200)
      const hits = filterLines(res.warnings, 'sideways-scroll')
      expect(hits.map(codeOf), name).toEqual(['sideways-scroll', 'sideways-scroll'])
      expect(hits[0]).toContain('[light]')
      expect(hits[0]).toContain('fix:')
    }
    for (const name of ['SidewaysScrollGoodEn', 'SidewaysScrollGoodAr']) {
      const res = await check(name, 360, 200)
      expect(filterLines(res.warnings, 'sideways-scroll'), name).toEqual([])
    }
  }, 30_000)

  it('reports wrapped-label on wrapping 1-3 word labels and stays quiet on single-line labels', async () => {
    for (const name of ['WrappedLabelBadEn', 'WrappedLabelBadAr']) {
      const res = await check(name, 360, 200)
      const hits = filterLines(res.warnings, 'wrapped-label')
      expect(hits.length, name).toBeGreaterThanOrEqual(2)
      expect(hits[0]).toContain('fix:')
    }
    for (const name of ['WrappedLabelGoodEn', 'WrappedLabelGoodAr']) {
      const res = await check(name, 360, 200)
      expect(filterLines(res.warnings, 'wrapped-label'), name).toEqual([])
    }
  }, 30_000)

  it('does not duplicate crushed-bar findings as wrapped-label', async () => {
    for (const name of ['CrushedTabBarEn', 'CrushedTabBarAr']) {
      const res = await check(name, 360, 180)
      expect(filterLines(res.warnings, 'crushed-bar').length, name).toBeGreaterThan(0)
      expect(filterLines(res.warnings, 'wrapped-label'), name).toEqual([])
    }
  }, 30_000)

  it('reports input-zoom on phone fields under 16 px and ignores larger fields and wide boards', async () => {
    const field = (size: number) => `<input aria-label="Email" style="font-size:${size}px">`
    boards.set('InputZoomBad', wrapBoard(field(14)))
    boards.set('InputZoomEditable', wrapBoard(`<div contenteditable="" aria-label="Note" style="font-size:14px">Note</div>`))
    const editable = await check('InputZoomEditable', 360, 200, ['light'])
    expect(filterLines(editable.warnings, 'input-zoom')).toHaveLength(1)
    boards.set('InputZoomGood', wrapBoard(field(16)))
    boards.set('InputZoomWide', wrapBoard(field(14), { width: 640 }))

    const bad = await check('InputZoomBad', 360, 200, ['light'])
    const hits = filterLines(bad.warnings, 'input-zoom')
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain('14 px')

    expect(filterLines((await check('InputZoomGood', 360, 200, ['light'])).warnings, 'input-zoom')).toEqual([])
    expect(filterLines((await check('InputZoomWide', 640, 200, ['light'])).warnings, 'input-zoom')).toEqual([])
  }, 30_000)

  it('reports covered-content when a fixed bar covers content at scroll end or start', async () => {
    for (const name of ['CoveredContentBadEn', 'CoveredContentBadAr']) {
      const res = await check(name, 360, 240)
      const hits = filterLines(res.warnings, 'covered-content')
      expect(hits.map(codeOf), name).toEqual(['covered-content', 'covered-content'])
      expect(hits[0]).toContain('padding-bottom')
    }
    for (const name of ['CoveredContentGoodEn', 'CoveredContentGoodAr']) {
      const res = await check(name, 360, 240)
      expect(filterLines(res.warnings, 'covered-content'), name).toEqual([])
    }

    boards.set(
      'CoveredTopBad',
      wrapBoard(
        `<div style="position:fixed;top:0;left:0;right:0;height:52px;background:#eee">Top bar</div>` +
          `<div style="padding:8px 16px"><p>First line under bar</p><p>Second</p><p>Third</p></div>`,
        { width: 360, height: 240 },
      ),
    )
    const topRes = await check('CoveredTopBad', 360, 240, ['light'])
    expect(filterLines(topRes.warnings, 'covered-content').length).toBe(1)
    expect(filterLines(topRes.warnings, 'covered-content')[0]).toContain('padding-top')

    const shellRows = Array.from(
      { length: 8 },
      (_, i) => `<div style="height:52px;padding:14px 16px">Row ${i + 1}</div>`,
    ).join('')
    boards.set(
      'CoveredShellFixedBad',
      wrapBoard(
        `<div style="height:240px;display:flex;flex-direction:column">` +
          `<main style="flex:1;overflow-y:auto">${shellRows}</main>` +
          `<div style="position:fixed;left:0;right:0;bottom:0;height:56px;background:#fff">Bar</div>` +
          `</div>`,
        { width: 360, height: 240 },
      ),
    )
    const shellBad = await check('CoveredShellFixedBad', 360, 240, ['light'])
    expect(filterLines(shellBad.warnings, 'covered-content').length).toBe(1)
    expect(filterLines(shellBad.warnings, 'covered-content')[0]).toContain('Row 8')

    boards.set(
      'CoveredShellFixedGood',
      wrapBoard(
        `<div style="height:240px;display:flex;flex-direction:column">` +
          `<main style="flex:1;overflow-y:auto;padding-bottom:64px">${shellRows}</main>` +
          `<div style="position:fixed;left:0;right:0;bottom:0;height:56px;background:#fff">Bar</div>` +
          `</div>`,
        { width: 360, height: 240 },
      ),
    )
    const shellGood = await check('CoveredShellFixedGood', 360, 240, ['light'])
    expect(filterLines(shellGood.warnings, 'covered-content')).toEqual([])
  }, 30_000)

  it('reports tight-targets on close small controls and ignores segmented groups and spaced pairs', async () => {
    for (const name of ['TightTargetsBadEn', 'TightTargetsBadAr']) {
      const res = await check(name, 360, 200)
      const hits = filterLines(res.warnings, 'tight-targets')
      expect(hits.map(codeOf), name).toEqual(['tight-targets', 'tight-targets'])
      expect(hits[0]).toContain('fix:')
    }
    for (const name of ['TightTargetsGoodEn', 'TightTargetsGoodAr']) {
      const res = await check(name, 360, 200)
      expect(filterLines(res.warnings, 'tight-targets'), name).toEqual([])
    }

    boards.set(
      'TightTargetsGroup',
      wrapBoard(
        `<div style="display:flex;gap:4px;padding:16px">` +
          `<button type="button" style="width:36px;height:36px">A</button>` +
          `<button type="button" style="width:36px;height:36px">B</button>` +
          `<button type="button" style="width:36px;height:36px">C</button>` +
          `</div>`,
        { width: 360, height: 200 },
      ),
    )
    const groupRes = await check('TightTargetsGroup', 360, 200, ['light'])
    const groupHits = filterLines(groupRes.warnings, 'tight-targets')
    expect(groupHits.length).toBe(1)
    expect(groupHits[0]).toContain('group of 3 controls')

    boards.set(
      'TightTargetsLarge',
      wrapBoard(
        `<div style="display:flex;gap:2px;padding:16px">` +
          `<button type="button" style="width:48px;height:48px">A</button>` +
          `<button type="button" style="width:48px;height:48px">B</button>` +
          `</div>`,
        { width: 360, height: 200 },
      ),
    )
    const largeRes = await check('TightTargetsLarge', 360, 200, ['light'])
    expect(filterLines(largeRes.warnings, 'tight-targets')).toEqual([])
  }, 30_000)

  it('reports tiny-text as a note for text under 12 px and stays quiet at 12 px', async () => {
    for (const name of ['TinyTextBadEn', 'TinyTextBadAr']) {
      const res = await check(name, 360, 200)
      const hits = filterLines(res.notes, 'tiny-text')
      expect(hits.map(codeOf), name).toEqual(['tiny-text', 'tiny-text'])
      expect(hits[0]).toContain('10 px')
      expect(hits[0]).toContain('fix:')
    }
    for (const name of ['TinyTextGoodEn', 'TinyTextGoodAr']) {
      const res = await check(name, 360, 200)
      expect(filterLines(res.notes, 'tiny-text'), name).toEqual([])
    }

    boards.set(
      'TinyTextGrouped',
      wrapBoard(
        `<div style="padding:16px">` +
          `<span style="font-size:10px">One</span>` +
          `<span style="font-size:10px">Two</span>` +
          `<span style="font-size:10px">Three</span>` +
          `</div>`,
        { width: 360, height: 200 },
      ),
    )
    const groupedRes = await check('TinyTextGrouped', 360, 200, ['light'])
    const groupedHits = filterLines(groupedRes.notes, 'tiny-text')
    expect(groupedHits.length).toBe(1)
    expect(groupedHits[0]).toContain('3 texts')
  }, 30_000)

  it('flags phone-table on detached headers and 6 unlabeled figures at <= 480 px', async () => {
    const bad = await check('PhoneTableBadEn', 415, 360)
    const hits = filterLines(bad.warnings, 'phone-table')
    expect(hits.map(codeOf)).toEqual(['phone-table', 'phone-table'])
    expect(hits[0]).toContain('6 unlabeled figures')
    expect(hits[0]).toContain('column headers detached from values')
    expect(hits[0]).toContain('no clear visual priority')
    expect(hits[0]).toContain('fix:')

    expect(filterLines((await check('PhoneTableGoodCompactEn', 390, 220)).warnings, 'phone-table')).toEqual([])
    expect(filterLines((await check('PhoneTableGoodLabelledEn', 390, 260)).warnings, 'phone-table')).toEqual([])

    const scroller = wrapBoard(
      `<div style="overflow-x:auto;width:390px">` +
        `<table style="width:680px"><thead><tr><th>Bot</th><th>A</th><th>B</th><th>C</th><th>D</th><th>E</th><th>F</th></tr></thead>` +
        `<tbody><tr><td>Alpha</td><td>1</td><td>2</td><td>3</td><td>4</td><td>5</td><td>6</td></tr></tbody></table></div>`,
      { width: 390, height: 180 },
    )
    boards.set('PhoneTableScroller', scroller)
    expect(filterLines((await check('PhoneTableScroller', 390, 180, ['light'])).warnings, 'phone-table')).toEqual([])

    const wide = boards.get('PhoneTableBadEn')!.replace('width:415px', 'width:640px')
    boards.set('PhoneTableWide', wide)
    expect(filterLines((await check('PhoneTableWide', 640, 360, ['light'])).warnings, 'phone-table')).toEqual([])

    // Runs at 460 px while other phone checks stay gated at 430 px.
    const mid = boards
      .get('PhoneTableBadEn')!
      .replace('width:415px', 'width:460px')
      .replace('</div>\n</board>', '<input aria-label="Search" style="font-size:14px"></div>\n</board>')
    boards.set('PhoneTableMid460', mid)
    const midRes = await check('PhoneTableMid460', 460, 360, ['light'])
    expect(filterLines(midRes.warnings, 'phone-table')).toHaveLength(1)
    expect(filterLines(midRes.warnings, 'input-zoom')).toEqual([])

    // Detects tables nested inside display:contents wrappers (as in real app boards).
    const contents = boards
      .get('PhoneTableBadEn')!
      .replace('<div dir="ltr" lang="en"', '<div style="display:contents"><div dir="ltr" lang="en"')
      .replace('</div>\n</board>', '</div></div>\n</board>')
    boards.set('PhoneTableContents', contents)
    const contentsRes = await check('PhoneTableContents', 415, 360, ['light'])
    expect(filterLines(contentsRes.warnings, 'phone-table')).toHaveLength(1)
  }, 30_000)

  it('skips all phone checks on boards wider than 480 px', async () => {
    boards.set(
      'WideBoard',
      wrapBoard(
        `<div style="padding:16px;font-size:10px">Tiny desktop text</div>` +
          `<div style="display:flex;gap:2px;padding:16px"><button type="button" style="height:28px">A</button><button type="button" style="height:28px">B</button></div>`,
        { width: 800, height: 300 },
      ),
    )
    const res = await check('WideBoard', 800, 300, ['light'])
    expect(filterLines(res.notes, 'tiny-text')).toEqual([])
    expect(filterLines(res.warnings, 'tight-targets')).toEqual([])
    expect(filterLines(res.warnings, 'wrapped-label')).toEqual([])
    expect(filterLines(res.warnings, 'sideways-scroll')).toEqual([])
    expect(filterLines(res.warnings, 'covered-content')).toEqual([])
  }, 30_000)
})
