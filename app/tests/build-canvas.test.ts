import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const LAUNCHER = resolve(__dirname, '../../bin/irsim')

type Canvas = {
  pages: { id: string; title: string; boards: { name: string; title: string; x: number; y: number; width: number; height: number }[] }[]
  overrides: unknown
  bindings: unknown
}

let dir = ''

const board = (title: string, size?: { width: number; height: number }) =>
  `<html><head><title>${title}</title></head><body>` +
  `<script type="text/x-dc" data-props='${JSON.stringify(size ? { $preview: size } : {})}'></script>` +
  `</body></html>`

const add = (name: string, title: string, size?: { width: number; height: number }) =>
  writeFileSync(join(dir, `${name}.dc.html`), board(title, size))

const run = () =>
  execFileSync('node', [LAUNCHER, 'build', '--design-dir', dir], { encoding: 'utf8' })

const canvas = (): Canvas => JSON.parse(readFileSync(join(dir, 'canvas.json'), 'utf8')) as Canvas

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'irsim-build-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('irsim build', () => {
  it('puts a new board on the unsorted page with its title and preview size', () => {
    add('Leads', 'Leads screen', { width: 800, height: 600 })
    add('Home', 'Home')
    const output = run()
    expect(output).toBe(`wrote ${join(dir, 'canvas.json')}: 1 pages, 2 boards\n`)
    const [page] = canvas().pages
    expect(page?.id).toBe('unsorted')
    expect(page?.title).toBe('Unsorted')
    expect(page?.boards).toEqual([
      { name: 'Home', title: 'Home', x: 0, y: 0, width: 1440, height: 900 },
      { name: 'Leads', title: 'Leads screen', x: 1520, y: 0, width: 800, height: 600 },
    ])
  })

  it('reads the preview size of a board in the current format', () => {
    writeFileSync(
      join(dir, 'Leads.html'),
      `<html><head><title>Leads</title></head><body><board></board>` +
        `<script type="text/x-board" data-props='{"$preview":{"width":800,"height":600}}'></script></body></html>`,
    )
    run()
    expect(canvas().pages[0]?.boards[0]).toMatchObject({ name: 'Leads', width: 800, height: 600 })
  })

  it('reads the preview size when type uses single quotes or follows data-props', () => {
    writeFileSync(
      join(dir, 'Single.html'),
      `<html><head><title>Single</title></head><body><board></board>` +
        `<script type='text/x-board' data-props='{"$preview":{"width":400,"height":300}}'></script></body></html>`,
    )
    writeFileSync(
      join(dir, 'Reordered.html'),
      `<html><head><title>Reordered</title></head><body><board></board>` +
        `<script data-props='{"$preview":{"width":500,"height":350}}' type="text/x-board"></script></body></html>`,
    )
    run()
    const boards = canvas().pages[0]?.boards ?? []
    expect(boards.find((b) => b.name === 'Single')).toMatchObject({ width: 400, height: 300 })
    expect(boards.find((b) => b.name === 'Reordered')).toMatchObject({ width: 500, height: 350 })
  })

  it('wraps to a new row at 12000 wide', () => {
    for (const name of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']) add(name, name)
    run()
    const boards = canvas().pages[0]?.boards ?? []
    expect(boards.find((b) => b.name === 'H')).toMatchObject({ x: 0, y: 980 })
    expect(boards.find((b) => b.name === 'G')).toMatchObject({ x: 9120, y: 0 })
  })

  it('puts a board without x and y under the existing boards of the unsorted page', () => {
    add('Leads', 'Leads', { width: 800, height: 600 })
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'unsorted',
            title: 'Unsorted',
            boards: [{ name: 'Leads', title: 'Leads', x: 100, y: 50, width: 800, height: 600 }],
          },
        ],
      }),
    )
    add('Reports', 'Reports', { width: 800, height: 600 })
    run()
    const boards = canvas().pages.find((page) => page.id === 'unsorted')?.boards ?? []
    expect(boards.find((b) => b.name === 'Leads')).toMatchObject({ x: 100, y: 50 })
    expect(boards.find((b) => b.name === 'Reports')).toMatchObject({ x: 100, y: 730 })
  })

  it('keeps existing pages, positions, overrides and bindings and adds the new board to unsorted', () => {
    add('Leads', 'Leads')
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'sales',
            title: 'Sales',
            boards: [{ name: 'Leads', title: 'Old', x: 500, y: 700, width: 1, height: 1 }],
          },
        ],
        overrides: { colors: { a: 'b' }, radius: {}, type: {} },
        bindings: { x: 'y' },
      }),
    )
    add('Pipeline', 'Pipeline')
    run()
    const result = canvas()
    expect(result.pages.map((p) => p.id)).toEqual(['sales', 'unsorted'])
    expect(result.pages[0]?.boards[0]).toEqual({
      name: 'Leads',
      title: 'Leads',
      x: 500,
      y: 700,
      width: 1440,
      height: 900,
    })
    expect(result.pages[1]?.boards.map((b) => b.name)).toEqual(['Pipeline'])
    expect(result.overrides).toEqual({ colors: { a: 'b' }, radius: {}, type: {} })
    expect(result.bindings).toEqual({ x: 'y' })
  })

  it('drops a board whose file is gone', () => {
    add('Leads', 'Leads')
    add('Pipeline', 'Pipeline')
    run()
    unlinkSync(join(dir, 'Pipeline.dc.html'))
    const output = run()
    expect(output).toContain('1 pages, 1 boards')
    expect(canvas().pages[0]?.boards.map((b) => b.name)).toEqual(['Leads'])
  })

  it('writes the same file on a second run', () => {
    add('Leads', 'Leads')
    add('Pipeline', 'Pipeline', { width: 2000, height: 1000 })
    run()
    const first = readFileSync(join(dir, 'canvas.json'), 'utf8')
    run()
    expect(readFileSync(join(dir, 'canvas.json'), 'utf8')).toBe(first)
  })

  it('keeps sections and variant fields, and drops a section id that names no section', () => {
    add('Leads', 'Leads')
    add('LeadsVariantBetter', 'Leads')
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'sales',
            title: 'Sales',
            sections: [{ id: 'v', title: 'Leads variants', variantOf: 'Leads' }],
            boards: [
              { name: 'Leads', title: 'Leads', x: 0, y: 0, width: 1, height: 1, section: 'v' },
              {
                name: 'LeadsVariantBetter',
                title: 'Leads',
                x: 5,
                y: 6,
                width: 1,
                height: 1,
                section: 'gone',
                variantOf: 'Leads',
                variantLabel: 'Better',
                baseHash: 'abc',
              },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    run()
    const [page] = canvas().pages as unknown as {
      sections: unknown
      boards: Record<string, unknown>[]
    }[]
    expect(page?.sections).toEqual([{ id: 'v', title: 'Leads variants', variantOf: 'Leads' }])
    expect(page?.boards[0]).toMatchObject({ name: 'Leads', section: 'v' })
    const variant = page?.boards[1]
    expect(variant).toMatchObject({ variantOf: 'Leads', variantLabel: 'Better', baseHash: 'abc' })
    expect(variant).not.toHaveProperty('section')
  })

  it('keeps baseSection on a variant section', () => {
    add('Leads', 'Leads')
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'sales',
            title: 'Sales',
            sections: [
              { id: 'main', title: 'Main' },
              { id: 'v', title: 'Leads variants', variantOf: 'Leads', baseSection: 'main' },
            ],
            boards: [{ name: 'Leads', title: 'Leads', x: 0, y: 0, width: 1, height: 1, section: 'v' }],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    run()
    const [page] = canvas().pages as unknown as { sections: unknown }[]
    expect(page?.sections).toEqual([
      { id: 'main', title: 'Main' },
      { id: 'v', title: 'Leads variants', variantOf: 'Leads', baseSection: 'main' },
    ])
  })

  it('keeps the page icon and the section parent, color, area and layout', () => {
    add('Leads', 'Leads')
    const sections = [
      { id: 'a', title: 'A', color: 'blue', x: 1, y: 2, width: 300, height: 400, layout: { mode: 'wrap', gap: 24 } },
      { id: 'b', title: 'B', parent: 'a' },
    ]
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'sales',
            title: 'Sales',
            icon: 'house',
            sections,
            boards: [{ name: 'Leads', title: 'Leads', x: 0, y: 0, width: 1, height: 1 }],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    run()
    const [page] = canvas().pages as unknown as { icon: unknown; sections: unknown }[]
    expect(page?.icon).toBe('house')
    expect(page?.sections).toEqual(sections)
  })

  it('lays out new boards of a new section in a default grid without overlaps', () => {
    for (const name of ['S1', 'S2', 'S3', 'S4']) add(name, name, { width: 400, height: 300 })
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'sales',
            title: 'Sales',
            sections: [{ id: 'quotes', title: 'Quotes' }],
            boards: [
              { name: 'S1', section: 'quotes' },
              { name: 'S2', section: 'quotes' },
              { name: 'S3', section: 'quotes' },
              { name: 'S4', section: 'quotes' },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    run()
    const boards = canvas().pages[0]?.boards ?? []
    expect(boards.find((b) => b.name === 'S1')).toMatchObject({ x: 0, y: 0 })
    expect(boards.find((b) => b.name === 'S2')).toMatchObject({ x: 480, y: 0 })
    expect(boards.find((b) => b.name === 'S3')).toMatchObject({ x: 0, y: 380 })
    expect(boards.find((b) => b.name === 'S4')).toMatchObject({ x: 480, y: 380 })
  })

  it('places a new board in a section with subsections near the subsections without outlier gaps or overlaps', () => {
    add('Other', 'Other', { width: 400, height: 300 })
    add('SubA1', 'SubA1', { width: 400, height: 300 })
    add('SubB1', 'SubB1', { width: 400, height: 300 })
    add('DirectNew', 'DirectNew', { width: 400, height: 300 })
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'sales',
            title: 'Sales',
            sections: [
              { id: 'quotes', title: 'Quotes' },
              { id: 'create', title: 'Create', parent: 'quotes' },
              { id: 'editor', title: 'Editor', parent: 'quotes' },
            ],
            boards: [
              { name: 'Other', title: 'Other', x: 0, y: 2000, width: 400, height: 300 },
              { name: 'SubA1', title: 'SubA1', x: 3000, y: 0, width: 400, height: 300, section: 'create' },
              { name: 'SubB1', title: 'SubB1', x: 3000, y: 600, width: 400, height: 300, section: 'editor' },
              { name: 'DirectNew', section: 'quotes' },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    run()
    const boards = canvas().pages[0]?.boards ?? []
    const placed = boards.find((b) => b.name === 'DirectNew')
    expect(placed).toBeDefined()
    // Must stay near the subsections (around x ~ 2400..3600, y ~ 0..1200), NOT at x=0, y=2380 outlier
    expect(placed!.x).toBeGreaterThan(2000)
    expect(placed!.y).toBeLessThan(1500)
    // Must not overlap SubA1 or SubB1 padded subsection boxes
    const subABox = { x: 3000 - 64, y: 0 - 48 - 64, width: 400 + 128, height: 300 + 48 + 128 }
    const subBBox = { x: 3000 - 64, y: 600 - 48 - 64, width: 400 + 128, height: 300 + 48 + 128 }
    const drawn = { x: placed!.x, y: placed!.y - 48, width: placed!.width, height: placed!.height + 48 }
    const hits = (a: typeof drawn, b: typeof drawn) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    expect(hits(drawn, subABox)).toBe(false)
    expect(hits(drawn, subBBox)).toBe(false)
  })

  it('places new boards inside an empty section with a stored area without NaN or Infinity', () => {
    add('A', 'A', { width: 400, height: 300 })
    add('B', 'B', { width: 400, height: 300 })
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'sales',
            title: 'Sales',
            sections: [{ id: 'empty', title: 'Empty', x: 500, y: 200, width: 1000, height: 600 }],
            boards: [
              { name: 'A', section: 'empty' },
              { name: 'B', section: 'empty' },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    run()
    const boards = canvas().pages[0]?.boards ?? []
    const a = boards.find((b) => b.name === 'A')
    const b = boards.find((b) => b.name === 'B')
    expect(Number.isFinite(a?.x)).toBe(true)
    expect(Number.isFinite(a?.y)).toBe(true)
    expect(Number.isFinite(b?.x)).toBe(true)
    expect(Number.isFinite(b?.y)).toBe(true)
    expect(a).toMatchObject({ x: 564, y: 312 })
    expect(b).toMatchObject({ x: 1044, y: 312 })
  })

  it('places a new board in an existing section without causing its section area to overlap a foreign section', () => {
    add('H1', 'H1', { width: 300, height: 200 })
    add('H2', 'H2', { width: 300, height: 200 })
    add('V1', 'V1', { width: 300, height: 200 })
    add('H3', 'H3', { width: 300, height: 200 })
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'sales',
            title: 'Sales',
            sections: [
              { id: 'H', title: 'Horizontal' },
              { id: 'V', title: 'Vertical' },
            ],
            boards: [
              { name: 'H1', title: 'H1', x: 0, y: 0, width: 300, height: 200, section: 'H' },
              { name: 'H2', title: 'H2', x: 380, y: 0, width: 300, height: 200, section: 'H' },
              { name: 'V1', title: 'V1', x: 860, y: 0, width: 300, height: 200, section: 'V' },
              { name: 'H3', section: 'H' },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    run()
    const boards = canvas().pages[0]?.boards ?? []
    const h3 = boards.find((b) => b.name === 'H3')
    expect(h3).toBeDefined()
    // Right of H2 (x=760) would encroach on V's padded area (x=796..1224), so H3 goes below H1.
    expect(h3).toMatchObject({ x: 0, y: 280 })
  })

  it('keeps device, turn and entry size when a device is set, and uses file size otherwise', () => {
    add('WithDevice', 'With device', { width: 390, height: 844 })
    add('WithoutDevice', 'Without device', { width: 500, height: 400 })
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'app',
            title: 'App',
            boards: [
              {
                name: 'WithDevice',
                title: 'With device',
                x: 0,
                y: 0,
                width: 915,
                height: 412,
                device: 'android',
                turn: 'landscape',
              },
              {
                name: 'WithoutDevice',
                title: 'Without device',
                x: 1100,
                y: 0,
                width: 915,
                height: 412,
              },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    run()
    const boards = canvas().pages[0]?.boards ?? []
    expect(boards.find((b) => b.name === 'WithDevice')).toMatchObject({
      device: 'android',
      turn: 'landscape',
      width: 915,
      height: 412,
    })
    expect(boards.find((b) => b.name === 'WithoutDevice')).toMatchObject({
      width: 500,
      height: 400,
    })
    expect(boards.find((b) => b.name === 'WithoutDevice')).not.toHaveProperty('device')
  })
})
