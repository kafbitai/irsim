import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findOverlaps, type PlacementRect } from '../src/lib/board-placement.mjs'
import { type SectionEntry, validateSections } from '../src/lib/canvas-layout'
import { formatRulesText, groupProblems, resolveDesignRules } from '../src/lib/design-rules.mjs'
import { lintDesign, readBoardMeta } from '../src/lib/lint-design.mjs'
import { parseBoard } from '../public/runtime/parse.js'

let base = ''
let dir = ''
// Boards default to their own spot on x so a test that does not care about placement does not
// report a gap problem it did not ask for. Position tests pass x and y.
let slot = 0

const html = (title: string, preview: unknown = { width: 800, height: 600 }, extra = '') =>
  `<html lang="en" dir="ltr"><head><title>${title}</title></head><body><board>${extra}</board>` +
  `<script type="text/x-board" data-props='${JSON.stringify(preview === null ? {} : { $preview: preview })}'></script></body></html>`

const board = (name: string, source = html(name)) => writeFileSync(join(dir, `${name}.html`), source)
const EMPTY = { overrides: { colors: {}, radius: {}, type: {} }, bindings: {} }
const canvas = (value: unknown) =>
  writeFileSync(join(dir, 'canvas.json'), typeof value === 'string' ? value : JSON.stringify({ ...EMPTY, ...(value as object) }))
const entry = (name: string, extra: object = {}) => ({
  name,
  title: name,
  x: slot++ * 900,
  y: 0,
  width: 800,
  height: 600,
  ...extra,
})
const at = (name: string, x: number, y: number, extra: object = {}) =>
  entry(name, { x, y, ...extra })
