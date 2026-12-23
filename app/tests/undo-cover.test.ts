import { describe, expect, it } from 'vitest'
import { editsOf, type Move, moveRect, type Place, placeOf } from '../src/canvas/frame-edit'
import { createHistory } from '../src/canvas/history'
import { withCovers } from '../src/canvas/layout-sync'
import { deleteSectionEdits } from '../src/canvas/sections'
import { sectionTidyEdits } from '../src/canvas/tidy-section'
import type { CanvasSection } from '../src/canvas/types'
import { applyEdit, type CanvasEdit, type CanvasFile, coveredPairs, syncFromDisk } from '../src/lib/canvas-layout'
import { overlaps } from '../src/lib/layout-engine.mjs'

type Board = Place & { name: string; section?: string }
const SIZE = { width: 400, height: 300 }
const board = (name: string, x: number, y: number, rest: Partial<Board> = {}): Board => ({ name, x, y, ...SIZE, ...rest })
const grid: CanvasSection = { id: 'g', title: 'G', layout: { mode: 'grid' } }
/** Boards g0, g1, ... in two columns with an 80 px gap. */
const gridOf = (count: number, rest: Partial<Board> = {}) =>
  Array.from({ length: count }, (_, at) => board(`g${at}`, (at % 2) * 480, Math.floor(at / 2) * 380, { section: 'g', ...rest }))

function setup(boards: Board[], sections: CanvasSection[] = [grid]) {
  let file: CanvasFile = { pages: [{ id: 'p', sections, boards }] }
  const server = () => file.pages[0]!.boards as Board[]
  const send = (edit: CanvasEdit) => {
    const result = applyEdit(file, 'p', edit)
    if ('error' in result) throw new Error(result.error)
    file = result.canvas
    return result.cleared
  }
  const history = createHistory(async (edit) => ({ ok: true, cleared: send(edit) }))
  const edit = (edits: { before: CanvasEdit; after: CanvasEdit }) => {
    const { before, after } = withCovers(edits, server())
    send(edits.after)
    history.record('edit', before, after)
  }
  const at = (name: string) => server().find((entry) => entry.name === name)!
  return {
    history,
    server,
    at,
    edit,
    drag: (name: string, dx: number, dy: number) => {
      const move: Move = { name, rect: moveRect(at(name), dx, dy), before: placeOf(at(name)) }
      edit(editsOf([move]))
    },
    agentWrites: (change: (boards: Board[]) => object[]) => {
      const next = { pages: [{ ...file.pages[0]!, boards: change(server()) }] } as CanvasFile
      file = syncFromDisk(file, next) ?? next
    },
    framesCovered: () =>
      server().flatMap((a, index) => server().slice(index + 1).filter((b) => overlaps(a, b)).map((b) => [a.name, b.name])),
    covered: () => coveredPairs(server(), new Set(server().map((entry) => entry.name))),
  }
}
const added = (name: string) => ({ name, ...SIZE, section: 'g' })
const RIGHT = 1100

