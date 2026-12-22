import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { syncFromDisk, type CanvasFile } from '../src/lib/canvas-layout'
import { linksOfUnplaced } from '../src/lib/canvas-file'
import { arrange, arrangeContent, createSpace, drawnRect, linksIn, overlaps, sectionTree } from '../src/lib/layout-engine.mjs'

type Board = { name: string; x: number; y: number; width: number; height: number; section?: string; placed?: 'hand' }
type Section = { id: string; title: string; parent?: string; layout?: { mode: string; gap?: number }; variantOf?: string }

const random = (seed: number) => () => {
  seed = (seed * 48271) % 2147483647
  return seed / 2147483647
}

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 320, height: 200 },
]

const fixture = (seed: number) => {
  const next = random(seed)
  const sections: Section[] = [
    { id: 'a', title: 'A' },
    { id: 'a1', title: 'A1', parent: 'a' },
    { id: 'a2', title: 'A2', parent: 'a1' },
    { id: 'b', title: 'B', layout: { mode: 'column' } },
    { id: 'c', title: 'C', layout: { mode: 'row' } },
  ]
  const keys = [undefined, 'a', 'a1', 'a2', 'b', 'c']
  const boards: Board[] = Array.from({ length: 6 + Math.floor(next() * 25) }, (_, at) => {
    const section = keys[Math.floor(next() * keys.length)]
    return {
      name: `B${at}`,
      x: Math.floor(next() * 3000),
      y: Math.floor(next() * 3000),
      ...(SIZES[Math.floor(next() * SIZES.length)] as { width: number; height: number }),
      ...(section ? { section } : {}),
    }
  })
  const edges = boards.flatMap((board): [string, string][] =>
    next() < 0.3 ? [[board.name, `B${Math.floor(next() * boards.length)}`]] : [],
  )
  return { sections, boards, edges }
}

/** Every pair of boards, and every section area against its siblings and foreign boards. */
const collisions = (sections: Section[], boards: Board[]): string[] => {
  const tree = sectionTree(sections)
  const space = createSpace(tree, boards)
  const found: string[] = []
  boards.forEach((a, at) => {
    for (const b of boards.slice(at + 1)) {
      if (overlaps(drawnRect(a), drawnRect(b))) found.push(`${a.name}/${b.name}`)
    }
  })
  for (const container of [null, ...sections.map((entry) => entry.id)]) {
    const units = space.units(container)
    units.forEach((a, at) => {
      for (const b of units.slice(at + 1)) {
        const rect = (unit: (typeof units)[number]) => (unit.section === null ? drawnRect(unit) : unit)
        if (overlaps(rect(a), rect(b))) found.push(`${a.name}/${b.name}`)
      }
    })
  }
  return found
}

describe('arrangeContent', () => {
  const seeds = Array.from({ length: 40 }, (_, at) => at + 1)

  it.each(seeds)('seed %i: is deterministic, leaves nothing overlapping and is stable', (seed) => {
    const { sections, boards, edges } = fixture(seed)
    const input = JSON.stringify({ sections, boards })
    const once = arrangeContent(boards, sections, { edges })!
    expect(arrangeContent(boards, sections, { edges })).toEqual(once)
    expect(JSON.stringify({ sections, boards })).toBe(input)
    expect(collisions(once.sections as Section[], once.boards as Board[])).toEqual([])
    expect(arrangeContent(once.boards, once.sections, { edges })).toEqual(once)
  })

  it.each(seeds)('seed %i: arranging one section leaves it clear of the rest and is stable', (seed) => {
    const { sections, boards, edges } = fixture(seed)
    const clean = arrangeContent(boards, sections, { edges })!
    const once = arrangeContent(clean.boards, clean.sections, { edges, section: 'a' })!
    expect(collisions(once.sections as Section[], once.boards as Board[])).toEqual([])
    expect(arrangeContent(once.boards, once.sections, { edges, section: 'a' })).toEqual(once)
  })

  it('returns null for a section the page does not have', () => {
    expect(arrangeContent([], [], { section: 'nope' })).toBeNull()
  })

  it('keeps the positions of a free section relative to each other', () => {
    const sections = [{ id: 'f', title: 'F', layout: { mode: 'free' } }]
    const boards = [
      { name: 'A', x: 0, y: 0, width: 400, height: 300, section: 'f' },
      { name: 'B', x: 777, y: 333, width: 400, height: 300, section: 'f' },
    ]
    const [a, b] = arrangeContent(boards, sections)!.boards as [Board, Board]
    expect([b.x - a.x, b.y - a.y]).toEqual([777, 333])
  })
})