const page = (boards: object[], extra: object = {}) => ({ id: 'p', title: 'P', boards, ...extra })
const rules = (result = lintDesign(dir)) => result.problems.map((p) => p.rule)

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'irsim-lint-'))
  dir = join(base, 'design')
  mkdirSync(dir)
  slot = 0
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('lintDesign canvas.json', () => {
  it('passes a clean folder', () => {
    board('A')
    canvas({ version: 1, pages: [page([entry('A')])] })
    expect(lintDesign(dir)).toEqual({ ok: true, problems: [] })
  })

  it('warns when canvas.json is missing and boards exist', () => {
    board('A')
    const result = lintDesign(dir)
    expect(result.ok).toBe(true)
    expect(rules(result)).toContain('canvas-json-missing')
  })

  it('reports invalid JSON as an error', () => {
    canvas('{ nope')
    const result = lintDesign(dir)
    expect(result.ok).toBe(false)
    expect(rules(result)).toEqual(['canvas-json-invalid'])
  })

  it('checks version, page id, title and icon', () => {
    board('A')
    canvas({ version: 2, pages: [page([entry('A')], { title: '', icon: 'Not Kebab' }), page([], { title: 'Q' })] })
    expect(rules()).toEqual(expect.arrayContaining(['canvas-version', 'page-title', 'page-icon', 'page-id-duplicate']))
  })

  it('checks board name, file, duplicate, title and rect', () => {
    board('A')
    canvas({
      version: 1,
      pages: [
        page([entry('A'), entry('A'), entry('Gone'), entry('1bad'), entry('A', { width: 100, height: 10, x: 'z' })]),
        { id: 'q', title: 'Q', boards: [{ name: 'A', x: 1, y: 2 }] },
      ],
    })
    expect(new Set(rules())).toEqual(
      new Set(['board-name', 'board-file-missing', 'board-duplicate', 'board-rect', 'board-title']),
    )
  })

  it('warns about a board file no page lists', () => {
    board('A')
    board('B')
    canvas({ version: 1, pages: [page([entry('A')])] })
    const result = lintDesign(dir)
    expect(result.problems).toHaveLength(1)
    expect(result.problems[0]).toMatchObject({ rule: 'board-unlisted', severity: 'warning', file: 'B.html' })
  })

  it('reports worst-data-missing as a note and groups more than five boards', () => {
    const listBoard = (name: string, preview = { width: 800, height: 600 }, props: object = {}) =>
      `<html lang="en" dir="ltr"><head><title>${name}</title></head><body><board><sc-for list="{{rows}}" as="r"><div>{{r}}</div></sc-for></board>` +
      `<script type="text/x-board" data-props='${JSON.stringify({ ...props, $preview: preview })}'></script></body></html>`

    board('Covered', listBoard('Covered'))
    board('DefaultWorst', listBoard('DefaultWorst', { width: 800, height: 600 }, { data: { editor: 'enum', default: 'worst', options: ['demo', 'worst', 'empty'] } }))
    board('TinyPart', listBoard('TinyPart', { width: 280, height: 180 }))
    board('CompList', listBoard('CompList'))
    board('MissingOne', listBoard('MissingOne'))
    canvas({
      version: 1,
      pages: [
        page(
          [
            entry('Covered'),
            entry('CoveredWorst', { board: 'Covered', props: { data: 'worst' } }),
            entry('DefaultWorst'),
            entry('TinyPart', { width: 280, height: 180 }),
            entry('CompList', { section: 'components' }),
            entry('MissingOne'),
          ],
          { sections: [{ id: 'components', title: 'Components' }] },
        ),
      ],
    })
    const single = lintDesign(dir)
    expect(single.ok).toBe(true)
    const notes = single.problems.filter((p) => p.rule === 'worst-data-missing')
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({ severity: 'note', file: 'MissingOne.html' })

    for (const extra of ['M2', 'M3', 'M4', 'M5', 'M6']) board(extra, listBoard(extra))
    canvas({
      version: 1,
      pages: [
        page(
          [
            entry('Covered'),
            entry('CoveredWorst', { board: 'Covered', props: { data: 'worst' } }),
            entry('DefaultWorst'),
            entry('TinyPart', { width: 280, height: 180 }),
            entry('CompList', { section: 'components' }),
            entry('MissingOne'),
            entry('M2'),
            entry('M3'),
            entry('M4'),
            entry('M5'),
            entry('M6'),
          ],
          { sections: [{ id: 'components', title: 'Components' }] },
        ),
      ],
    })
    const grouped = lintDesign(dir)
    expect(grouped.ok).toBe(true)
    const groupedNotes = grouped.problems.filter((p) => p.rule === 'worst-data-missing')
    expect(groupedNotes).toHaveLength(1)
    expect(groupedNotes[0]?.message).toContain('6 screens with sc-for')
    expect(groupedNotes[0]?.message).toContain('and 1 more')
  })

  it('checks sections', () => {
    board('A')
    canvas({
      version: 1,
      pages: [
        page([entry('A', { section: 'nope' })], {
          sections: [
            { id: 's1', title: 'One', color: 'pink', x: 1 },
            { id: 's1', title: '' },
            { id: 's2', title: 'Two', parent: 'ghost' },
            { id: 'c1', title: 'C1', parent: 'c2' },
            { id: 'c2', title: 'C2', parent: 'c1' },
            { id: 'd1', title: 'D1' },
            { id: 'd2', title: 'D2', parent: 'd1' },
            { id: 'd3', title: 'D3', parent: 'd2' },
            { id: 'd4', title: 'D4', parent: 'd3' },
          ],
        }),
      ],
    })
    expect(new Set(rules())).toEqual(
      new Set([
        'section-missing',
        'section-color',
        'section-area',
        'section-id-duplicate',
        'section-title',
        'section-parent-missing',
        'section-cycle',
        'section-depth',
      ]),
    )
  })

  const lintSections = (sections: object[]) => {
    canvas({ version: 1, pages: [page([], { sections })] })
    return lintDesign(dir).problems.map(({ severity, path, rule, message }) => `${severity} ${path} ${rule}: ${message}`)
  }

  it.each([
    [{ mode: 'masonry' }, 'mode', 'section s has an unknown layout mode "masonry"'],
    [{ gap: 40 }, 'mode', 'section s has an unknown layout mode undefined'],
    [{ mode: 'wrap' }, 'gap', 'section s has a wrap layout without a gap'],
    [{ mode: 'grid', gap: '40' }, 'gap', 'the layout gap of section s must be a number from 0 to 400'],
    [{ mode: 'row', gap: -1 }, 'gap', 'the layout gap of section s must be a number from 0 to 400'],
    [{ mode: 'grid', columns: 0 }, 'columns', 'the layout columns of section s must be an integer from 1 to 20'],
    [{ mode: 'grid', columns: 2.5 }, 'columns', 'the layout columns of section s must be an integer from 1 to 20'],
  ])('reports the layout %j, which an edit on the canvas rejects with the same message', (layout, key, message) => {
    const section = { id: 's', title: 'S', layout }
    expect(lintSections([section])).toEqual([`error pages[0].sections[0].layout.${key} section-layout: ${message}`])
    expect(validateSections([section as SectionEntry])).toBe(message)
  })

  const area = { x: 0, y: 0, width: 900, height: 600 }
  it.each([
    [{ ...area, width: 0 }, '.width section-area', 'section s needs a width and height of at least 1'],
    [{ ...area, height: -5 }, '.height section-area', 'section s needs a width and height of at least 1'],
    [{ x: 0, y: 0 }, ' section-area', 'section s needs x, y, width and height together'],
    [{ ...area, width: '900' }, ' section-area', 'the area of section s must be finite numbers'],
    [{ color: 'pink' }, '.color section-color', 'section s has an unknown color "pink"'],
  ])('reports the section fields %j, which an edit on the canvas rejects with the same message', (fields, spot, message) => {
    const section = { id: 's', title: 'S', ...fields }
    expect(lintSections([section])).toEqual([`error pages[0].sections[0]${spot}: ${message}`])
    expect(validateSections([section as SectionEntry])).toBe(message)
  })

  it('accepts null for the color and the area, as the canvas does', () => {
    const section = { id: 's', title: 'S', color: null, x: null, y: null, width: null, height: null }
    expect(lintSections([section])).toEqual([])
    expect(validateSections([section])).toBeNull()
  })

  it('reports a parent cycle on the sections in it, and not on a section under it', () => {
    const sections = [
      { id: 'a', title: 'A', parent: 'b' },
      { id: 'b', title: 'B', parent: 'a' },
      { id: 'under', title: 'Under', parent: 'a' },
      { id: 'self', title: 'Self', parent: 'self' },
    ]
    expect(lintSections(sections)).toEqual([
      'error pages[0].sections[0].parent section-cycle: section a is its own ancestor',
      'error pages[0].sections[1].parent section-cycle: section b is its own ancestor',
      'error pages[0].sections[3].parent section-cycle: section self is its own ancestor',
    ])
    expect(validateSections(sections)).toBe('section a is its own ancestor')
  })

  it('accepts every layout the canvas accepts', () => {
    const layouts = [
      { mode: 'wrap', gap: 0 },
      { mode: 'grid', gap: 400, columns: 20 },
      { mode: 'grid', gap: 12.5, columns: 1 },
      ...['grid', 'free', 'row', 'column', 'flow'].map((mode) => ({ mode })),
      null,
    ]
    const sections = layouts.map((layout, at) => ({ id: `s${at}`, title: 'S', layout }))
    expect(lintSections(sections)).toEqual([])
    expect(validateSections(sections as SectionEntry[])).toBeNull()
  })

  it('warns, and does not fail, for a board smaller than the resize minimum', () => {
    board('A')
    canvas({ version: 1, pages: [page([entry('A', { width: 100, height: 100 })])] })
    const result = lintDesign(dir)
    const rects = result.problems.filter((p) => p.rule === 'board-rect')
    expect(rects.map((p) => p.severity)).toEqual(['warning', 'warning'])
    expect(result.ok).toBe(true)
  })

  it('reproduces the hand written incident: boards with only name, x, y', () => {
    board('A')
    board('B')
    canvas({ version: 1, pages: [{ id: 'p', title: 'P', boards: [{ name: 'A', x: 0, y: 0 }, { name: 'B', x: 900, y: 0 }] }] })
    const result = lintDesign(dir)
    expect(result.ok).toBe(false)
    const found = result.problems.map((p) => `${p.rule}:${p.path}`)
    expect(found).toContain('board-title:pages[0].boards[0].title')
    expect(found).toContain('board-rect:pages[0].boards[1].width')
    expect(found).toContain('board-rect:pages[0].boards[1].height')
  })

  it('sorts problems by file then path', () => {
    board('A', '<html><x-dc></x-dc></html>')
    canvas({ version: 1, pages: [page([entry('A', { width: 1, height: 1 })])] })
    const keys = lintDesign(dir).problems.map((p) => `${p.file}|${p.path}`)
    expect(keys).toEqual([...keys].sort())
  })
})

