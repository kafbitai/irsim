import { createServer, type Server } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BOARD_POLICY } from '../src/lib/board-access'
import { checkBoards, summarize, withBrowser } from '../src/lib/board-check'
import { resolveDesignRules } from '../src/lib/design-rules.mjs'
import { frameDocument } from '../src/lib/frame-document'
import {
  groupPageFindings,
  openCheckWorld,
  pageCheckConfigFrom,
  resolvePageFindings,
  runPageChecks,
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

/** Serves boards the way the canvas does. `requests` lists the board addresses that were asked for. */
const serveBoards = async (
  sourceOf: (name: string) => string | undefined,
): Promise<{ base: string; requests: string[]; close: () => Promise<void> }> => {
  const requests: string[] = []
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
    requests.push(`${url.pathname}${url.search}`)
    const imported = Object.fromEntries(
      [...source.matchAll(/<import name="(\w+)"/g)].map(([, part = '']) => [part, sourceOf(part) ?? '']),
    )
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
          boards: { [name]: source, ...imported },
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
    requests,
    close: () => new Promise<void>((done) => boards.close(() => done())),
  }
}

const THEME_PROP = '"theme":{"editor":"enum","options":["light","dark"],"default":"light"}'

const boardSource = (markup: string, { script = '', head = '' } = {}): string =>
  '<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8" /><title>Test</title><script src="./support.js"></script></head>' +
  `<body><board><helmet>${head}<style>body{margin:0;background:#fff;font:14px sans-serif}</style></helmet>${markup}</board>` +
  `<script type="text/x-board" data-props='{${THEME_PROP},"$preview":{"width":320,"height":160}}'>${script}</script></body></html>`

let server: Awaited<ReturnType<typeof serveBoards>>
let base = ''

beforeAll(async () => {
  server = await serveBoards((name) => {
    const file = join(FIXTURE_DIR, `${name}.html`)
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined
  })
  base = server.base
})

afterAll(() => server.close())

