import { describe, expect, it } from 'vitest'
import { editsOf, type Move, moveRect, type Place, placeOf } from '../src/canvas/frame-edit'
import { createHistory } from '../src/canvas/history'
import { withCovers } from '../src/canvas/layout-sync'
import { deleteSectionEdits } from '../src/canvas/sections'
import type { CanvasSection } from '../src/canvas/types'
import { applyEdit, type CanvasEdit, type CanvasFile, coveredPairs, syncFromDisk } from '../src/lib/canvas-layout'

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