describe('arrangeContent on nested sections', () => {
  it('leaves room for the drawn area of a sub-section inside a free section', () => {
    const sections = [
      { id: 'f', title: 'F', layout: { mode: 'free' } },
      { id: 'g', title: 'G', parent: 'f' },
      { id: 'h', title: 'H' },
    ]
    const boards = [
      { name: 'A', x: 0, y: 0, width: 400, height: 300, section: 'g' },
      { name: 'B', x: 2000, y: 0, width: 400, height: 300, section: 'h' },
    ]
    const out = arrangeContent(boards, sections)!
    const space = createSpace(sectionTree(sections), out.boards as Board[])
    const [f, h] = [space.area('f')!, space.area('h')!]
    expect(h.y - (f.y + f.height)).toBeGreaterThanOrEqual(80)
  })

  it.each([[[{ id: 'a', parent: 'b' }, { id: 'b', parent: 'a' }]], [[{ id: 'a', parent: 'a', layout: { mode: 'free' } }]]])(
    'names the section of a parent cycle instead of recursing: %j',
    (sections) => {
      const boards = [{ name: 'A', x: 0, y: 0, width: 400, height: 300, section: 'a' }]
      expect(() => arrangeContent(boards, sections, { section: 'a' })).toThrow('section a is in a parent cycle')
    },
  )
})

describe('boards that newly cover another board', () => {
  const rect = (name: string, x: number, y: number, extra: object = {}) => ({ name, x, y, width: 400, height: 300, ...extra })
  const sync = (sections: object[], before: object[], after: object[]) =>
    syncFromDisk({ pages: [{ id: 'p', sections, boards: before }] } as unknown as CanvasFile, { pages: [{ id: 'p', sections, boards: after }] } as unknown as CanvasFile)

  it('moves the covered board out when a hand-placed board grows over a section that holds another one', () => {
    const sections = [{ id: 's', title: 'S' }]
    const rest = [rect('Loose', 800, 0, { section: 's' }), rect('Pinned', 800, 1000, { section: 's', placed: 'hand' })]
    const grown = rect('Grown', 0, 0, { placed: 'hand' })
    const wide = { ...grown, width: 1000 }
    const boards = sync(sections, [grown, ...rest], [wide, ...rest])!.pages[0]!.boards as unknown as Board[]
    expect(boards[0]).toEqual(wide as Board)
    expect(boards[2]).toEqual(rest[1] as Board)
    expect(collisions([], boards)).toEqual([])
  })

  it.each([457, 896])('seed %i: a board that changes section covers nothing', (seed) => {
    const next = random(seed)
    const pick = <T,>(list: T[]) => list[Math.floor(next() * list.length)] as T
    const sections = ['a', 'a1', 'a2', 'b', 'c'].map((id) => ({ id, title: id, ...(id === 'a1' ? { parent: 'a' } : id === 'a2' ? { parent: 'a1' } : {}) }))
    const make = (name: string) => {
      const section = pick([undefined, 'a', 'a1', 'a2', 'b', 'c'])
      return { name, ...pick([{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 200 }]), ...(section ? { section } : {}) }
    }
    const listed = Array.from({ length: 4 + Math.floor(next() * 20) }, (_, at) => make(`B${at}`))
    const base = (sync(sections, [], listed)!.pages[0]!.boards as unknown as Board[]).filter(() => next() >= 0)
    const index = Math.floor(next() * base.length)
    const to = pick([undefined, 'a', 'a1', 'b', 'c'])
    const edited = base.map((board, at) => {
      if (at !== index) return board
      const { section: _section, ...plain } = board
      return to ? { ...plain, section: to } : plain
    })
    const after = sync(sections, base, edited)
    expect(collisions([], (after ? after.pages[0]!.boards : edited) as unknown as Board[])).toEqual([])
  })
})