describe('page-checks helpers', () => {
  it('resolves levels and applies exceptions', () => {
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
      ['disabled-not-marked', 'warning'],
    ])
    const split = splitFindingsByLevel(resolved, 3)
    expect(split.errors).toHaveLength(1)
    expect(split.warnings).toHaveLength(1)
    expect(split.notes).toHaveLength(1)
    expect(split.notes[0]).toContain('3 texts on a picture or gradient not measured')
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
    expect(grouped[0]?.board).toBe('A')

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

describe('a problem shared by many boards', () => {
  const finding = (over: Partial<PageCheckFinding>): PageCheckFinding => ({
    check: 'control-name',
    level: 'warning',
    board: 'A',
    source: 'Chip:12',
    message: '<button> has no accessible name',
    fix: 'add a name',
    ...over,
  })
  const lines = (findings: PageCheckFinding[]) =>
    splitFindingsByLevel(groupPageFindings(findings), 0).warnings

  it('is one line with the board count, also when the boards are in different themes', () => {
    expect(
      lines([
        finding({ theme: 'light' }),
        finding({ theme: 'dark' }),
        finding({ board: 'B', theme: 'dark' }),
        finding({ board: 'C', theme: 'light' }),
      ]),
    ).toEqual([
      'control-name: Chip:12 <button> has no accessible name [light, dark] (seen on 3 boards) (WCAG 1.1.1 A, 4.1.2 A) (fix: add a name)',
    ])
  })

  it('keeps two axe rules on one source line as two problems', () => {
    expect(
      lines([
        finding({ check: 'aria-valid', rule: 'aria-roles' }),
        finding({ check: 'aria-valid', rule: 'aria-required-attr' }),
      ]),
    ).toHaveLength(2)
  })

  it('is one line without a source line too, and another problem stays its own line', () => {
    const fonts = { check: 'font-count', source: undefined } as const
    const grouped = groupPageFindings([
      finding({ ...fonts, message: '3 font families used' }),
      finding({ ...fonts, message: '3 font families used', board: 'B' }),
      finding({ ...fonts, message: '4 font families used', board: 'B' }),
    ])
    expect(grouped.map((one) => [one.board, one.boards?.length])).toEqual([
      ['A', 2],
      ['B', 1],
    ])
  })

  it('keeps a contrast problem of each theme, because the colors differ', () => {
    const contrast = { check: 'text-contrast' } as const
    expect(
      lines([
        finding({ ...contrast, theme: 'light', message: '4.1:1' }),
        finding({ ...contrast, theme: 'dark', message: '2.2:1' }),
      ]),
    ).toHaveLength(2)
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
    expect(warnings.some((w) => w.startsWith('text-contrast:') && w.includes('faded text "Resolved thread note"'))).toBe(true)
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

  it('reports ARIA and name problems once at their configured level, on the line of the board that has them', async () => {
    const config = defaultConfig()
    const [result] = await checkBoards(
      base,
      [{ name: 'AriaMistakes', width: 640, height: 480, themes: ['light', 'dark'] }],
      { ...config, levels: { ...config.levels, 'control-name': 'error' } },
    )
    expect(result?.notes ?? []).toEqual([])
    const parse = (line: string) => {
      const [, check, source, rule, wcag] = /^([\w-]+): (\w+):\d+ .*?\(([a-z-]+)\) \(WCAG ([^)]+)\)/.exec(line) ?? [line]
      return `${check} ${source} ${rule} ${wcag}`
    }
    expect((result?.errors ?? []).map(parse)).toEqual([
      'control-name AriaPart aria-toggle-field-name 4.1.2 A',
    ])
    expect((result?.warnings ?? []).map(parse).sort()).toEqual([
      'aria-valid AriaMistakes aria-required-children 1.3.1 A',
      'aria-valid AriaMistakes aria-roles 4.1.2 A',
      'aria-valid AriaPart aria-required-attr 4.1.2 A',
    ])
  }, 30_000)

  it('cites no criterion for a target under a limit that is over the 24 px of WCAG', async () => {
    const boards = await serveBoards(() =>
      boardSource('<button type="button" style="width:30px;height:30px;padding:0">A</button>'),
    )
    try {
      const [result] = await checkBoards(boards.base, [{ name: 'SmallTarget', width: 320, height: 160 }], {
        ...defaultConfig(),
        tapMin: 44,
      })
      const found = result?.warnings.filter((line) => line.startsWith('tap-size:')) ?? []
      expect(found).toHaveLength(1)
      expect(found[0]).not.toContain('WCAG')
    } finally {
      boards.close()
    }
  }, 30_000)

  it('keeps correct ARIA silent: false states, rows of a list and an imported part', async () => {
    const [result] = await checkBoards(
      base,
      [{ name: 'AriaCorrect', width: 640, height: 480, themes: ['light', 'dark'] }],
      defaultConfig(),
    )
    expect([...(result?.errors ?? []), ...(result?.warnings ?? []), ...(result?.notes ?? [])]).toEqual([])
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
    const sharp = (await import('sharp')).default
    const boards = await serveBoards(() =>
      boardSource('<button type="button" style="padding:12px" onfocus="{{redden}}">Focus me</button>', {
        script:
          'class Component extends BoardLogic { renderVals() { return { redden: () => { document.body.style.background = "#ff0000"; console.error("focused") } } } }',
      }),
    )
    try {
      const [result] = await checkBoards(boards.base, [{ name: 'FocusShot', width: 200, height: 120 }], defaultConfig())
      expect(result?.errors).toEqual(['focused'])
      const { data, info } = await sharp(result!.screenshot!).raw().toBuffer({ resolveWithObject: true })
      const corner = (info.width * (info.height - 2) + (info.width - 2)) * info.channels
      expect([...data.subarray(corner, corner + 3)]).toEqual([255, 255, 255])
    } finally {
      await boards.close()
    }
  }, 30_000)

  it('switches the theme without a second load and reports errors of the second theme', async () => {
    const boards = await serveBoards((name) =>
      boardSource('<p style="color: {{color}}">Some text</p>', {
        script:
          'class Component extends BoardLogic { renderVals() { const dark = this.props.theme === "dark"; ' +
          (name === 'DarkThrows' ? 'if (dark) throw new Error("dark render"); ' : 'if (dark) console.error("dark boom"); ') +
          'return { color: dark ? "#ddd" : "#111" } } }',
      }),
    )
    const target = { width: 320, height: 160, themes: ['light', 'dark'] as Array<'light' | 'dark'> }
    try {
      const [logs, throws] = await checkBoards(
        boards.base,
        [
          { name: 'DarkLogs', ...target },
          { name: 'DarkThrows', ...target },
        ],
        defaultConfig(),
      )
      expect(boards.requests.sort()).toEqual(['/b/DarkLogs?theme=light', '/b/DarkThrows?theme=light'])
      expect(logs?.errors).toEqual(['dark boom'])
      expect(logs?.warnings.filter((line) => line.startsWith('text-contrast:'))).toEqual([
        expect.stringContaining('[dark]'),
      ])
      expect(throws?.errors).toEqual(['component root: dark render'])
    } finally {
      await boards.close()
    }
  }, 30_000)

  it('measures a board that replaces axe and the DOM functions the checks use', async () => {
    const boards = await serveBoards(() =>
      boardSource('<p style="color:#ccc">Pale text</p><button type="button"></button>', {
        script: `
          const nothing = { violations: [], incomplete: [], passes: [] }
          Object.defineProperty(window, 'axe', { value: { run: async () => nothing }, writable: false, configurable: false })
          window.getComputedStyle = () => ({ color: 'rgb(0, 0, 0)', opacity: '1', getPropertyValue: () => '' })
          Document.prototype.createTreeWalker = () => ({ nextNode: () => null })
          class Component extends BoardLogic {}`,
      }),
    )
    try {
      const [result] = await checkBoards(boards.base, [{ name: 'Tampers', width: 320, height: 160 }], defaultConfig())
      const found = (result?.warnings ?? []).map((line) => line.split(':')[0])
      expect(result?.errors).toEqual([])
      expect(found).toContain('text-contrast')
      expect(found).toContain('control-name')
    } finally {
      await boards.close()
    }
  }, 30_000)

  it('measures a board with a content security policy that allows no script, in both themes', async () => {
    const boards = await serveBoards(() =>
      boardSource('<p style="color:#ccc">Pale text</p>', {
        head: `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'">`,
      }),
    )
    try {
      const [result] = await checkBoards(
        boards.base,
        [{ name: 'Strict', width: 320, height: 160, themes: ['light', 'dark'] }],
        defaultConfig(),
      )
      expect(result?.errors).toEqual([])
      expect(result?.screenshot).toBeDefined()
      expect(result?.warnings).toEqual([
        expect.stringMatching(/^text-contrast: .*\[light\]/),
        expect.stringMatching(/^text-contrast: .*\[dark\]/),
      ])
    } finally {
      await boards.close()
    }
  }, 30_000)

  it('starts each board clean when boards share a page, also after one that opens a window', async () => {
    const boards = await serveBoards((name) =>
      boardSource('<p>Some text</p>', {
        script: `class Component extends BoardLogic {
          constructor(props) {
            super(props)
            if (localStorage.getItem('seen') || window.opener) console.error('not clean')
            localStorage.setItem('seen', '1')
            ${name === 'Opens' ? "window.open('about:blank')" : ''}
          }
        }`,
      }),
    )
    const names = ['A', 'Opens', 'B', 'C', 'D', 'E', 'F', 'G']
    try {
      const results = await checkBoards(
        boards.base,
        names.map((name) => ({ name, width: 320, height: 160 })),
        defaultConfig(),
      )
      expect(results.map((result) => [result.board, result.errors])).toEqual(names.map((name) => [name, []]))
    } finally {
      await boards.close()
    }
  }, 30_000)

  it('loads a board that is not ready in time once more', async () => {
    let loads = 0
    const boards = await serveBoards((name) => {
      const source = boardSource('<p>Some text</p>')
      if (name === 'Slow') loads += 1
      return name === 'Never' || loads === 1 ? source.replace('<script src="./support.js"></script>', '') : source
    })
    try {
      const results = await checkBoards(
        boards.base,
        ['Slow', 'Never'].map((name) => ({ name, width: 320, height: 160 })),
        defaultConfig(),
      )
      expect(results.map((result) => result.errors)).toEqual([
        [],
        ['the board was not ready after 15 s (does it load ./support.js?)'],
      ])
      expect(boards.requests.toSorted()).toEqual(['/b/Never', '/b/Never', '/b/Slow', '/b/Slow'])
    } finally {
      await boards.close()
    }
  }, 60_000)

  describe('a board that works against the check', () => {
    const whenReady = (code: string) =>
      `class Component extends BoardLogic {
        constructor(props) {
          super(props)
          addEventListener('message', (event) => { if (event.data?.type === 'ready') { ${code} } })
        }
      }`
    const checkWith = async (script: string, limits?: { board: number; total: number }, names = ['Good', 'Bad', 'Last']) => {
      const boards = await serveBoards((name) => boardSource('<p>Some text</p>', { script: name === 'Bad' ? script : '' }))
      try {
        return await checkBoards(
          boards.base,
          names.map((name) => ({ name, width: 320, height: 160 })),
          defaultConfig(),
          limits,
        )
      } finally {
        await boards.close()
      }
    }

    it('ends one that never answers and keeps the results of the others', async () => {
      const results = await checkWith(whenReady('setTimeout(() => { for (;;); }, 50)'), { board: 6_000, total: 60_000 })
      expect(results.map((one) => [one.board, one.errors])).toEqual([
        ['Good', []],
        ['Bad', ['the board did not answer in 6 s']],
        ['Last', []],
      ])
    }, 30_000)

    it('returns the finished boards at the time limit and names the ones not checked', async () => {
      const names = ['Bad', ...Array.from({ length: 200 }, (_, index) => `Good${index}`)]
      const results = await checkWith(whenReady('setTimeout(() => { for (;;); }, 50)'), { board: 60_000, total: 6_000 }, names)
      expect(results.map((one) => one.board)).toEqual(names)
      const left = results.filter((one) => one.warnings.some((line) => line.startsWith('not checked: ')))
      expect(left.map((one) => one.board)).toContain('Bad')
      expect(left.map((one) => one.board)).toContain('Good199')
      expect(results.find((one) => one.board === 'Good0')?.ok).toBe(true)
    }, 30_000)

    it('does not fail the check when it replaces the list of its problems', async () => {
      const results = await checkWith(whenReady('window.__checkProblems = [1]; throw new Error("boom")'))
      expect(results.map((one) => [one.board, one.ok])).toEqual([
        ['Good', true],
        ['Bad', false],
        ['Last', true],
      ])
    }, 30_000)

    it('is not reported as the board it opens in its place', async () => {
      const results = await checkWith('location.href = "/b/Good"')
      expect(results[1]?.errors).toEqual(['the board went to /b/Good, so it was not checked'])
      expect(results[1]?.screenshot).toBeUndefined()
    }, 30_000)
  })

  it('counts unparseable Arabic colors as not measured and blends a dimmed background', async () => {
    const out = await withBrowser(async (browser) => {
      const context = await browser.newContext({ viewport: { width: 320, height: 160 } })
      try {
        const page = await context.newPage()
        await page.setContent(
          '<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#fff">' +
            '<p style="color:oklch(0.85 0 0);font-size:14px">نص فاتح جداً</p>' +
            '<div style="opacity:0.5;background:#000;color:#fff;padding:8px">نص شفاف على خلفية</div>' +
            '</body></html>',
        )
        return await runPageChecks(await openCheckWorld(page, defaultConfig()), 'ArEdge', defaultConfig(), {})
      } finally {
        await context.close()
      }
    })
    expect(out.notMeasuredContrast).toBeGreaterThanOrEqual(1)
    expect(out.findings.some((f) => f.check === 'text-contrast' && f.message.includes('on #808080'))).toBe(true)
  }, 30_000)

  it('measures faded, pulsing and gradient text at its faintest, except when it is disabled or hidden', async () => {
    const gradient = (from: string, to: string) =>
      `color:transparent;background:linear-gradient(90deg,${from},${to});background-clip:text;-webkit-background-clip:text`
    const cases: Array<[name: string, html: string, found: string | null]> = [
      ['faded parent', '<div style="opacity:.7"><p style="color:#5a606b">Delivered</p></div>', 'faded text "Delivered" is 3.2'],
      ['faded but readable', '<div style="opacity:.9"><p style="color:#111">Delivered</p></div>', null],
      ['disabled control', '<button disabled style="opacity:.5">Send</button>', null],
      ['disabled area', '<div aria-disabled="true" style="opacity:.4"><p>Send</p></div>', null],
      ['area marked as not disabled', '<div data-disabled="false" style="opacity:.5"><p>Send</p></div>', 'faded text "Send" is '],
      ['label of a disabled control', '<label style="opacity:.5"><input type="checkbox" disabled> Send later</label>', null],
      ['label of a disabled custom control', '<label style="opacity:.5"><span role="checkbox" aria-checked="false" aria-disabled="true"></span> Send later</label>', null],
      ['hidden by opacity', '<div style="opacity:0"><p>نص مخفي</p><p>Hidden</p></div>', null],
      ['pulsing text', '<p style="animation:pulse 2s infinite">Loading</p>', 'faded text "Loading" is 1.'],
      ['gradient with a faint stop', `<p style="${gradient('#5a606b', 'rgba(90,96,107,.45)')}">Thinking</p>`, '"Thinking" is 2.0'],
      ['gradient that stays readable', `<p style="${gradient('#5a606b', 'rgba(90,96,107,.9)')}">Thinking</p>`, null],
      ['gradient on dark', `<div style="background:#0f0f10"><p style="${gradient('#a1a1a6', '#3a3a3d')}">Thinking</p></div>`, '"Thinking" is 1.'],
      ['gradient in a faded parent', `<div style="opacity:.6"><p style="${gradient('#5a606b', '#5a606b')}">Thinking</p></div>`, 'faded text "Thinking" is 2.'],
      ['gradient on a large title', `<h1 style="font-size:32px;${gradient('#111', '#808080')}">Title</h1>`, null],
    ]
    const results = await withBrowser(async (browser) => {
      const context = await browser.newContext({ viewport: { width: 320, height: 160 } })
      try {
        const page = await context.newPage()
        const found: Array<[string, string[], number]> = []
        for (const [name, html] of cases) {
          await page.setContent(
            `<!doctype html><html lang="en"><style>@keyframes pulse{50%{opacity:.3}}</style><body style="margin:0;background:#fff;color:#111;font:14px sans-serif">${html}</body></html>`,
          )
          const out = await runPageChecks(await openCheckWorld(page, defaultConfig()), 'Faint', defaultConfig(), {})
          const contrast = out.findings.filter((f) => f.check === 'text-contrast' || f.check === 'disabled-not-marked')
          found.push([name, contrast.map((f) => `${f.check}: ${f.message}`), out.notMeasuredContrast])
        }
        return found
      } finally {
        await context.close()
      }
    })
    expect(results).toEqual(
      cases.map(([name, , found]) => [name, found ? [expect.stringContaining(`${found}`)] : [], 0]),
    )
    expect(results.flatMap(([, lines]) => lines).every((line) => line.startsWith('text-contrast:'))).toBe(true)
  }, 30_000)

  it('checks cut off text in each direction on its own', async () => {
    const box = (css: string, text: string) =>
      `<div style="width:80px;height:20px;line-height:20px;${css}">${text}</div>`
    const boards = await serveBoards(() =>
      boardSource(
        [
          box('overflow-x:hidden;overflow-y:auto;white-space:nowrap', 'Wide in a box that scrolls down'),
          box('overflow-x:auto;overflow-y:hidden', 'Tall in a box that scrolls sideways'),
          box('overflow:hidden;text-overflow:ellipsis', 'Ellipsis but the lines below are lost'),
          box('overflow:auto', 'Scrolls both ways so nothing is lost'),
          box('overflow:hidden;text-overflow:ellipsis;white-space:nowrap', 'Shortened with an ellipsis'),
        ].join(''),
      ),
    )
    try {
      const [result] = await checkBoards(boards.base, [{ name: 'Cuts', width: 320, height: 160 }], defaultConfig())
      const cuts = (result?.warnings ?? []).filter((line) => line.startsWith('text-cut:'))
      expect(cuts).toHaveLength(3)
      expect(cuts[0]).toMatch(/"Wide in a box.* px wide\)/)
      expect(cuts[1]).toMatch(/"Tall in a box.* px tall\)/)
      expect(cuts[2]).toMatch(/"Ellipsis but.* px tall\)/)
    } finally {
      await boards.close()
    }
  }, 30_000)
})

describe('worst-case data checks', () => {
  const defaultConfig = () => pageCheckConfigFrom(resolveDesignRules(FIXTURE_DIR))

  const serveDataBoard = (name: string, props: Record<string, string>) => {
    const source = readFileSync(join(FIXTURE_DIR, `${name}.html`), 'utf8')
    const serverPromise = createServer((req, res) => {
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
      const theme = url.searchParams.get('theme')
      const merged = theme === 'light' || theme === 'dark' ? { ...props, theme } : props
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': BOARD_POLICY,
      })
      res.end(
        frameDocument(
          name,
          source,
          { boards: { [name]: source }, missing: [], shared: { css: '', modules: [] }, source: name, props: merged },
          (board) => `${board}.html`,
          'test-key',
        ),
      )
    })
    return new Promise<{ base: string; close: () => Promise<void> }>((done) => {
      serverPromise.listen(0, '127.0.0.1', () => {
        const addr = serverPromise.address()
        if (!addr || typeof addr === 'string') throw new Error('failed to bind')
        done({
          base: `http://127.0.0.1:${addr.port}`,
          close: () => new Promise<void>((resolveClose) => serverPromise.close(() => resolveClose())),
        })
      })
    })
  }

  const dataFindingKeys = (warnings: string[]): string[] =>
    warnings
      .filter((w) => /^(?:text-spill|text-overlap|squashed|broken-value):/.test(w))
      .map((w) => {
        const m = /^([a-z-]+):\s+(\S+).*?\[(light|dark)\]/.exec(w)
        return m ? `${m[1]} ${m[2]} [${m[3]}]` : w
      })
      .sort()

  for (const name of ['WorstRows', 'WorstRowsArabic']) {
    it(`catches exactly the planted data breaks in ${name} when data=worst (light and dark)`, async () => {
      const srv = await serveDataBoard(name, { data: 'worst' })
      try {
        const [result] = await checkBoards(
          srv.base,
          [{ name, width: 640, height: 480, themes: ['light', 'dark'] }],
          defaultConfig(),
        )
        const found = dataFindingKeys(result?.warnings ?? [])
        const expected = ['light', 'dark']
          .flatMap((theme) => [
            `broken-value ${name}:113 [${theme}]`,
            `squashed ${name}:100 [${theme}]`,
            `text-overlap ${name}:107 [${theme}]`,
            `text-spill ${name}:104 [${theme}]`,
            `text-spill ${name}:118 [${theme}]`,
          ])
          .sort()
        expect(found).toEqual(expected)
      } finally {
        await srv.close()
      }
    }, 30_000)

    it(`reports no data breaks in ${name} when data=demo or data=empty (light and dark)`, async () => {
      for (const mode of ['demo', 'empty']) {
        const srv = await serveDataBoard(name, { data: mode })
        try {
          const [result] = await checkBoards(
            srv.base,
            [{ name, width: 640, height: 480, themes: ['light', 'dark'] }],
            defaultConfig(),
          )
          const dataWarnings = (result?.warnings ?? []).filter((w) =>
            /^(?:text-spill|text-overlap|squashed|broken-value):/.test(w),
          )
          expect(dataWarnings).toEqual([])
        } finally {
          await srv.close()
        }
      }
    }, 30_000)
  }

  it('keeps QuietData silent in light and dark', async () => {
    const srv = await serveDataBoard('QuietData', {})
    try {
      const [result] = await checkBoards(
        srv.base,
        [{ name: 'QuietData', width: 640, height: 480, themes: ['light', 'dark'] }],
        defaultConfig(),
      )
      const dataWarnings = (result?.warnings ?? []).filter((w) =>
        /^(?:text-spill|text-overlap|squashed|broken-value):/.test(w),
      )
      expect(dataWarnings).toEqual([])
      expect(result?.errors).toEqual([])
    } finally {
      await srv.close()
    }
  }, 30_000)
})