describe('lintDesign frame overlaps', () => {
  // Two boards of one page, the second at `spot`, both 800x600.
  const pair = (spot: { x: number; y: number }) => {
    board('A')
    board('B')
    canvas({ version: 1, pages: [page([at('A', 0, 0), at('B', spot.x, spot.y)])] })
    return lintDesign(dir).problems.filter((p) => p.rule === 'board-overlap')
  }

  it.each([
    ['edge to edge on x', { x: 800, y: 0 }, 0],
    ['1 px into each other on x', { x: 799, y: 0 }, 1],
    ['80 px clear on x', { x: 880, y: 0 }, 0],
    ['the same spot', { x: 0, y: 0 }, 1],
    ['edge to edge below', { x: 0, y: 600 }, 0],
    ['1 px into each other below', { x: 0, y: 599 }, 1],
    ['overlapping on x and clear on y', { x: 100, y: 700 }, 0],
    ['clear on x and overlapping on y', { x: 900, y: 100 }, 0],
    ['corner to corner at negative positions', { x: -800, y: -600 }, 0],
    ['1 px into each other at negative positions', { x: -799, y: -599 }, 1],
  ])('reports the pair %s as %i overlap problems', (_case, spot, expected) => {
    expect(pair(spot)).toHaveLength(expected)
  })

  it('reports every pair of a stacked page once, at the later board, and still passes', () => {
    board('A')
    board('B')
    board('C')
    canvas({
      version: 1,
      pages: [page([at('A', 0, 0), at('B', 10, 0), at('C', 20, 0)])],
    })
    // A person can drop a frame on top of another, so a covered frame warns and does not fail the folder.
    expect(lintDesign(dir).ok).toBe(true)
    const found = lintDesign(dir).problems.filter((p) => p.rule === 'board-overlap')
    expect(found.map((p) => p.path)).toEqual([
      'pages[0].boards[1]',
      'pages[0].boards[2]',
      'pages[0].boards[2]',
    ])
    expect(found[0]).toMatchObject({
      severity: 'warning',
      message: expect.stringContaining('boards A and B cover'),
      fix: expect.stringContaining('Arrange'),
    })
  })

  it('leaves a board whose rect is not four positive numbers to board-rect', () => {
    board('A')
    board('B')
    canvas({ version: 1, pages: [page([at('A', 0, 0), at('B', 0, 0, { width: 0, height: 'tall' })])] })
    const found = lintDesign(dir).problems
    expect(found.filter((p) => p.rule === 'board-overlap')).toEqual([])
    // Sorted by path, so height lands before width.
    expect(found.filter((p) => p.rule === 'board-rect').map((p) => p.path)).toEqual([
      'pages[0].boards[1].height',
      'pages[0].boards[1].width',
    ])
  })

  it('does not compare boards of different pages', () => {
    board('A')
    board('B')
    canvas({
      version: 1,
      pages: [page([at('A', 0, 0)]), { id: 'q', title: 'Q', boards: [at('B', 0, 0)] }],
    })
    expect(rules().filter((rule) => rule === 'board-overlap')).toEqual([])
  })

  it('flags the pairs the canvas itself treats as covering each other', () => {
    const rects: PlacementRect[] = [
      { name: 'A', x: 0, y: 0, width: 800, height: 600 },
      { name: 'B', x: 700, y: 200, width: 400, height: 300 },
      { name: 'C', x: 1600, y: 0, width: 300, height: 200 },
      { name: 'D', x: -500, y: 900, width: 1200, height: 200 },
      { name: 'E', x: 300, y: 1050, width: 200, height: 90 },
    ]
    for (const rect of rects) board(rect.name)
    canvas({ version: 1, pages: [page(rects.map((rect) => at(rect.name, rect.x, rect.y, rect)))] })
    const pairs = lintDesign(dir).problems
      .filter((p) => p.rule === 'board-overlap')
      .map((p) => /boards \S+ and \S+ cover/.exec(p.message)?.[0])
    // Gap 0 is the same question: the frames that share area. A rule that drifted from the canvas
    // predicate fails here rather than in a review.
    expect(pairs).toEqual(
      findOverlaps(rects, 0).map(([first, second]) => `boards ${first} and ${second} cover`),
    )
  })
})