describe('undo when the old place is taken', () => {
  it('puts a computed board on the nearest free spot after a grid grew over its place', async () => {
    const page = setup([...gridOf(8), board('X', RIGHT, 0)])
    page.drag('X', 3000, 0)
    page.agentWrites((boards) => [...boards, added('g8')])
    const grown = page.server().filter((entry) => entry.section === 'g')
    expect(page.at('g2')).toMatchObject({ x: 960, y: 0 })
    await page.history.undo()
    expect(page.covered()).toEqual([])
    expect(page.server().filter((entry) => entry.section === 'g')).toEqual(grown)
    expect(page.at('X')).not.toHaveProperty('placed')
    await page.history.redo()
    expect(page.at('X')).toMatchObject({ x: RIGHT + 3000, y: 0, placed: 'hand' })
  })

  it('keeps a hand-placed board where the person put it, and the grid moves', async () => {
    const page = setup([...gridOf(8), board('X', RIGHT, 0, { placed: 'hand' })])
    page.drag('X', 3000, 0)
    page.agentWrites((boards) => [...boards, added('g8')])
    await page.history.undo()
    expect(page.at('X')).toMatchObject({ x: RIGHT, y: 0, placed: 'hand' })
    expect(page.covered()).toEqual([])
  })

  it('moves the board of the undo when a person put another one in its place', async () => {
    const page = setup([board('A', 0, 0, { placed: 'hand' }), board('B', 2000, 0)], [])
    page.drag('A', 1000, 0)
    page.agentWrites((boards) => boards.map((entry) => (entry.name === 'B' ? { ...entry, x: 100, placed: 'hand' } : entry)))
    await page.history.undo()
    expect(page.at('B')).toMatchObject({ x: 100, y: 0 })
    expect(page.at('A')).toMatchObject({ placed: 'hand' })
    expect(page.covered()).toEqual([])
  })

  it('lays the grid out again when the undo of a sub-section delete runs into boards that joined since', async () => {
    const sub: CanvasSection = { id: 's', title: 'S', parent: 'g' }
    const page = setup([...gridOf(7), board('s0', 64, 1700, { section: 's' })], [grid, sub])
    page.edit(deleteSectionEdits(sub, page.server(), [grid, sub]))
    page.agentWrites((boards) => [...boards, added('g8'), added('g9')])
    await page.history.undo()
    expect(page.at('s0').section).toBe('s')
    const rows = page.server().filter((entry) => entry.section === 'g').map((entry) => entry.y)
    expect([...new Set(rows)].sort((a, b) => a - b)).toEqual([0, 380, 760])
    expect(page.covered()).toEqual([])
  })

  it.each([
    ['a hand-placed board and a computed one', board('X0', 1136, 944, { placed: 'hand' }), board('X1', 1126, 1263)],
    ['two hand-placed boards', board('X0', 1531, 1268, { placed: 'hand' }), board('X1', 1162, 945, { placed: 'hand' })],
  ])('keeps %s apart that stood closer than a title bar, after an arrange', async (_name, x0, x1) => {
    const side: CanvasSection = { id: 'side', title: 'Side' }
    const page = setup([...gridOf(8), { ...x0, section: 'side' }, { ...x1, section: 'side' }], [grid, side])
    page.edit(sectionTidyEdits(side, page.server(), { mode: 'row', gap: 80 })!)
    page.agentWrites((boards) => [...boards, added('g8')])
    await page.history.undo()
    expect(page.framesCovered()).toEqual([])
    for (const { name, x, y, placed } of [x0, x1]) if (placed) expect(page.at(name)).toMatchObject({ x, y, placed })
  })

  it('clears a board that a program moved further under one it only touched before', async () => {
    const page = setup([board('A', 0, 0, { placed: 'hand' }), board('B', 0, 320)], [])
    page.drag('A', 2000, 0)
    page.agentWrites((boards) => boards.map((entry) => (entry.name === 'B' ? { ...entry, y: 100 } : entry)))
    await page.history.undo()
    expect(page.at('A')).toMatchObject({ x: 0, y: 0, placed: 'hand' })
    expect(page.covered()).toEqual([])
  })

  it('clears a board that the layout itself pushed onto another one', () => {
    const side: CanvasSection = { id: 'side', title: 'Side', layout: { mode: 'column', gap: 40 } }
    const inSide = { section: 'side' }
    const boards = [
      board('X1', 1685, 1453, { ...inSide, placed: 'hand' }),
      board('X2', 1613, 1696, inSide),
      board('X3', 1671, 2001),
      board('N', 2165, 1453, { ...inSide, width: 377, height: 577 }),
    ]
    const file: CanvasFile = { pages: [{ id: 'p', sections: [side], boards }] }
    const result = applyEdit(file, 'p', { boards: [{ name: 'X1', x: 1890, y: 1365, placed: 'hand' }], covers: [['X1', 'X2', 123, 17]] })
    if ('error' in result) throw new Error(result.error)
    const after = result.canvas.pages[0]!.boards as Board[]
    expect(after[0]).toMatchObject({ x: 1890, y: 1365 })
    expect(coveredPairs(after, new Set(after.map((entry) => entry.name)))).toEqual([])
  })

  it('returns a hand-placed board exactly when a program moved the axis the arrange kept', async () => {
    const side: CanvasSection = { id: 'side', title: 'Side' }
    const boards = [board('X0', 1190, 0, { section: 'side' }), board('X1', 1190, 678, { placed: 'hand', section: 'side' })]
    const page = setup([...gridOf(8), ...boards], [grid, side])
    page.edit(sectionTidyEdits(side, page.server(), { mode: 'column', gap: 80 })!)
    page.agentWrites((all) => [...all, added('g8')])
    expect(page.at('X1')).not.toMatchObject({ x: 1190 })
    await page.history.undo()
    expect(page.at('X1')).toMatchObject({ x: 1190, y: 678, placed: 'hand' })
    expect(page.covered()).toEqual([])
  })

  it('goes on to the exact older place after an undo that went elsewhere', async () => {
    const page = setup([board('A', 0, 0, { placed: 'hand' }), board('B', 3000, 0)], [])
    page.drag('A', 1000, 0)
    page.drag('A', 0, 900)
    page.agentWrites((boards) => boards.map((entry) => (entry.name === 'B' ? { ...entry, x: 1100, placed: 'hand' } : entry)))
    await page.history.undo()
    expect(page.covered()).toEqual([])
    await page.history.undo()
    expect(page.at('A')).toMatchObject({ x: 0, y: 0 })
    await page.history.redo()
    await page.history.redo()
    expect(page.at('A')).toMatchObject({ x: 1000, y: 900 })
  })
})

describe('undo when nobody else wrote', () => {
  it('restores a board that a person had put on top of another one, and redo does too', async () => {
    const page = setup([board('A', 0, 0), board('B', 1000, 0)], [])
    page.drag('A', 900, 0)
    page.drag('A', 0, 2000)
    await page.history.undo()
    expect(page.server()).toEqual([board('A', 900, 0, { placed: 'hand' }), board('B', 1000, 0)])
    await page.history.undo()
    await page.history.redo()
    expect(page.server()).toEqual([board('A', 900, 0, { placed: 'hand' }), board('B', 1000, 0)])
  })
})
