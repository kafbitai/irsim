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
  const width = opts.width ?? 640
  const height = opts.height ?? 420
  const dir = opts.dir ?? 'ltr'
  const lang = opts.lang ?? (dir === 'rtl' ? 'ar' : 'en')
  return (
    `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><title>Sample</title><script src="./support.js"></script></head>` +
    `<body><board><helmet><style>` +
    `*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font:14px/20px sans-serif}` +
    `.dark{background:#111;color:#eee}` +
    `${opts.css ?? ''}` +
    `</style></helmet>` +
    `<div dir="${dir}" lang="${lang}" class="{{themeClass}}" style="width:${width}px;min-height:${height}px;padding:16px">${body}</div>` +
    `</board>` +
    `<script type="text/x-board" data-props='{"theme":{"editor":"enum","default":"light","options":["light","dark"]},"$preview":{"width":${width},"height":${height}}}'>` +
    `class Component extends BoardLogic { renderVals() { return { themeClass: this.props.theme === 'dark' ? 'dark' : '' } } }` +
    `</script></body></html>`
  )
}

const everyTick = (guard = ''): string =>
  `constructor(props) { super(props); this.state = { n: 0 }; ${guard} this.t = setInterval(() => this.setState({ n: this.state.n + 1 }), 30) } componentWillUnmount() { clearInterval(this.t) }`

const scriptBoard = (body: string, methods: string): string =>
  '<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>Sample</title><script src="./support.js"></script></head>' +
  '<body><board><helmet><style>body{margin:0;background:#fff;color:#111;font:14px/20px sans-serif}.box{width:20px;height:20px;background:#111}</style></helmet>' +
  `<div lang="en" dir="ltr" style="padding:16px">${body}</div></board>` +
  `<script type="text/x-board" data-props='{"$preview":{"width":320,"height":200}}'>` +
  `class Component extends BoardLogic { ${methods} ` +
  `renderVals() { return { x: (this.state.n * 5) % 200, long: '1'.repeat(1 + (this.state.n % 20)) } } }` +
  '</script></body></html>'

const CLUTTER_AND_MOTION = new Set([
  'crowded-item',
  'group-spacing',
  'uneven-cards',
  'highlight-padding',
  'line-end',
  'motion-reduced',
  'crowded-area',
  'accent-count',
  'squeezed-text',
  'ragged-inset',
  'label-beside-tall-box',
  'crushed-bar',
  'rounded-sticky',
  'nested-radius',
  'line-measure',
])

const codeOf = (line: string): string => line.split(':')[0] ?? ''

const filterLines = (lines: string[] | undefined, codes: Iterable<string> = CLUTTER_AND_MOTION): string[] => {
  const set = codes instanceof Set ? codes : new Set(codes)
  return (lines ?? []).filter((line) => set.has(codeOf(line)))
}