describe('lintDesign board files', () => {
  it('warns about the legacy name and both forms', () => {
    writeFileSync(join(dir, 'Old.dc.html'), html('Old'))
    board('Twin')
    writeFileSync(join(dir, 'Twin.dc.html'), html('Twin'))
    canvas({ version: 1, pages: [page([entry('Old'), entry('Twin')])] })
    const result = lintDesign(dir)
    expect(result.ok).toBe(true)
    expect(rules(result)).toEqual(expect.arrayContaining(['board-legacy-name', 'board-both-forms']))
  })

  it('requires a title tag and a script with valid JSON', () => {
    board('NoTitle', '<html><head></head><body><x-dc></x-dc><script type="text/x-dc" data-props=\'{}\'></script></body></html>')
    board('Static', '<html><head><title>x</title></head><body><x-dc></x-dc></body></html>')
    board('BadJson', '<html><head><title>x</title></head><body><x-dc></x-dc><script type="text/x-dc" data-props=\'{bad\'></script></body></html>')
    canvas({ version: 1, pages: [page([entry('NoTitle'), entry('Static'), entry('BadJson')])] })
    const result = lintDesign(dir)
    expect(result.problems.filter((p) => p.rule === 'board-title-tag').map((p) => p.file)).toEqual(['NoTitle.html'])
    expect(result.problems.filter((p) => p.rule === 'board-script').map((p) => p.file)).toEqual(['BadJson.html'])
  })

  it('warns when the preview size is missing', () => {
    board('A', html('A', null))
    canvas({ version: 1, pages: [page([entry('A')])] })
    expect(rules()).toEqual(['board-preview'])
  })

  it('reports an import of a board without a file', () => {
    board('A', html('A', { width: 800, height: 600 }, '<dc-import name="Ghost"></dc-import><dc-import name="B"></dc-import>'))
    board('B')
    canvas({ version: 1, pages: [page([entry('A'), entry('B')])] })
    const found = lintDesign(dir).problems.filter((p) => p.rule === 'board-import-missing')
    expect(found).toHaveLength(1)
    expect(found[0]?.message).toContain('Ghost')
  })

  it('reports a missing import written as <import name="Ghost">', () => {
    board('A', html('A', { width: 800, height: 600 }, '<import name="Ghost"></import>'))
    canvas({ version: 1, pages: [page([entry('A')])] })
    const found = lintDesign(dir).problems.filter((p) => p.rule === 'board-import-missing')
    expect(found).toHaveLength(1)
    expect(found[0]?.message).toContain('Ghost')
    expect(found[0]?.fix).toBe('create Ghost.html or remove the import')
  })

  it('warns for the legacy format and passes the current format', () => {
    writeFileSync(
      join(dir, 'Old.html'),
      '<html lang="en" dir="ltr"><head><title>Old</title></head><body><x-dc></x-dc>' +
        '<script type="text/x-dc" data-dc-script data-props=\'{"$preview":{"width":800,"height":600}}\'></script></body></html>',
    )
    board('Modern')
    canvas({ version: 1, pages: [page([entry('Old'), entry('Modern')])] })
    const found = lintDesign(dir).problems.filter((p) => p.rule === 'board-legacy-format')
    expect(found.map((p) => p.file)).toEqual(['Old.html'])
    expect(found[0]).toMatchObject({
      severity: 'warning',
      message: 'Old.html uses the legacy board format (dc-import, x-dc, text/x-dc, data-dc-script or DCLogic)',
      fix: 'irsim lint --fix rewrites it',
    })
  })

  it('asks for a hand edit of a script tag that --fix keeps as written', () => {
    writeFileSync(
      join(dir, 'Old.html'),
      '<html lang="en" dir="ltr"><head><title>Old</title></head><body><board></board>' +
        '<script type="text/x-dc" data-props=\'{"$preview":{"width":800,"height":600}}\'></script></body></html>',
    )
    canvas({ version: 1, pages: [page([entry('Old')])] })
    const found = lintDesign(dir).problems.filter((p) => p.rule === 'board-legacy-format')
    expect(found.map((p) => p.fix)).toEqual([
      'irsim lint --fix rewrites only type="text/x-dc" data-dc-script: write type="text/x-board" in this <script> by hand, then approve the board again',
    ])
  })

  it('reports exactly the props that <import> drops, with a name that arrives', () => {
    const attributeOf = (key: string) => key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
    const keys = [
      'name', 'hintSize', 'hintPlaceholderVal',
      'nameValue', 'names', 'hint', 'hintText', 'hintPlaceholder', 'style', 'class', 'id', 'title', 'dir',
    ]
    const received = (props: string[]) => {
      const attributes = [{ name: 'name', value: 'A' }]
      for (const key of props) if (key !== 'name') attributes.push({ name: attributeOf(key), value: 'x' })
      const node = {
        nodeType: 1,
        localName: 'import',
        childNodes: [],
        attributes,
        getAttribute: (attr: string) => attributes.find((item) => item.name === attr)?.value ?? null,
      }
      const root = { nodeType: 1, localName: 'board', childNodes: [node] }
      const doc = { querySelector: (selector: string) => (selector === 'board, x-dc' ? root : null) }
      const [parsed] = parseBoard(doc as unknown as Document).template
      const names = parsed?.type === 'import' ? parsed.props.map((prop) => prop.name) : []
      return props.filter((key) => names.includes(attributeOf(key)))
    }
    const dropped = keys.filter((key) => !received(keys).includes(key))
    expect(dropped).toEqual(['name', 'hintSize', 'hintPlaceholderVal'])

    const declared = Object.fromEntries(keys.map((key) => [key, { editor: 'text' }]))
    board(
      'A',
      `<html lang="en" dir="ltr"><head><title>A</title></head><body><board></board>` +
        `<script type="text/x-board" data-props='${JSON.stringify({ $preview: { width: 800, height: 600 }, ...declared })}'></script></body></html>`,
    )
    canvas({ version: 1, pages: [page([entry('A')])] })
    const found = lintDesign(dir).problems.filter((p) => p.rule === 'board-prop-reserved')
    expect(found.map((p) => [p.severity, /prop "([^"]+)"/.exec(p.message)?.[1]])).toEqual(
      dropped.map((key) => ['error', key]),
    )
    const suggested = found.map((p) => /for example to (\w+)/.exec(p.fix ?? '')?.[1] ?? '')
    expect(received(suggested)).toEqual(suggested)
  })

  it('checks the root language only when boardLanguage is en', () => {
    board('A', '<html><head><title>A</title></head><body><board></board><script type="text/x-board" data-props=\'{"$preview":{"width":800,"height":600}}\'></script></body></html>')
    canvas({ version: 1, pages: [page([entry('A')])] })
    expect(rules()).toEqual([])
    writeFileSync(join(base, '.irsim.json'), JSON.stringify({ boardLanguage: 'en' }))
    expect(rules()).toEqual(['board-root-lang'])
    writeFileSync(join(base, '.irsim.json'), JSON.stringify({ boardLanguage: 'ar' }))
    expect(rules()).toEqual([])
  })
})