describe('adding one board to a laid out page', () => {
  const cases = Array.from({ length: 40 }, (_, at) => at + 1).flatMap((seed) =>
    [undefined, 'a', 'a1', 'a2', 'b', 'c'].map((section) => ({ seed, section })),
  )
  const pageOf = (sections: Section[], boards: object[]) => ({ pages: [{ id: 'p', sections, boards }] }) as unknown as CanvasFile
  const added = (section: string | undefined) => ({ name: 'New', width: 800, height: 600, ...(section ? { section } : {}) })
  const boardsIn = (canvas: CanvasFile) => canvas.pages[0]!.boards as unknown as Board[]

  it.each(cases)('seed $seed, section $section: overlaps nothing, keeps its section still and settles', ({ seed, section }) => {
    const { sections, boards, edges } = fixture(seed)
    const clean = arrangeContent(boards, sections, { edges })!
    const before = pageOf(sections, clean.boards)
    const after = syncFromDisk(before, pageOf(sections, [...clean.boards, added(section)]))!
    expect(collisions(sections, boardsIn(after))).toEqual([])
    const moved = boardsIn(after).filter((board, at) => {
      const old = clean.boards[at] as Board | undefined
      return old && (old.x !== board.x || old.y !== board.y)
    })
    expect(moved.filter((board) => section === undefined || board.section === section)).toEqual([])
    expect(syncFromDisk(before, after)).toBeNull()
  })

  it.each(cases)('seed $seed, section $section: never moves or covers a hand-placed board', ({ seed, section }) => {
    const { sections, boards, edges } = fixture(seed)
    const clean = arrangeContent(boards, sections, { edges })!.boards as Board[]
    const marked = clean.map((board, at): Board => (at % 3 === 0 ? { ...board, placed: 'hand' } : board))
    const after = boardsIn(syncFromDisk(pageOf(sections, marked), pageOf(sections, [...marked, added(section)]))!)
    expect(after.filter((board) => board.placed)).toEqual(marked.filter((board) => board.placed))
    expect(collisions([], after)).toEqual([])
  })

  it('moves only the section below when a section of a 100 board page grows', () => {
    const sections = Array.from({ length: 10 }, (_, at): Section => ({ id: `s${at}`, title: `S${at}` }))
    const boards = Array.from({ length: 100 }, (_, at) => ({ name: `B${at}`, width: 800, height: 600, section: `s${Math.floor(at / 10)}` }))
    const start = syncFromDisk({ pages: [] }, pageOf(sections, boards))!
    const after = syncFromDisk(start, pageOf(sections, [...boardsIn(start), added('s0')]))!
    const moved = boardsIn(start).filter((board, at) => board.x !== boardsIn(after)[at]!.x || board.y !== boardsIn(after)[at]!.y)
    expect(moved.length).toBeLessThanOrEqual(10)
  })
})

describe('arrange', () => {
  const items = ['A', 'B', 'C', 'D'].map((name) => ({ name, width: 400, height: 300 }))
  const at = (spots: Map<string, { x: number; y: number }>, name: string) => spots.get(name)!

  it('layers linked items left to right and terminates on a cycle', () => {
    const spots = arrange(items, { x: 0, y: 0 }, { edges: [['B', 'A'], ['A', 'C'], ['C', 'B']] })
    expect(at(spots, 'A').x).toBeLessThan(at(spots, 'C').x)
    expect(at(spots, 'C').x).toBeLessThan(at(spots, 'B').x)
    expect(at(spots, 'D').y).toBeGreaterThan(at(spots, 'A').y)
  })

  it('uses a grid when every item links to every other', () => {
    const edges = items.flatMap((a) => items.filter((b) => b !== a).map((b): [string, string] => [a.name, b.name]))
    expect(arrange(items, { x: 0, y: 0 }, { edges })).toEqual(arrange(items, { x: 0, y: 0 }))
  })

  it('reads board links and skips other sites', () => {
    expect(linksIn('<a href="Cart.html#x">c</a><a class="a>b" href=\'./Pay.dc.html\'>p</a><a href="https://x.io/No.html">n</a>')).toEqual([
      'Cart',
      'Pay',
    ])
  })
})

