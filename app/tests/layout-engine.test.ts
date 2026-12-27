import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { editsOf } from '../src/canvas/frame-edit'
import { applyEdit, type CanvasEdit, syncFromDisk, type CanvasFile } from '../src/lib/canvas-layout'
import { buildCanvas, needsRegistration } from '../../bin/lib/build-canvas.mjs'
import { editCanvas, linksOfUnplaced, setCanvasSnapshot } from '../src/lib/canvas-file'
import { committedBefore } from '../src/lib/section-record.mjs'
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
    expect(Math.max(h.y - (f.y + f.height), h.x - (f.x + f.width))).toBeGreaterThanOrEqual(80)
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

describe('boards that join a section', () => {
  type Layout = { mode: string; gap?: number; columns?: number }
  type Listed = Partial<Board> & { name: string }
  const size = { width: 400, height: 300 }
  const page = (sections: object[], boards: object[]) => ({ pages: [{ id: 'p', sections, boards }] }) as unknown as CanvasFile
  const write = (sections: object[], before: Listed[], after: Listed[], links: [string, string][] = []) =>
    (syncFromDisk(page(sections, before), page(sections, after), links)?.pages[0]?.boards ?? after) as unknown as Board[]
  const spots = (boards: Board[]) => Object.fromEntries(boards.map(({ name, x, y }) => [name, [x, y]]))
  const filled = (sections: object[], count: number, links: [string, string][] = []) =>
    write(sections, [], Array.from({ length: count }, (_, at) => ({ name: `B${at}`, ...size, section: 's' })), links)
  const added = { name: 'New', ...size, section: 's' }

  const modes: Layout[] = [{ mode: 'row' }, { mode: 'column' }, { mode: 'grid', columns: 3 }, { mode: 'wrap', gap: 60 }, { mode: 'flow' }]

  it.each(modes)('$mode: a new board goes where an arrange of the section puts it', (layout) => {
    const sections = [{ id: 's', title: 'S', layout }]
    const links: [string, string][] = layout.mode === 'flow' ? [['B0', 'B1'], ['B1', 'New']] : []
    const start = filled(sections, 5, links)
    const middle = write(sections, start, [...start.slice(0, 2), added, ...start.slice(2)], links)
    const arranged = arrangeContent(middle, sections, { edges: links, section: 's' })!.boards as Board[]
    if (layout.mode !== 'wrap') expect(spots(middle)).toEqual(spots(arranged))
    expect(spots(write(sections, start, [...start, added], links).slice(0, 5))).toEqual(layout.mode === 'flow' ? expect.anything() : spots(start))
    expect(collisions(sections as Section[], middle)).toEqual([])
  })

  it.each(modes)('$mode: hand-placed boards stay and the new board takes a free spot', (layout) => {
    const sections = [{ id: 's', title: 'S', layout }]
    const start = filled(sections, 5).map((board, at): Board => (at === 3 ? { ...board, x: board.x + 37, y: board.y + 900, placed: 'hand' } : board))
    const after = write(sections, start, [added, ...start])
    expect(after.slice(1)).toEqual(start)
    expect(collisions(sections as Section[], after)).toEqual([])
  })

  describe('a grid without columns', () => {
    const sections = [{ id: 's', title: 'S', layout: { mode: 'grid' } }, { id: 't', title: 'T' }]
    const neighbour = { name: 'Near', ...size, section: 't' }
    const shape = (boards: Board[]) => {
      const rows = new Map<number, number>()
      for (const { y, section } of boards) if (section === 's') rows.set(y, (rows.get(y) ?? 0) + 1)
      return [Math.max(...rows.values()), rows.size]
    }
    const grow = (tree: object[], from: Board[], names: string[], check: (after: Board[], before: Board[]) => void = () => {}) =>
      names.reduce((boards, name) => {
        const after = write(tree, boards, [...boards, { name, ...size, section: 's' }])
        check(after, boards)
        return after
      }, from)
    const names = (count: number) => Array.from({ length: count }, (_, at) => `B${at}`)
    const readingOrder = (boards: Board[]) =>
      boards.filter((board) => board.section === 's').sort((a, b) => a.y - b.y || a.x - b.x).map((board) => board.name)

    it('adds columns when it has more than twice as many rows, in the same order and clear of its neighbour', () => {
      const reflows: number[] = []
      const start = write(sections, [], [{ ...added, name: 'First' }, neighbour])
      const end = grow(sections, start, names(29), (after, before) => {
        const [columns, rows] = shape(after) as [number, number]
        expect(rows).toBeLessThanOrEqual(columns * 2)
        expect(readingOrder(after)).toEqual(after.filter((board) => board.section === 's').map((board) => board.name))
        expect(collisions(sections as Section[], after)).toEqual([])
        if (before.some((board, at) => board.section === 's' && (board.x !== after[at]!.x || board.y !== after[at]!.y))) reflows.push(after.length - 1)
      })
      expect(reflows).toEqual([9, 19])
      expect(shape(end)).toEqual([5, 6])
    })

    it('keeps its columns when boards leave and join again', () => {
      const nine = grow(sections, [], names(9))
      let boards = nine
      for (let round = 0; round < 3; round += 1) {
        const fewer = boards.slice(0, 7)
        expect(write(sections, boards, fewer)).toBe(fewer)
        boards = grow(sections, fewer, ['B7', 'B8'])
        expect(spots(boards)).toEqual(spots(nine))
      }
    })

    it('stays compact in reading order after a board left a hole', () => {
      const holed = grow(sections, [], names(6)).filter((board) => board.name !== 'B1')
      const end = grow(sections, holed, ['C0', 'C1', 'C2', 'C3', 'C4', 'C5'])
      expect(shape(end)[1]).toBeLessThanOrEqual(shape(end)[0]! * 2)
      expect(readingOrder(end)).toEqual(end.map((board) => board.name))
      expect(collisions(sections as Section[], end)).toEqual([])
    })

    it('keeps set columns, and moves nothing in a section with a hand-placed board', () => {
      const set = [{ ...sections[0]!, layout: { mode: 'grid', columns: 2 } }]
      expect(shape(grow(set, [], names(12)))).toEqual([2, 6])
      const marked = grow(sections, [], names(8)).map((board): Board => (board.name === 'B5' ? { ...board, placed: 'hand' } : board))
      expect(grow(sections, marked, ['C0', 'C1', 'C2']).slice(0, 8)).toEqual(marked)
    })
  })

  it('keeps the order a person arranged when it differs from the page order', () => {
    const sections = [{ id: 's', title: 'S', layout: { mode: 'row', gap: 40 } }]
    const start = [
      { name: 'A', x: 440, y: 0, ...size, section: 's' },
      { name: 'B', x: 0, y: 0, ...size, section: 's' },
    ]
    expect(spots(write(sections, start, [added, ...start]))).toEqual({ A: [440, 0], B: [0, 0], New: [880, 0] })
  })

  const two = (layout?: Layout) => [
    { id: 's', title: 'S', ...(layout ? { layout } : {}) },
    { id: 't', title: 'T' },
  ]
  const joinTwo = (layout?: Layout) => {
    const sections = two(layout)
    const start = write(sections, [], [
      ...['A', 'B', 'C'].map((name) => ({ name, ...size, section: 's' })),
      ...['D', 'E', 'F'].map((name) => ({ name, ...size, section: 't' })),
    ])
    return { sections, start }
  }
  const regroup = (boards: Board[], name: string, section: string) => boards.map((board) => (board.name === name ? { ...board, section } : board))

  it.each([undefined, ...modes])('a board whose section changes moves into the new section: %j', (layout) => {
    const { sections, start } = joinTwo(layout)
    const next = regroup(start, 'F', 's')
    const after = write(sections, start, next)
    expect(collisions(sections as Section[], after)).toEqual([])
    expect(spots(after).F).not.toEqual(spots(start).F)
    const offset = (boards: Board[]) => [boards[4]!.x - boards[3]!.x, boards[4]!.y - boards[3]!.y]
    expect(offset(after)).toEqual(offset(start))
    expect(write(sections, start, after)).toBe(after)
  })

  it('a hand-placed board stays where it is when its section changes', () => {
    const { sections, start } = joinTwo({ mode: 'row' })
    const marked = start.map((board): Board => (board.name === 'F' ? { ...board, placed: 'hand' } : board))
    const after = write(sections, marked, regroup(marked, 'F', 's'))
    expect(spots(after).F).toEqual(spots(marked).F)
  })

  it('a dragged board stays when its section changes, and moves again after the drag is undone', () => {
    const { sections, start } = joinTwo({ mode: 'row' })
    const { x, y, width, height } = start[5]!
    const drag = editsOf([{ name: 'F', before: { x, y, width, height }, rect: { x: x + 40, y: y + 900, width, height } }])
    const edited = (boards: Board[], edit: CanvasEdit) => {
      const result = applyEdit(page(sections, boards), 'p', edit)
      if ('error' in result) throw new Error(result.error)
      return result.canvas.pages[0]!.boards as unknown as Board[]
    }
    const dragged = edited(start, drag.after)
    expect(spots(write(sections, dragged, regroup(dragged, 'F', 's'))).F).toEqual([x + 40, y + 900])
    const undone = edited(dragged, drag.before)
    expect(undone).toEqual(start)
    const after = write(sections, undone, regroup(undone, 'F', 's'))
    expect(after).toEqual(write(sections, start, regroup(start, 'F', 's')))
    expect(spots(after).F).not.toEqual([x, y])
  })

  it('boards of a renamed section stay where they are', () => {
    const { sections, start } = joinTwo({ mode: 'row' })
    const next = start.map((board) => (board.section === 's' ? { ...board, section: 'renamed' } : board))
    const renamed = [{ ...sections[0], id: 'renamed' }, sections[1]]
    expect(syncFromDisk(page(sections, start), page(renamed, next))).toBeNull()
  })

  it('scattered boards that form a new section move together and leave the other boards alone', () => {
    const { sections, start } = joinTwo()
    const next = regroup(regroup(start, 'A', 'n'), 'F', 'n')
    const tree = [...sections, { id: 'n', title: 'N' }]
    const after = (syncFromDisk(page(sections, start), page(tree, next))!.pages[0]!.boards) as unknown as Board[]
    expect(collisions(tree as Section[], after)).toEqual([])
    const others = (boards: Board[]) => boards.filter((board) => board.section !== 'n')
    expect(others(after)).toEqual(others(next))
  })

  const seeds = Array.from({ length: 60 }, (_, at) => at + 1)
  const layouts = [undefined, ...modes, { mode: 'free' }, { mode: 'grid', gap: 40 }]

  it.each(seeds)('seed %i: random adds and section changes keep the engine properties', (seed) => {
    const { sections: plain, boards, edges } = fixture(seed)
    const next = random(seed * 7919)
    const pick = <T,>(list: T[]) => list[Math.floor(next() * list.length)] as T
    next()
    const sections = plain.map(({ id, title, parent }) => {
      const layout = pick(layouts)
      return { id, title, ...(parent ? { parent } : {}), ...(layout ? { layout } : {}) }
    })
    const clean = arrangeContent(boards, sections, { edges })!.boards as Board[]
    for (const hand of [false, true]) {
      const start = clean.map((board): Board => (hand && next() < 0.2 ? { ...board, placed: 'hand' } : board))
      const target = pick(['a', 'a1', 'a2', 'b', 'c'])
      const changed = pick(start).name
      for (const after of [
        [...start.slice(0, 3), { ...added, section: target }, ...start.slice(3)],
        start.map((board) => (board.name === changed ? { ...board, section: target } : board)),
      ]) {
        const out = write(sections, start, after, edges)
        expect(write(sections, start, structuredClone(after), edges)).toEqual(out)
        const old = collisions([], start)
        expect(collisions([], out).filter((pair) => !old.includes(pair))).toEqual([])
        expect(out.filter((board) => board.placed).map(({ name, x, y }) => [name, x, y])).toEqual(
          start.filter((board) => board.placed).map(({ name, x, y }) => [name, x, y]),
        )
        expect(syncFromDisk(page(sections, out), page(sections, out), edges)).toBeNull()
      }
    }
  })

  it.each(['grid', 'column', 'wrap', 'flow'])('%s: a gap smaller than the title bar covers no title bar', (mode) => {
    const sections = [{ id: 's', title: 'S', layout: { mode, gap: 0 } }]
    const start = filled(sections, 7)
    expect(collisions(sections as Section[], start)).toEqual([])
    const arranged = arrangeContent(start, sections, { section: 's' })!.boards as Board[]
    expect(collisions(sections as Section[], arranged)).toEqual([])
    expect(spots(arrangeContent(arranged, sections, { section: 's' })!.boards as Board[])).toEqual(spots(arranged))
    expect(collisions(sections as Section[], write(sections, arranged, [...arranged, added]))).toEqual([])
  })

  it('moves only the section that grows and at most one neighbour when a board joins a 100 board page', () => {
    const sections = Array.from({ length: 10 }, (_, at) => ({ id: `s${at}`, title: `S${at}`, layout: { mode: pickMode(at) } }))
    const boards = Array.from({ length: 100 }, (_, at) => ({ name: `B${at}`, ...size, section: `s${Math.floor(at / 10)}` }))
    const start = write(sections, [], boards)
    for (const { id } of sections) {
      const after = write(sections, start, [...start, { ...added, section: id }])
      const moved = start.filter((board, at) => board.x !== after[at]!.x || board.y !== after[at]!.y)
      expect(moved.filter((board) => board.section === id)).toEqual([])
      expect(moved.length).toBeLessThanOrEqual(20)
    }
  })
  const pickMode = (at: number) => ['row', 'column', 'grid', 'flow'][at % 4] as string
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

  it('irsim build moves a board whose section changed since the last write, and only then', () => {
    const dir = folder(listed)
    const data = mkdtempSync(join(tmpdir(), 'irsim-record-'))
    dirs.push(data)
    const build = () => execFileSync('node', [launcher, 'build', '--design-dir', dir], { env: { ...process.env, IRSIM_DATA_DIR: data } })
    const edit = (change: (boards: Board[]) => void) => {
      const canvas = JSON.parse(read(dir))
      change(canvas.pages[0].boards)
      writeFileSync(join(dir, 'canvas.json'), JSON.stringify(canvas))
      build()
    }
    build()
    const before = boardsOf(dir)
    edit((boards) => {
      boards[0]!.section = 'u'
      boards[3]!.section = 'u'
      boards[3]!.placed = 'hand'
    })
    const after = boardsOf(dir)
    expect([after[0]!.x, after[0]!.y]).not.toEqual([before[0]!.x, before[0]!.y])
    expect([after[3]!.x, after[3]!.y]).toEqual([before[3]!.x, before[3]!.y])
    expect(collisions([], after)).toEqual([])
    const written = read(dir)
    build()
    expect(read(dir)).toBe(written)
  })

  it('irsim build and disk sync keep the committed positions of a git checkout, and still move an uncommitted section change', () => {
    const dir = folder(listed)
    const record = join(dir, 'sections.json')
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', dir, '-c', 'user.name=me', '-c', 'user.email=me@example.com', '-c', 'commit.gpgsign=false', ...args], { stdio: 'ignore' })
    const canvas = () => JSON.parse(read(dir)) as CanvasFile
    const setSection = (name: string, section: string) => {
      const next = canvas()
      next.pages[0]!.boards.find((board) => board.name === name)!.section = section
      writeFileSync(join(dir, 'canvas.json'), `${JSON.stringify(next, null, 2)}\n`)
    }
    git('init', '-q', '-b', 'main')
    buildCanvas(dir, record)
    git('add', 'canvas.json')
    git('commit', '-qm', 'main')
    const before = canvas()
    git('checkout', '-qb', 'other')
    setSection('B0', 'u')
    const committed = read(dir)
    git('commit', '-qam', 'other')
    expect(syncFromDisk(before, canvas())).not.toBeNull()
    expect(committedBefore(dir, before, canvas())).toEqual(canvas())
    expect(needsRegistration(dir, record)).toBe(false)
    buildCanvas(dir, record)
    expect(read(dir)).toBe(committed)

    git('checkout', '-q', 'main')
    buildCanvas(dir, record)
    git('checkout', '-q', 'other')
    setSection('B3', 'u')
    const start = boardsOf(dir)
    const mixed = committedBefore(dir, before, canvas()).pages[0]!.boards
    expect(mixed.map((board) => board.section)).toEqual(before.pages[0]!.boards.map((board) => (board.name === 'B0' ? 'u' : board.section)))
    buildCanvas(dir, record)
    const spot = (boards: Board[], at: number) => [boards[at]!.x, boards[at]!.y]
    expect(spot(boardsOf(dir), 3)).not.toEqual(spot(start, 3))
  })

  it.each([undefined, 'null', '[]', '{', '{"pages":1}', 'old'])('irsim build moves no board when the record is missing, corrupt or old: %s', (text) => {
    const dir = folder(listed)
    const record = join(dir, 'sections.json')
    buildCanvas(dir, record)
    const canvas = JSON.parse(read(dir))
    if (text === 'old') for (const board of canvas.pages[0].boards) board.x += 5000
    canvas.pages[0].boards[0].section = 'u'
    const written = `${JSON.stringify(canvas, null, 2)}\n`
    writeFileSync(join(dir, 'canvas.json'), written)
    if (text === undefined) rmSync(record)
    else if (text !== 'old') writeFileSync(record, text)
    buildCanvas(dir, record)
    expect(read(dir)).toBe(written)
  })

  it('irsim build leaves a board where it is when a person changed its section on the canvas', async () => {
    const dir = folder(listed)
    const data = mkdtempSync(join(tmpdir(), 'irsim-record-'))
    dirs.push(data)
    const record = join(data, 'sections.json')
    buildCanvas(dir, record)
    const before = boardsOf(dir).map(({ name, x, y }) => [name, x, y])
    const saved = { IRSIM_DESIGN_DIR: process.env.IRSIM_DESIGN_DIR, IRSIM_DATA_DIR: process.env.IRSIM_DATA_DIR }
    Object.assign(process.env, { IRSIM_DESIGN_DIR: dir, IRSIM_DATA_DIR: data })
    try {
      setCanvasSnapshot(JSON.parse(read(dir)))
      expect(await editCanvas((canvas) => applyEdit(canvas, 'p', { boards: [{ name: 'B0', section: 'u' }] }))).toBeNull()
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
    buildCanvas(dir, record)
    expect(boardsOf(dir)[0]!.section).toBe('u')
    expect(boardsOf(dir).map(({ name, x, y }) => [name, x, y])).toEqual(before)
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
  it.each(['layout-engine.mjs', 'clusters.mjs', 'board-placement.mjs', 'section-record.mjs', 'section-rules.mjs', 'lint-design.mjs', 'design-rules.mjs', 'link-rules.mjs', 'board-href.mjs', 'compare-designs.mjs', 'shared-css.mjs', 'usage-limit.mjs', 'device-frame.mjs'])('bin/lib/%s matches app/src/lib', (name) => {
    const root = resolve(__dirname, '../..')
    expect(readFileSync(join(root, 'bin/lib', name), 'utf8')).toBe(readFileSync(join(root, 'app/src/lib', name), 'utf8'))
  })

  it('public/runtime/board-href.js matches app/src/lib/board-href.mjs', () => {
    const app = resolve(__dirname, '..')
    expect(readFileSync(join(app, 'public/runtime/board-href.js'), 'utf8')).toBe(readFileSync(join(app, 'src/lib/board-href.mjs'), 'utf8'))
  })
})