describe('lintDesign canvas shape and board templates', () => {
  it('requires overrides and bindings, and names irsim build when they are absent', () => {
    board('A')
    canvas({ version: 1, pages: [page([entry('A')])], overrides: undefined, bindings: undefined })
    const result = lintDesign(dir)
    expect(result.ok).toBe(false)
    const found = result.problems.filter((p) => p.rule === 'canvas-overrides' || p.rule === 'canvas-bindings')
    expect(found.map((p) => `${p.rule}:${p.path}:${p.severity}`)).toEqual([
      'canvas-bindings:bindings:error',
      'canvas-overrides:overrides:error',
    ])
    expect(found.every((p) => p.fix === 'run irsim build')).toBe(true)
  })

  it('names the exact JSON when overrides or bindings are malformed', () => {
    board('A')
    canvas({ version: 1, pages: [page([entry('A')])], overrides: { colors: {}, radius: 1, type: {} }, bindings: { a: 1 } })
    const found = lintDesign(dir).problems.filter((p) => p.rule === 'canvas-overrides' || p.rule === 'canvas-bindings')
    expect(found.find((p) => p.rule === 'canvas-overrides')?.fix).toContain('{"colors": {}, "radius": {}, "type": {}}')
    expect(found.find((p) => p.rule === 'canvas-bindings')?.fix).toContain('{}')
  })

  it('reports a page without a boards array', () => {
    canvas({ version: 1, pages: [{ id: 'p', title: 'P' }] })
    const found = lintDesign(dir).problems.filter((p) => p.rule === 'page-boards')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ severity: 'error', path: 'pages[0].boards' })
  })

  it('finds the script by its type in any attribute order and single quotes', () => {
    board('A', "<html><head><title>A</title></head><body><x-dc></x-dc><script data-props='{bad' type='text/x-dc'></script></body></html>")
    canvas({ version: 1, pages: [page([entry('A')])] })
    expect(lintDesign(dir).problems.filter((p) => p.rule === 'board-script')).toHaveLength(1)
  })

  it('reports a board file without a board element', () => {
    board('A', '<html><head><title>A</title></head><body><script type="text/x-board" data-props=\'{"$preview":{"width":800,"height":600}}\'></script></body></html>')
    canvas({ version: 1, pages: [page([entry('A')])] })
    expect(rules()).toEqual(['board-template'])
  })

  it('accepts a <board> root', () => {
    board('A', '<html lang="en" dir="ltr"><head><title>A</title></head><body><board></board><script type="text/x-board" data-props=\'{"$preview":{"width":800,"height":600}}\'></script></body></html>')
    canvas({ version: 1, pages: [page([entry('A')])] })
    expect(lintDesign(dir).problems.filter((p) => p.rule === 'board-template')).toEqual([])
  })

  it('reads $preview from a text/x-board script', () => {
    board('A', '<html><head><title>A</title></head><body><board></board><script type="text/x-board" data-props=\'{"$preview":{"width":800,"height":600}}\'></script></body></html>')
    canvas({ version: 1, pages: [page([entry('A')])] })
    expect(rules()).toEqual([])
  })

  it('reads boardLanguage from the nearest .irsim.json above the design folder', () => {
    const nested = join(base, 'a', 'b', 'design')
    mkdirSync(nested, { recursive: true })
    writeFileSync(join(nested, 'A.html'), '<html><head><title>A</title></head><body><board></board></body></html>')
    writeFileSync(join(nested, 'canvas.json'), JSON.stringify({ version: 1, pages: [page([entry('A')])], ...EMPTY }))
    writeFileSync(join(base, '.irsim.json'), JSON.stringify({ boardLanguage: 'en' }))
    expect(rules(lintDesign(nested))).toEqual(['board-root-lang'])
    writeFileSync(join(base, 'a', '.irsim.json'), JSON.stringify({ boardLanguage: 'ar' }))
    expect(rules(lintDesign(nested))).toEqual([])
  })
})