const defaultConfig = () => {
  const dir = mkdtempSync(join(tmpdir(), 'irsim-clutter-cfg-'))
  try {
    return pageCheckConfigFrom(resolveDesignRules(dir))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('clutter, spacing, defects and motion page checks', () => {
  const boards = new Map<string, string>()
  let server: Awaited<ReturnType<typeof serveBoards>>

  const add = (name: string, source: string) => boards.set(name, source)

  beforeAll(async () => {
    for (const name of [
      'CrowdedList',
      'CalmList',
      'LandingSection',
      'MotionPanel',
      'SqueezedCalloutAr',
      'SqueezedCalloutEn',
      'StackedCallout',
      'SettingsSwitchRow',
      'IconCardList',
      'RaggedCardList',
      'CrushedTopBarAr',
      'CrushedTopBarEn',
      'CrushedTabBarAr',
      'CrushedTabBarEn',
      'ShortTabBar',
      'ScrollingTabBar',
      'AppBarTitleIcons',
    ]) {
      add(name, readFileSync(join(REVIEW_DIR, `${name}.html`), 'utf8'))
    }

    // Planted group-spacing (gap between groups 8px <= gap inside groups 16px, no borders)
    add(
      'GroupSpacingBad',
      wrapBoard(
        `<div class="groups">` +
          `<div class="grp"><div>Alpha line</div><div>Beta line</div></div>` +
          `<div class="grp"><div>Gamma line</div><div>Delta line</div></div>` +
          `</div>`,
        {
          css: `.groups{display:flex;flex-direction:column;gap:8px}.grp{display:flex;flex-direction:column;gap:16px}`,
        },
      ),
    )

    // Close-but-correct: groups separated by a divider line
    add(
      'GroupSpacingDivided',
      wrapBoard(
        `<div class="groups">` +
          `<div class="grp"><div>Alpha line</div><div>Beta line</div></div>` +
          `<hr style="width:100%;border:0;border-top:1px solid #ccc;margin:0">` +
          `<div class="grp"><div>Gamma line</div><div>Delta line</div></div>` +
          `</div>`,
        {
          css: `.groups{display:flex;flex-direction:column;gap:8px}.grp{display:flex;flex-direction:column;gap:16px}`,
        },
      ),
    )

    // Close-but-correct: masonry cards stacked in columns
    add(
      'MasonryCards',
      wrapBoard(
        `<div style="display:flex;gap:16px;align-items:flex-start">` +
          `<div style="display:flex;flex-direction:column;gap:12px;width:180px">` +
          `<div class="mc" style="height:100px">Card A</div><div class="mc" style="height:160px">Card B</div></div>` +
          `<div style="display:flex;flex-direction:column;gap:12px;width:180px">` +
          `<div class="mc" style="height:140px">Card C</div><div class="mc" style="height:90px">Card D</div></div>` +
          `</div>`,
        {
          css: `.mc{border:1px solid #ccc;border-radius:8px;padding:12px;background:#f8f9fa}`,
        },
      ),
    )

    // Close-but-correct: chart with axis lines
    add(
      'ChartAxes',
      wrapBoard(
        `<div class="chart" role="img" aria-label="Sales chart" style="position:relative;width:400px;height:200px">` +
          `<svg width="400" height="200" viewBox="0 0 400 200">` +
          `<line x1="40" y1="10" x2="40" y2="170" stroke="#999" stroke-width="1"/>` +
          `<line x1="40" y1="170" x2="380" y2="170" stroke="#999" stroke-width="1"/>` +
          `</svg>` +
          `<div style="position:absolute;left:40px;top:40px;width:300px;height:1px;background:#ccc"></div>` +
          `</div>`,
      ),
    )

    // Close-but-correct: tag with small horizontal padding (2px each side = 4px total >= 3px)
    add(
      'TagSmallPadding',
      wrapBoard(`<p>Status: <span class="tag">Open</span></p>`, {
        css: `.tag{display:inline-block;padding:1px 2px;background:#dbeafe;color:#1e3a8a;border-radius:4px;font-size:12px;line-height:16px}`,
      }),
    )

    // Close-but-correct: settings page with many calm rows
    add(
      'SettingsRows',
      wrapBoard(
        `<div style="display:flex;flex-direction:column">` +
          Array.from(
            { length: 10 },
            (_, i) =>
              `<div class="srow" style="display:flex;justify-content:space-between;align-items:center;height:40px;border-bottom:1px solid #e5e7eb;padding:0 12px">` +
              `<span>Setting ${i + 1}</span><span>On</span></div>`,
          ).join('') +
          `</div>`,
        { width: 390, height: 600 },
      ),
    )

    // Close-but-correct: opacity-only fade animation under reduced motion
    add(
      'OpacityFade',
      wrapBoard(`<div class="fade">Fading notice</div>`, {
        css: `@keyframes fadeIn{from{opacity:0.2}to{opacity:1}}.fade{animation:fadeIn 5s linear infinite}`,
      }),
    )

    // Planted spinner with NO reduced-motion rule
    add(
      'SpinnerNoReduce',
      wrapBoard(`<div class="spin" aria-label="Loading"></div>`, {
        css: `@keyframes spin{to{transform:rotate(360deg)}}.spin{width:24px;height:24px;border:3px solid #ddd;border-top-color:#111;border-radius:50%;animation:spin 1s linear infinite}`,
      }),
    )

    // Close-but-correct: spinner WITH reduced-motion rule
    add(
      'SpinnerReduced',
      wrapBoard(`<div class="spin" aria-label="Loading"></div>`, {
        css: `@keyframes spin{to{transform:rotate(360deg)}}.spin{width:24px;height:24px;border:3px solid #ddd;border-top-color:#111;border-radius:50%;animation:spin 1s linear infinite}@media (prefers-reduced-motion:reduce){.spin{animation:none}}`,
      }),
    )

    // A script moves the box every frame, whatever the setting
    add('ScriptMotion', scriptBoard('<p>Searching</p><div class="box" style="transform:translateX({{x}}px)"></div>', everyTick()))

    // Close-but-correct: the script reads the setting once, when the board opens
    add(
      'ScriptMotionReduced',
      scriptBoard(
        '<p>Searching</p><div class="box" style="transform:translateX({{x}}px)"></div>',
        everyTick("if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;"),
      ),
    )

    // Close-but-correct: the loop changes opacity and position, and stops under reduced motion
    add(
      'LoopPaused',
      scriptBoard(
        '<style>@keyframes lift{50%{opacity:.8;transform:translateY(-4px)}}.lift{animation:lift 1.2s infinite}@media (prefers-reduced-motion:reduce){.lift{animation-play-state:paused}}</style><p class="lift">Searching</p>',
        'constructor(props) { super(props); this.state = { n: 0 } }',
      ),
    )

    // Close-but-correct: only text changes, and the button beside it shifts as the number gets wider
    add('FastTimer', scriptBoard('<span role="timer">{{long}}</span><button type="button">Stop</button>', everyTick()))

    // Close-but-correct: a jump now and then, not movement
    add(
      'ScriptJump',
      scriptBoard(
        '<div class="box" style="transform:translateX({{x}}px)"></div>',
        'constructor(props) { super(props); this.state = { n: 0 }; this.t = setInterval(() => this.setState({ n: this.state.n + 9 }), 900) } componentWillUnmount() { clearInterval(this.t) }',
      ),
    )

    // Planted crowded-area (> 40 texts in 400x400)
    add(
      'CrowdedAreaSample',
      wrapBoard(
        `<div style="display:flex;flex-wrap:wrap;gap:4px;width:360px">` +
          Array.from({ length: 48 }, (_, i) => `<span style="width:52px;height:18px;font-size:11px;line-height:18px">T${i}</span>`).join('') +
          `</div>`,
        { width: 420, height: 420 },
      ),
    )

    // Planted accent-count (> 12 elements in one strong color)
    add(
      'AccentCountSample',
      wrapBoard(
        `<div style="display:flex;flex-wrap:wrap;gap:6px;width:420px">` +
          Array.from(
            { length: 16 },
            (_, i) =>
              `<span style="display:inline-block;padding:2px 6px;background:#2563eb;color:#fff;border-radius:4px;font-size:12px;line-height:16px">B${i}</span>`,
          ).join('') +
          `</div>`,
        { width: 480, height: 240 },
      ),
    )

    // Close-but-correct: heat map (density/color notes only, never line-end or crowded-item warnings)
    add(
      'HeatMapSample',
      wrapBoard(
        `<div class="heatmap" style="display:grid;grid-template-columns:repeat(6,28px);gap:4px">` +
          Array.from(
            { length: 24 },
            (_, i) =>
              `<div style="width:28px;height:28px;background:${i % 2 === 0 ? '#2563eb' : '#93c5fd'};border-radius:4px"></div>`,
          ).join('') +
          `</div>`,
        { width: 320, height: 240 },
      ),
    )

    // Right-to-left sample: highlight with 0 padding in Arabic
    add(
      'RtlHighlight',
      wrapBoard(`<p>تتبع كل <span class="mark">إعارة بسهولة</span> داخل الفريق</p>`, {
        dir: 'rtl',
        lang: 'ar',
        css: `.mark{background:#fde68a;color:#111;padding:0}`,
      }),
    )

    server = await serveBoards((name) => boards.get(name))
  })

  afterAll(async () => {
    await server?.close()
  })

  const check = async (name: string, width: number, height: number, themes: Array<'light' | 'dark'> = ['light', 'dark']) => {
    const [result] = await checkBoards(server.base, [{ name, width, height, themes }], defaultConfig())
    return result!
  }

  it('reports expected findings on CrowdedList and none on CalmList', async () => {
    const crowded = await check('CrowdedList', 390, 844)
    const crowdedWarnings = filterLines(crowded.warnings)
    expect(crowdedWarnings.map(codeOf)).toEqual(['crowded-item', 'crowded-item'])
    expect(crowdedWarnings[0]).toMatch(/^crowded-item: CrowdedList:\d+ /)
    expect(crowdedWarnings[0]).toContain('3 actions')
    expect(crowdedWarnings[0]).toContain('13px/400')
    expect(crowdedWarnings[0]).toContain('[light]')
    expect(crowdedWarnings[1]).toContain('[dark]')
    expect(filterLines(crowded.notes)).toEqual([])

    const calm = await check('CalmList', 390, 844)
    expect(filterLines(calm.warnings)).toEqual([])
    expect(filterLines(calm.notes)).toEqual([])
  }, 30_000)

  it('reports uneven-cards, highlight-padding, and line-end on LandingSection', async () => {
    const res = await check('LandingSection', 1280, 520)
    const warnings = filterLines(res.warnings)
    const notes = filterLines(res.notes)
    expect(warnings.map(codeOf).sort()).toEqual([
      'highlight-padding',
      'highlight-padding',
      'uneven-cards',
      'uneven-cards',
    ])
    expect(notes.map(codeOf).sort()).toEqual(['line-end', 'line-end', 'line-end', 'line-end'])
    for (const line of [...warnings, ...notes]) {
      expect(line).toMatch(/^[a-z-]+: LandingSection:\d+ /)
    }
    expect(warnings.filter((l) => l.startsWith('highlight-padding:')).map((l) => /\[(light|dark)\]/.exec(l)?.[1])).toEqual(['light', 'dark'])
  }, 30_000)

  it('reports motion-reduced on MotionPanel and SpinnerNoReduce, allows OpacityFade and SpinnerReduced', async () => {
    const motion = await check('MotionPanel', 640, 400, ['light'])
    const motionHits = filterLines(motion.warnings, ['motion-reduced'])
    expect(motionHits.length).toBeGreaterThanOrEqual(1)
    expect(motionHits.every((l) => /^motion-reduced: MotionPanel:\d+ /.test(l))).toBe(true)

    const spinBad = await check('SpinnerNoReduce', 320, 200, ['light'])
    expect(filterLines(spinBad.warnings, ['motion-reduced']).map(codeOf)).toEqual(['motion-reduced'])

    const spinGood = await check('SpinnerReduced', 320, 200, ['light'])
    expect(filterLines(spinGood.warnings, ['motion-reduced'])).toEqual([])

    const fade = await check('OpacityFade', 320, 200, ['light'])
    expect(filterLines(fade.warnings, ['motion-reduced'])).toEqual([])
  }, 30_000)

  it('reports motion-reduced for movement made by a script, and not for text changes, a jump or a script that stops', async () => {
    const moving = await check('ScriptMotion', 320, 200, [])
    expect(filterLines(moving.warnings, ['motion-reduced'])).toEqual([
      expect.stringMatching(/^motion-reduced: ScriptMotion:\d+ <div> is moved or resized by a script/),
    ])
    for (const name of ['ScriptMotionReduced', 'LoopPaused', 'FastTimer', 'ScriptJump']) {
      const still = await check(name, 320, 200, [])
      expect([name, filterLines(still.warnings, ['motion-reduced'])]).toEqual([name, []])
    }
  }, 30_000)

  it('detects group-spacing and stays quiet when groups are divided', async () => {
    const bad = await check('GroupSpacingBad', 480, 320, ['light'])
    const badHits = filterLines(bad.warnings, ['group-spacing'])
    expect(badHits.map(codeOf)).toEqual(['group-spacing'])
    expect(badHits[0]).toMatch(/^group-spacing: GroupSpacingBad:\d+ /)

    const divided = await check('GroupSpacingDivided', 480, 320, ['light'])
    expect(filterLines(divided.warnings, ['group-spacing'])).toEqual([])
  }, 30_000)

  it('stays quiet on masonry cards, chart axes, small tag padding, and settings rows', async () => {
    const masonry = await check('MasonryCards', 480, 400, ['light'])
    expect(filterLines(masonry.warnings, ['uneven-cards'])).toEqual([])

    const chart = await check('ChartAxes', 480, 280, ['light'])
    expect(filterLines(chart.notes, ['line-end'])).toEqual([])

    const tag = await check('TagSmallPadding', 320, 200, ['light'])
    expect(filterLines(tag.warnings, ['highlight-padding'])).toEqual([])

    const settings = await check('SettingsRows', 390, 600, ['light'])
    expect(filterLines(settings.warnings, ['crowded-item', 'group-spacing', 'uneven-cards'])).toEqual([])
  }, 30_000)

  it('reports crowded-area and accent-count as notes', async () => {
    const crowded = await check('CrowdedAreaSample', 420, 420, ['light'])
    expect(filterLines(crowded.notes, ['crowded-area']).map(codeOf)).toEqual(['crowded-area'])
    expect(filterLines(crowded.warnings, ['crowded-area'])).toEqual([])

    const accent = await check('AccentCountSample', 480, 240, ['light'])
    expect(filterLines(accent.notes, ['accent-count']).map(codeOf)).toEqual(['accent-count'])
    expect(filterLines(accent.warnings, ['accent-count'])).toEqual([])

    const heatmap = await check('HeatMapSample', 320, 240, ['light'])
    expect(filterLines(heatmap.warnings, ['crowded-item', 'uneven-cards'])).toEqual([])
    expect(filterLines(heatmap.notes, ['line-end'])).toEqual([])
  }, 30_000)

  it('reports highlight-padding on right-to-left Arabic boards', async () => {
    const rtl = await check('RtlHighlight', 480, 200)
    const hits = filterLines(rtl.warnings, ['highlight-padding'])
    expect(hits.map(codeOf)).toEqual(['highlight-padding', 'highlight-padding'])
    expect(hits[0]).toMatch(/^highlight-padding: RtlHighlight:\d+ /)
    expect(hits[0]).toContain('[light]')
    expect(hits[1]).toContain('[dark]')
  }, 30_000)

  it('reports squeezed-text on Arabic and English callouts and stays quiet when stacked or beside a small switch', async () => {
    const ar = await check('SqueezedCalloutAr', 360, 240)
    const arHits = filterLines(ar.warnings, ['squeezed-text'])
    expect(arHits.length).toBeGreaterThanOrEqual(2)
    expect(arHits.every((l) => /^squeezed-text: SqueezedCalloutAr:\d+ /.test(l))).toBe(true)
    expect(arHits[0]).toContain('stack the control below the text')

    const en = await check('SqueezedCalloutEn', 360, 240)
    const enHits = filterLines(en.warnings, ['squeezed-text'])
    expect(enHits.length).toBeGreaterThanOrEqual(2)
    expect(enHits.every((l) => /^squeezed-text: SqueezedCalloutEn:\d+ /.test(l))).toBe(true)

    const stacked = await check('StackedCallout', 360, 240)
    expect(filterLines(stacked.warnings, ['squeezed-text'])).toEqual([])

    const sw = await check('SettingsSwitchRow', 360, 180)
    expect(filterLines(sw.warnings, ['squeezed-text'])).toEqual([])
  }, 30_000)

  it('reports squeezed-text for vertically centered flex and grid callouts at 360 px in Arabic and English', async () => {
    const callout = (dir: 'rtl' | 'ltr', layout: 'flex-center' | 'grid' | 'stacked') => {
      const heading = dir === 'rtl' ? 'حجز موعد مراجعة المخزون' : 'Schedule your locker review'
      const body =
        dir === 'rtl'
          ? 'يمكنك اختيار وقت مناسب لفريقك حتى يتم فحص الأدوات وإغلاق الطلب بدون تأخير.'
          : 'Choose a time window for your team to inspect equipment and confirm every item.'
      const btn = dir === 'rtl' ? 'اختيار الموعد المناسب الآن' : 'Pick an available slot'
      const layoutCss =
        layout === 'flex-center'
          ? `.row{display:flex;flex-direction:row;align-items:center;gap:12px;padding:14px;border:1px solid #e1e4ea;border-radius:10px;background:#fff}.copy{flex:1;min-width:0}.cta{flex-shrink:0;width:190px;min-height:44px}`
          : layout === 'grid'
            ? `.row{display:grid;grid-template-columns:minmax(0,1fr) 190px;align-items:center;gap:12px;padding:14px;border:1px solid #e1e4ea;border-radius:10px;background:#fff}.copy{min-width:0}.cta{min-height:44px}`
            : `.row{display:flex;flex-direction:column;gap:12px;padding:14px;border:1px solid #e1e4ea;border-radius:10px;background:#fff}.copy{min-width:0}.cta{width:100%;min-height:44px}`
      return wrapBoard(
        `<div class="row"><div class="copy"><h2 style="margin:0 0 6px;font-size:15px;line-height:20px">${heading}</h2><p style="margin:0;font-size:13px;line-height:18px">${body}</p></div><button type="button" class="cta" style="padding:8px 10px;border:0;border-radius:8px;background:#1f2937;color:#fff;font-size:13px;line-height:18px">${btn}</button></div>`,
        { width: 360, height: 240, dir, lang: dir === 'rtl' ? 'ar' : 'en', css: layoutCss },
      )
    }

    boards.set('SqueezedFlexCenterAr', callout('rtl', 'flex-center'))
    boards.set('SqueezedFlexCenterEn', callout('ltr', 'flex-center'))
    boards.set('SqueezedGridAr', callout('rtl', 'grid'))
    boards.set('SqueezedGridEn', callout('ltr', 'grid'))
    boards.set('StackedAr', callout('rtl', 'stacked'))

    for (const name of ['SqueezedFlexCenterAr', 'SqueezedFlexCenterEn', 'SqueezedGridAr', 'SqueezedGridEn']) {
      const res = await check(name, 360, 240, ['light'])
      const hits = filterLines(res.warnings, ['squeezed-text'])
      expect(hits.length, `${name} should report squeezed-text`).toBeGreaterThanOrEqual(2)
    }

    const stackedAr = await check('StackedAr', 360, 240, ['light'])
    expect(filterLines(stackedAr.warnings, ['squeezed-text'])).toEqual([])
  }, 30_000)

  it('reports crushed-bar on narrow Arabic and English bars and stays quiet on clean bars', async () => {
    for (const name of ['CrushedTopBarAr', 'CrushedTopBarEn', 'CrushedTabBarAr', 'CrushedTabBarEn']) {
      const res = await check(name, 360, 180)
      const hits = filterLines(res.warnings, ['crushed-bar'])
      expect(hits.map(codeOf), name).toEqual(['crushed-bar', 'crushed-bar'])
      expect(hits[0]).toContain('[light]')
      expect(hits[1]).toContain('[dark]')
      expect(hits[0]).toContain('More')
    }

    for (const name of ['ShortTabBar', 'ScrollingTabBar', 'AppBarTitleIcons']) {
      const res = await check(name, 360, 180)
      expect(filterLines(res.warnings, ['crushed-bar']), name).toEqual([])
    }
  }, 30_000)

  it('reports rounded-sticky on a rounded sticky save bar and stays quiet on flush or non-sticky bars', async () => {
    const bar = `<div class="bar"><button>Discard changes</button><button>Save</button></div>`
    add(
      'RoundedStickyBad',
      wrapBoard(`<div class="sticky">${bar}</div>`, {
        css: `.sticky{position:sticky;bottom:0;padding:12px}.bar{display:flex;gap:8px;padding:12px;border:1px solid #ccc;border-radius:16px;background:#fff}`,
      }),
    )
    add(
      'FlushStickyGood',
      wrapBoard(bar, {
        css: `.bar{position:sticky;bottom:0;display:flex;gap:8px;padding:12px;border-top:1px solid #ccc;background:#fff}`,
      }),
    )
    add(
      'RoundedFloatingGood',
      wrapBoard(bar, {
        css: `.bar{display:flex;gap:8px;padding:12px;border:1px solid #ccc;border-radius:16px;background:#fff;box-shadow:0 4px 12px rgba(0,0,0,.12)}`,
      }),
    )

    const bad = await check('RoundedStickyBad', 640, 420, ['light', 'dark'])
    const hits = filterLines(bad.warnings, ['rounded-sticky'])
    expect(hits.map(codeOf)).toEqual(['rounded-sticky', 'rounded-sticky'])
    expect(hits[0]).toContain('no shadow')

    for (const name of ['FlushStickyGood', 'RoundedFloatingGood']) {
      const res = await check(name, 640, 420, ['light', 'dark'])
      expect(filterLines(res.warnings, ['rounded-sticky']), name).toEqual([])
    }
  }, 30_000)

  it('reports nested-radius on a mismatched inner corner and stays quiet on matching or distant corners', async () => {
    const nested = (name: string, padding: number, inner: number) =>
      add(
        name,
        wrapBoard(`<div class="outer"><div class="inner">Item</div></div>`, {
          css:
            `.outer{padding:${padding}px;border-radius:40px;background:#e5e7eb;width:300px}` +
            `.inner{height:96px;border-radius:${inner}px;background:#fff}`,
        }),
      )
    nested('NestedRadiusBad', 8, 40)
    nested('NestedRadiusGood', 8, 32)
    nested('NestedRadiusFar', 28, 40)

    const bad = await check('NestedRadiusBad', 360, 220, ['light'])
    const hits = filterLines(bad.warnings, ['nested-radius'])
    expect(hits.map(codeOf)).toEqual(['nested-radius'])
    expect(hits[0]).toContain('32 px inner radius')

    for (const name of ['NestedRadiusGood', 'NestedRadiusFar']) {
      const res = await check(name, 360, 220)
      expect(filterLines(res.warnings, ['nested-radius']), name).toEqual([])
    }
  }, 30_000)

  it('notes line-measure on long or tight paragraphs and stays quiet on a readable one', async () => {
    const paragraph = `<p>${'The library lends tools to members for one week at a time. '.repeat(8)}</p>`
    add('LineMeasureBad', wrapBoard(paragraph, { width: 900, css: `p{margin:0;line-height:16px}` }))
    add('LineMeasureGood', wrapBoard(paragraph, { css: `p{margin:0;max-width:460px;line-height:21px}` }))

    const bad = await check('LineMeasureBad', 900, 220, ['light'])
    const notes = filterLines(bad.notes, ['line-measure'])
    expect(notes).toHaveLength(2)
    expect(notes[0]).toContain('characters per line')
    expect(notes[1]).toContain('line height of 1.14')

    const good = await check('LineMeasureGood', 640, 420)
    expect(filterLines(good.notes, ['line-measure'])).toEqual([])

    add('LineMeasureHidden', wrapBoard(`<p>Short <span style="display:none">${'hidden words '.repeat(40)}</span>${'and a visible line of text '.repeat(6)}</p>`, { width: 240, css: `p{line-height:21px}` }))
    const hidden = await check('LineMeasureHidden', 360, 420, ['light'])
    expect(filterLines(hidden.notes, ['line-measure'])).toEqual([])
  }, 30_000)

  it('reports ragged-inset when a row label is shifted without a leading visual and stays quiet with icons', async () => {
    const ragged = await check('RaggedCardList', 360, 220)
    const raggedNotes = filterLines(ragged.notes, ['ragged-inset'])
    expect(raggedNotes.map(codeOf)).toEqual(['ragged-inset', 'ragged-inset'])
    expect(raggedNotes[0]).toMatch(/^ragged-inset: RaggedCardList:\d+ /)
    expect(raggedNotes[0]).toContain('[light]')
    expect(raggedNotes[1]).toContain('[dark]')

    const icons = await check('IconCardList', 360, 220)
    expect(filterLines(icons.notes, ['ragged-inset'])).toEqual([])
  }, 30_000)

  it('reports label-beside-tall-box for an inline label beside a taller multi-line box and stays quiet when stacked or single-line', async () => {
    boards.set(
      'InlineTallBoxBad',
      wrapBoard(
        `<div style="width:288px;display:flex;align-items:center;gap:8px;font-size:12px;color:#5a606b">
          <span style="flex-shrink:0">Sends to</span>
          <div style="flex:1;min-width:0;display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px dashed #3a3a3d;border-radius:8px;color:#111">
            <div style="display:flex;flex-direction:column;gap:2px">
              <span style="font-size:13px;line-height:20px;font-weight:500">No agent session listening</span>
              <span style="font-size:12px;line-height:16px;color:#5a606b">Run /irsim in your coding agent</span>
            </div>
          </div>
        </div>`,
        { width: 320, height: 180 },
      ),
    )
    boards.set(
      'StackedLabelGood',
      wrapBoard(
        `<div style="width:288px;display:flex;flex-direction:column;gap:4px">
          <span style="font-size:12px;line-height:16px;font-weight:500;color:#5a606b">Sends to</span>
          <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px dashed #3a3a3d;border-radius:8px;color:#111">
            <div style="display:flex;flex-direction:column;gap:2px">
              <span style="font-size:13px;line-height:20px;font-weight:500">No agent session listening</span>
              <span style="font-size:12px;line-height:16px;color:#5a606b">Run /irsim in your coding agent</span>
            </div>
          </div>
        </div>`,
        { width: 320, height: 180 },
      ),
    )
    boards.set(
      'InlineSingleLineGood',
      wrapBoard(
        `<div style="width:288px;display:flex;align-items:center;gap:8px;font-size:12px;color:#5a606b">
          <span style="flex-shrink:0">Sends to</span>
          <div style="flex:1;min-width:0;padding:5px 10px;border-radius:8px;background:#f1f1ef;color:#111">
            <span style="font-size:13px;line-height:20px;font-weight:500">Main session</span>
          </div>
        </div>`,
        { width: 320, height: 180 },
      ),
    )

    const bad = await check('InlineTallBoxBad', 320, 180, ['light'])
    const badNotes = filterLines(bad.notes, ['label-beside-tall-box'])
    expect(badNotes.map(codeOf)).toEqual(['label-beside-tall-box'])
    expect(badNotes[0]).toContain('Sends to')

    const goodStacked = await check('StackedLabelGood', 320, 180, ['light'])
    expect(filterLines(goodStacked.notes, ['label-beside-tall-box'])).toEqual([])

    const goodCompact = await check('InlineSingleLineGood', 320, 180, ['light'])
    expect(filterLines(goodCompact.notes, ['label-beside-tall-box'])).toEqual([])

    boards.set(
      'InlineTallBoxRtlBad',
      wrapBoard(
        `<div style="width:288px;display:flex;align-items:center;gap:8px;font-size:12px;color:#5a606b">
          <span style="flex-shrink:0">يُرسل إلى</span>
          <div style="flex:1;min-width:0;display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px dashed #3a3a3d;border-radius:8px;color:#111">
            <div style="display:flex;flex-direction:column;gap:2px">
              <span style="font-size:13px;line-height:20px;font-weight:500">لا توجد جلسة نشطة</span>
              <span style="font-size:12px;line-height:16px;color:#5a606b">شغّل الأمر داخل الوكيل</span>
            </div>
          </div>
        </div>`,
        { width: 320, height: 180, dir: 'rtl', lang: 'ar' },
      ),
    )
    const rtlBad = await check('InlineTallBoxRtlBad', 320, 180, ['light'])
    expect(filterLines(rtlBad.notes, ['label-beside-tall-box']).map(codeOf)).toEqual(['label-beside-tall-box'])

    boards.set(
      'NestedWrapperTallBoxBad',
      wrapBoard(
        `<div style="width:288px;display:flex;align-items:center;gap:8px;font-size:12px;color:#5a606b">
          <span style="flex-shrink:0">Sends to</span>
          <div style="flex:1;min-width:0"><div><div>
            <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px dashed #3a3a3d;border-radius:8px;color:#111">
              <div style="display:flex;flex-direction:column;gap:2px">
                <span style="font-size:13px;line-height:20px;font-weight:500">No agent session listening</span>
                <span style="font-size:12px;line-height:16px;color:#5a606b">Run /irsim in your coding agent</span>
              </div>
            </div>
          </div></div></div>
        </div>`,
        { width: 320, height: 180 },
      ),
    )
    const nestedBad = await check('NestedWrapperTallBoxBad', 320, 180, ['light'])
    expect(filterLines(nestedBad.notes, ['label-beside-tall-box']).map(codeOf)).toEqual(['label-beside-tall-box'])

    boards.set(
      'TrailingTimestampQuiet',
      wrapBoard(
        `<div style="width:288px;display:flex;align-items:center;gap:8px;font-size:12px;color:#5a606b">
          <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;padding:8px 10px;border:1px solid #d6d7d2;border-radius:8px;color:#111">
            <span style="font-size:13px;line-height:20px;font-weight:500">Deployment succeeded</span>
            <span style="font-size:12px;line-height:16px;color:#5a606b">Production environment updated</span>
          </div>
          <span style="flex-shrink:0">2m ago</span>
        </div>`,
        { width: 320, height: 180 },
      ),
    )
    const trailingQuiet = await check('TrailingTimestampQuiet', 320, 180, ['light'])
    expect(filterLines(trailingQuiet.notes, ['label-beside-tall-box'])).toEqual([])

    boards.set(
      'AbsoluteOverlayLabelQuiet',
      wrapBoard(
        `<div style="position:relative;width:288px;display:flex;align-items:center;gap:8px;font-size:12px;color:#5a606b">
          <span style="position:absolute;top:4px;left:4px">New</span>
          <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;padding:8px 10px;border:1px solid #d6d7d2;border-radius:8px;color:#111">
            <span style="font-size:13px;line-height:20px;font-weight:500">No agent session listening</span>
            <span style="font-size:12px;line-height:16px;color:#5a606b">Run /irsim in your coding agent</span>
          </div>
        </div>`,
        { width: 320, height: 180 },
      ),
    )
    const overlayQuiet = await check('AbsoluteOverlayLabelQuiet', 320, 180, ['light'])
    expect(filterLines(overlayQuiet.notes, ['label-beside-tall-box'])).toEqual([])

    boards.set(
      'WideDesktopTopAlignedFormQuiet',
      wrapBoard(
        `<div style="width:680px;display:flex;align-items:flex-start;gap:24px;font-size:13px;color:#5a606b">
          <span style="width:160px;flex-shrink:0">Notifications</span>
          <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;padding:12px 14px;border:1px solid #d6d7d2;border-radius:8px;color:#111">
            <span style="font-size:13px;line-height:20px;font-weight:500">Daily summary emails</span>
            <span style="font-size:12px;line-height:16px;color:#5a606b">Receive a digest of open review comments every morning.</span>
          </div>
        </div>`,
        { width: 720, height: 220 },
      ),
    )
    const wideQuiet = await check('WideDesktopTopAlignedFormQuiet', 720, 220, ['light'])
    expect(filterLines(wideQuiet.notes, ['label-beside-tall-box'])).toEqual([])
  }, 30_000)
})

describe('device-height lint check', () => {
  const makeFolder = (boards: Array<Record<string, unknown>>, rules?: Record<string, unknown>) => {
    const dir = mkdtempSync(join(tmpdir(), 'irsim-device-height-'))
    for (const b of boards) {
      const name = String(b.name)
      const w = Number(b.width ?? 390)
      const h = Number(b.height ?? 844)
      writeFileSync(
        join(dir, `${name}.html`),
        `<html lang="en" dir="ltr"><head><title>${name}</title></head><body><board></board><script type="text/x-board" data-props='{"$preview":{"width":${w},"height":${h}}}'></script></body></html>`,
      )
    }
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'p',
            title: 'P',
            boards: boards.map((b, i) => ({
              title: b.name,
              x: i * 500,
              y: 0,
              ...b,
            })),
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    if (rules) writeFileSync(join(dir, 'rules.json'), JSON.stringify(rules))
    return dir
  }

  it('warns on phone or tablet frames taller than their device and ignores none or exact height', () => {
    const dir = makeFolder([
      { name: 'TallPhone', width: 390, height: 1200 },
      { name: 'ExactPhone', width: 390, height: 844 },
      { name: 'TallPart', width: 390, height: 1200, device: 'none' },
      { name: 'TallTablet', width: 820, height: 1400, device: 'tablet' },
    ])
    try {
      const result = lintDesign(dir)
      const hits = result.problems.filter((p) => p.rule === 'device-height')
      expect(hits.map((h) => h.path)).toEqual(['pages[0].boards[0].height', 'pages[0].boards[3].height'])
      expect(hits[0]!.severity).toBe('warning')
      expect(hits[0]!.message).toContain('TallPhone')
      expect(hits[0]!.message).toContain('844')
      expect(hits[1]!.message).toContain('TallTablet')
      expect(hits[1]!.message).toContain('1180')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('respects device-height off and exceptions in rules.json', () => {
    const dir = makeFolder(
      [{ name: 'TallPhone', width: 390, height: 1200 }],
      { version: 1, checks: { 'device-height': 'off' } },
    )
    try {
      expect(lintDesign(dir).problems.filter((p) => p.rule === 'device-height')).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }

    const dirEx = makeFolder(
      [{ name: 'TallPhone', width: 390, height: 1200 }],
      { version: 1, exceptions: [{ check: 'device-height', board: 'TallPhone', reason: 'Long flow' }] },
    )
    try {
      expect(lintDesign(dirEx).problems.filter((p) => p.rule === 'device-height')).toEqual([])
    } finally {
      rmSync(dirEx, { recursive: true, force: true })
    }
  })
})