describe('layout through build and disk sync', () => {
  const launcher = resolve(__dirname, '../../bin/irsim')
  const dirs: string[] = []
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

  const sections = [
    { id: 's', title: 'S' },
    { id: 't', title: 'T', parent: 's' },
    { id: 'u', title: 'U' },
  ]
  const listed = Array.from({ length: 12 }, (_, at) => ({ name: `B${at}`, section: ['s', 't', 'u'][at % 3] as string }))
  const size = { width: 800, height: 600 }

  const folder = (boards: { name: string; section?: string }[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'irsim-engine-'))
    dirs.push(dir)
    for (const board of boards) write(dir, board.name)
    writeFileSync(join(dir, 'canvas.json'), JSON.stringify({ version: 1, pages: [{ id: 'p', title: 'P', sections, boards }] }))
    return dir
  }
  const write = (dir: string, name: string) =>
    writeFileSync(
      join(dir, `${name}.html`),
      `<html><head><title>${name}</title></head><body><board></board><script type="text/x-board" data-props='{"$preview":${JSON.stringify(size)}}'></script></body></html>`,
    )
  const irsim = (dir: string, ...args: string[]) => execFileSync('node', [launcher, ...args, '--design-dir', dir], { encoding: 'utf8' })
  const read = (dir: string) => readFileSync(join(dir, 'canvas.json'), 'utf8')
  const boardsOf = (dir: string) => (JSON.parse(read(dir)) as { pages: { boards: Board[] }[] }).pages[0]!.boards

  it('places new sections with no overlaps and builds the same bytes twice', () => {
    const dir = folder(listed)
    irsim(dir, 'build')
    const first = read(dir)
    expect(collisions(sections, boardsOf(dir))).toEqual([])
    irsim(dir, 'build')
    expect(read(dir)).toBe(first)
  })

  it('moves no placed board when one board is added', () => {
    const dir = folder(listed)
    irsim(dir, 'build')
    const canvas = JSON.parse(read(dir))
    const before = boardsOf(dir)
    write(dir, 'Extra')
    canvas.pages[0].boards.push({ name: 'Extra', section: 't' })
    writeFileSync(join(dir, 'canvas.json'), JSON.stringify(canvas))
    irsim(dir, 'build')
    const after = boardsOf(dir)
    expect(after.slice(0, before.length)).toEqual(before)
    expect(collisions(sections, after)).toEqual([])
  })

  it('gives an added board the same position in irsim build and disk sync, hand-placed boards included', () => {
    const dir = folder(listed)
    irsim(dir, 'build')
    const canvas = JSON.parse(read(dir))
    canvas.pages[0].boards[1].placed = 'hand'
    const previous = structuredClone(canvas) as CanvasFile
    write(dir, 'Extra')
    canvas.pages[0].boards.push({ name: 'Extra', section: 's' })
    writeFileSync(join(dir, 'canvas.json'), JSON.stringify(canvas))
    irsim(dir, 'build')
    const next = structuredClone(canvas)
    Object.assign(next.pages[0].boards.at(-1), size)
    const spot = ({ name, x, y, placed }: Board) => ({ name, x, y, placed })
    expect(boardsOf(dir).map(spot)).toEqual((syncFromDisk(previous, next)!.pages[0]!.boards as unknown as Board[]).map(spot))
  })

  it('gives disk sync the same positions for a new page as irsim build', () => {
    const dir = folder(listed)
    irsim(dir, 'build')
    const unplaced: CanvasFile = {
      pages: [{ id: 'p', sections, boards: listed.map((board) => ({ ...board, ...size })) }],
    }
    const synced = syncFromDisk({ pages: [] }, unplaced)!
    const spot = (board: Record<string, unknown>) => [board.name, board.x, board.y]
    expect(synced.pages[0]!.boards.map(spot)).toEqual(boardsOf(dir).map((board) => spot(board)))
    expect(syncFromDisk(synced, synced)).toBeNull()
  })

  it('gives disk sync the board links when an agent removes x and y from a listed board', async () => {
    const dir = folder(listed)
    writeFileSync(join(dir, 'B0.html'), '<board><a href="B1.html">next</a></board>')
    const previousDir = process.env.IRSIM_DESIGN_DIR
    process.env.IRSIM_DESIGN_DIR = dir
    try {
      const canvas = JSON.parse(read(dir)) as CanvasFile
      expect(await linksOfUnplaced(canvas)).toEqual([['B0', 'B1']])
    } finally {
      if (previousDir === undefined) delete process.env.IRSIM_DESIGN_DIR
      else process.env.IRSIM_DESIGN_DIR = previousDir
    }
  })

  it('irsim arrange recomputes placed boards and changes nothing the second time', () => {
    const dir = folder(listed.map((board, at) => ({ ...board, x: at * 5, y: at * 7, ...size, placed: 'hand' })))
    irsim(dir, 'arrange', '--page', 'p')
    const first = read(dir)
    expect(boardsOf(dir).some((board) => board.placed)).toBe(false)
    expect(collisions(sections, boardsOf(dir))).toEqual([])
    expect(irsim(dir, 'arrange', '--page', 'p')).toContain('moved 0 of 12 boards')
    expect(read(dir)).toBe(first)
  })
})

describe('layout copies', () => {
  it.each(['layout-engine.mjs', 'board-placement.mjs', 'section-rules.mjs', 'lint-design.mjs'])('bin/lib/%s matches app/src/lib', (name) => {
    const root = resolve(__dirname, '../..')
    expect(readFileSync(join(root, 'bin/lib', name), 'utf8')).toBe(readFileSync(join(root, 'app/src/lib', name), 'utf8'))
  })
})