describe('readBoardMeta', () => {
  it('reads title and preview size, with defaults', () => {
    expect(readBoardMeta(html('T &amp; U', { width: 500, height: 300 }))).toEqual({ title: 'T & U', width: 500, height: 300 })
    expect(readBoardMeta(html('T', null))).toEqual({ title: 'T', width: 1440, height: 900 })
  })
})

describe('lintDesign design rules', () => {
  const TOKENS = '.root{--ink:#14161a;--card:#ffffff;--play:#2563eb;--radius-md:8px}'
  const DARK = '.root.dark{--ink:#ecece8;--card:#1a1b1e;--play:#60a5fa}'
  const LOGIC = "return { themeClass: this.props.theme === 'dark' ? 'dark' : '' }"
  const themed = (name: string, css: string, markup = '', script = LOGIC) => {
    const props = JSON.stringify({ theme: { options: ['light', 'dark'] }, $preview: { width: 800, height: 600 } })
    board(name, `<html><head><title>${name}</title></head><body><board><helmet><style>${css}</style></helmet>${markup}</board>` +
      `<script type="text/x-board" data-props='${props}'>${script}</script></body></html>`)
  }
  const found = (rule: string) => lintDesign(dir).problems.filter((p) => p.rule === rule)
  const files = (rule: string) => found(rule).map((p) => p.file)

  it('names each raw value that has a token, as one warning per board', () => {
    themed('A', TOKENS + DARK + '.x{color:#14161A;border-radius:0.5rem}', '<p style="background: white">Hi</p>', `${LOGIC}; const tone = '#2563eb'`)
    const problems = found('board-raw-value')
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ severity: 'warning', file: 'A.html' })
    for (const text of ['#14161A (--ink)', '0.5rem (--radius-md)', 'white (--card)', '#2563eb (--play)']) {
      expect(problems[0]?.message).toContain(text)
    }
    expect(lintDesign(dir).ok).toBe(true)
  })

  it.each([
    ['a value no token holds', '<p style="color: #d97757; border-radius: 3px; box-shadow: 0 1px 2px rgba(0,0,0,0.1)"></p>'],
    ['SVG artwork', '<svg style="color: #2563eb"><path fill="#2563eb"/></svg>'],
    ['the fallback of a token', '<p style="color: var(--play, #2563eb)"></p>'],
    ['a color written as text', '<p>The ink is #14161a</p>'],
    ['white text on a solid color', '<p style="color: #ffffff"></p>'],
    ['a white resize handle', '<i style="width: 8px; height: 8px; background: #ffffff"></i>'],
    ['a mask', '<p style="mask-image: linear-gradient(#14161a, transparent)"></p>'],
    ['a comment', '<!-- <p style="color: #2563eb"></p> -->'],
  ])('does not report %s', (_, markup) => {
    themed('A', TOKENS + DARK, markup)
    expect(files('board-raw-value')).toEqual([])
  })

  it('does not report the swatch list of a palette board', () => {
    themed('A', TOKENS + DARK, '', `${LOGIC}; const list = [{ name: 'play', value: '#2563eb' }]`)
    expect(files('board-raw-value')).toEqual([])
  })

  it('reports a board whose color tokens have no dark value, and not after they get one', () => {
    themed('Good', TOKENS + DARK)
    themed('Composer', TOKENS)
    expect(files('board-theme')).toEqual(['Composer.html'])
    themed('Composer', TOKENS + DARK)
    expect(files('board-theme')).toEqual([])
  })

  it('reports one token that misses its dark value, and keeps a token with one color in both themes', () => {
    themed('Good', TOKENS + DARK + '.root{--brand:#d97757}')
    themed('Partial', TOKENS + '.root{--brand:#d97757}.root.dark{--ink:#ecece8;--card:#1a1b1e}')
    expect(found('board-theme').map((p) => p.message)).toEqual(['Partial.html has one value for both themes in --play'])
  })

  it('reports a board that is the only one and never uses its theme option', () => {
    themed('A', '.x{color:#123456}', '', '')
    expect(files('board-theme')).toEqual(['A.html'])
  })

  it('reports an import without the theme, and accepts both themes side by side', () => {
    themed('Pill', TOKENS + DARK)
    themed('Lost', '', '<import name="Pill"></import>')
    themed('Fixed', '', '<import name="Pill" theme="light"></import>')
    themed('Both', '', '<import name="Pill" theme="light"></import><import name="Pill" theme="dark"></import>')
    themed('Passed', '', '<import name="Pill" theme="{{theme}}"></import>')
    expect(files('board-theme')).toEqual(['Fixed.html', 'Lost.html'])
  })

  it('accepts a dark value written as another token or with !important', () => {
    themed('Good', TOKENS + DARK)
    themed('Linked', `${TOKENS}.root.dark{--ink:var(--night);--card:#1a1b1e !important;--play:color-mix(in srgb, red, blue)}`)
    expect(files('board-theme')).toEqual([])
  })

  it('reads a theme option in camelCase from its kebab-case attribute', () => {
    const props = JSON.stringify({ colorScheme: { options: ['light', 'dark'] } })
    const parts = (markup: string) =>
      `<title>x</title><board><style>${TOKENS}${DARK}</style>${markup}</board><script type="text/x-board" data-props='${props}'></script>`
    board('Pill', parts(''))
    board('Passed', parts('<import name="Pill" color-scheme="{{colorScheme}}"></import>'))
    board('Lost', parts('<import name="Pill"></import>'))
    expect(files('board-theme')).toEqual(['Lost.html'])
  })

  it('asks for a theme option only in a folder that has both themes', () => {
    board('Plain')
    expect(files('board-theme')).toEqual([])
    themed('Good', TOKENS + DARK)
    expect(files('board-theme')).toEqual(['Plain.html'])
  })

  it('reads the tokens and the dark values of design/shared', () => {
    mkdirSync(join(dir, 'shared'))
    writeFileSync(join(dir, 'shared', 'tokens.css'), `${TOKENS}@media (prefers-color-scheme: dark){.root{--ink:#ecece8;--card:#1a1b1e;--play:#60a5fa}}`)
    themed('A', TOKENS, '<p style="color: #2563eb"></p>')
    expect(files('board-raw-value')).toEqual(['A.html'])
    expect(files('board-theme')).toEqual([])
  })

  it('skips a rule that is off or deleted in rules.json', () => {
    themed('Good', TOKENS + DARK)
    themed('Bad', TOKENS, '<p style="color: #2563eb"></p>')
    const save = (list: object[]) => writeFileSync(join(dir, 'rules.json'), JSON.stringify({ version: 1, rules: list }))
    save([{ id: 'use-design-tokens-only', enabled: false }, { id: 'support-light-dark-themes', enabled: true, enforcement: 'agent-only' }])
    expect([files('board-raw-value'), files('board-theme')]).toEqual([[], ['Bad.html']])
    save([])
    expect([files('board-raw-value'), files('board-theme')]).toEqual([[], []])
  })

  it('uses checks levels, note severity, and rule severity overrides', () => {
    themed('Good', TOKENS + DARK)
    themed('Bad', TOKENS, '<p style="color: #2563eb"></p>')
    // Checks override supports string levels and objects with options.
    writeFileSync(
      join(dir, 'rules.json'),
      JSON.stringify({
        version: 1,
        checks: {
          'board-raw-value': { level: 'error' },
          'board-theme': 'note',
        },
      }),
    )
    const result = lintDesign(dir)
    expect(result.ok).toBe(false)
    expect(found('board-raw-value')[0]?.severity).toBe('error')
    expect(found('board-theme')[0]?.severity).toBe('note')

    // When checks is omitted, rule.severity drives the level (guidance -> note).
    writeFileSync(
      join(dir, 'rules.json'),
      JSON.stringify({
        version: 1,
        rules: [
          { id: 'use-design-tokens-only', enabled: true, severity: 'guidance' },
          { id: 'support-light-dark-themes', enabled: true, severity: 'error' },
        ],
      }),
    )
    const fromRules = lintDesign(dir)
    expect(fromRules.ok).toBe(false)
    expect(found('board-raw-value')[0]?.severity).toBe('note')
    expect(found('board-theme')[0]?.severity).toBe('error')

    // Note level does not fail lint.
    writeFileSync(
      join(dir, 'rules.json'),
      JSON.stringify({ version: 1, checks: { 'board-raw-value': 'note', 'board-theme': 'off' } }),
    )
    expect(lintDesign(dir).ok).toBe(true)
    expect(found('board-raw-value')[0]?.severity).toBe('note')
    expect(found('board-theme')).toEqual([])
  })

  it('suppresses matching exceptions and reports unused or reasonless ones', () => {
    themed('Good', TOKENS + DARK)
    themed('Bad', TOKENS, '<p style="color: #2563eb"></p>')
    writeFileSync(
      join(dir, 'rules.json'),
      JSON.stringify({
        version: 1,
        exceptions: [
          { check: 'board-raw-value', board: 'Bad', match: '#2563eb', reason: 'Brand swatch' },
          { check: 'board-theme', board: 'Missing', reason: 'Old exception' },
          { check: 'board-raw-value', board: 'Bad', match: '#000000' },
          { check: 'tap-size', board: 'MapScreen', match: 'pin', reason: 'Future check' },
        ],
      }),
    )
    expect(found('board-raw-value')).toEqual([])
    expect(found('board-theme').map((p) => p.file)).toEqual(['Bad.html'])
    const unused = found('exception-unused')
    expect(unused.map((p) => p.path)).toEqual(['exceptions[1]', 'exceptions[2]'])
    expect(found('exception-no-reason').map((p) => p.path)).toEqual(['exceptions[2]'])
  })

  it('takes the WCAG criteria of a check from irsim and not from rules.json', () => {
    writeFileSync(
      join(dir, 'rules.json'),
      JSON.stringify({
        version: 1,
        checks: { 'text-contrast': { level: 'error', wcag: '1.1.1' }, custom: { level: 'note', wcag: '1.1.1' } },
      }),
    )
    const { checks } = resolveDesignRules(dir)
    expect(checks['text-contrast']?.wcag).toEqual(['1.4.3 AA'])
    expect(checks.custom?.wcag).toBeUndefined()
  })

  it('resolves defaults, formats rules text, and groups problems by source', () => {
    const resolved = resolveDesignRules(dir)
    expect(resolved.exists).toBe(false)
    expect(resolved.checks['board-raw-value']?.level).toBe('warning')
    expect(resolved.checks['board-theme']?.level).toBe('warning')
    expect(resolved.checks['text-contrast']?.level).toBe('warning')
    expect(resolved.checks['tap-size']?.level).toBe('warning')
    expect(resolved.summary).toBe('Rules: 43 checks on, 0 off, 0 exceptions.')
    expect(formatRulesText(resolved)).toContain('No design/rules.json found')

    const grouped = groupProblems([
      { severity: 'warning', file: 'A.html', path: '', rule: 'text-contrast', message: 'Low contrast', fix: 'fix', source: 'Chip:12' },
      { severity: 'warning', file: 'B.html', path: '', rule: 'text-contrast', message: 'Low contrast', fix: 'fix', source: 'Chip:12' },
      { severity: 'warning', file: 'C.html', path: '', rule: 'board-unlisted', message: 'Unlisted', fix: 'fix' },
    ])
    expect(grouped).toHaveLength(2)
    expect(grouped[0]?.message).toBe('Low contrast (seen on 2 boards)')
    expect(grouped[0]?.boards).toEqual(['A.html', 'B.html'])
    expect(grouped[1]?.message).toBe('Unlisted')
  })
})

describe('lintDesign board links', () => {
  const linked = (markup: string, script = '') =>
    `<html lang="en" dir="ltr"><head><title>A</title></head><body><board>${markup}</board><script type="text/x-board" data-props='{"$preview":{"width":800,"height":600}}'>${script}</script></body></html>`
  const dead = () => lintDesign(dir).problems.filter((p) => p.rule === 'board-dead-link')

  it('warns once per board and names the links', () => {
    board('A', linked('<a class="tab"\n href="/admin/settings">x</a><nav><a href=/admin/users>y</a></nav><a href="/admin/settings">z</a>'))
    canvas({ version: 1, pages: [page([entry('A')])] })
    const result = lintDesign(dir)
    expect(result.ok).toBe(true)
    expect(result.problems).toEqual([
      {
        severity: 'warning',
        file: 'A.html',
        path: '',
        rule: 'board-dead-link',
        message: 'A.html has links that open no board in Play mode: /admin/settings, /admin/users',
        fix: expect.stringMatching(/href="BoardName\.html".*onClick="\{\{handler\}\}".*preventDefault/),
      },
    ])
  })

  it('warns about a link to a board that does not exist, and accepts a state frame of canvas.json', () => {
    board('Cart', linked(''))
    board('A', linked('<a href="Cart.html">x</a><a href="CartEmpty.html">y</a><a href="Gone.html">z</a>'))
    canvas({ version: 1, pages: [page([entry('A'), entry('Cart'), entry('CartEmpty', { board: 'Cart', props: {} })])] })
    expect(dead().map((p) => p.message)).toEqual(['A.html has links that open no board in Play mode: Gone.html'])
  })

  it.each([
    ['a board link', '<a href="A.html">x</a><a href="./A.dc.html?tab=1#top">x</a><a href="/sub/A.html">x</a>'],
    ['an anchor in the page', '<a href="#">x</a><a href="#plans">x</a><a href="?tab=1">x</a><a href="">x</a>'],
    ['a link without href', '<a data-href="/admin">x</a><a>x</a>'],
    ['an external link', '<a href="https://example.com/a">x</a><a href="//example.com/a">x</a><a href="mailto:a@b.c">x</a><a href="tel:+123">x</a>'],
    ['a shared file', '<a href="shared/guide.txt">x</a>'],
    ['a link with a handler', '<a href="/admin" onClick="{{open}}">x</a>'],
    ['a link inside an element with a handler', '<nav onClick="{{open}}"><ul><li><img src="x"><a href="/admin">x</a></li></ul></nav>'],
    ['a link around an element with a handler', '<a href="/admin"><span onClick="{{open}}">x</span></a>'],
    ['a link with a template value', '<a href="{{to}}">x</a><a href="/admin/{{id}}">x</a>'],
    ['a comment', '<!-- <a href="/admin">x</a> -->'],
  ])('does not report %s', (_, markup) => {
    board('A', linked(markup))
    expect(dead()).toEqual([])
  })

  it('does not report a board whose script listens for clicks', () => {
    board('A', linked('<a href="/admin">x</a>', "root.addEventListener('click', (event) => event.preventDefault())"))
    expect(dead()).toEqual([])
  })

  it('reports a link after an element with a handler', () => {
    board('A', linked('<div onClick="{{open}}"><br>x</div><a href="/admin">x</a>'))
    expect(dead()).toHaveLength(1)
  })
})

describe('lint-design copies', () => {
  it('keeps bin and app copies byte-equal', () => {
    const root = resolve(import.meta.dirname, '..', '..')
    const a = readFileSync(join(root, 'bin', 'lib', 'lint-design.mjs'))
    const b = readFileSync(join(root, 'app', 'src', 'lib', 'lint-design.mjs'))
    expect(a.equals(b)).toBe(true)
  })
})

describe('lintDesign plain html and entities', () => {
  it('reports board-file-missing for an entry whose Name.html is not a board', () => {
    writeFileSync(join(dir, 'Notes.html'), '<html><body>plain page</body></html>')
    canvas({ version: 1, pages: [page([entry('Notes')])] })
    const result = lintDesign(dir)
    expect(result.ok).toBe(false)
    expect(result.problems.some((p) => p.rule === 'board-file-missing' && p.severity === 'error')).toBe(true)
  })

  it('decodes numeric entities in data-props', () => {
    board('A', '<html lang="en" dir="ltr"><head><title>A</title></head><body><board></board><script type="text/x-board" data-props="{&#34;$preview&#34;:{&#x22;width&#x22;:800,&#34;height&#34;:600}}"></script></body></html>')
    canvas({ version: 1, pages: [page([entry('A')])] })
    expect(lintDesign(dir)).toEqual({ ok: true, problems: [] })
  })
})
