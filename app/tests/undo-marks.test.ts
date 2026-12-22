import { describe, expect, it } from 'vitest'
import { editsOf, type Move, moveRect, placeOf, resizeRect } from '../src/canvas/frame-edit'
import { createHistory } from '../src/canvas/history'
import { applyPlaces, type LocalRect } from '../src/canvas/layout-sync'
import { moveSectionEdits } from '../src/canvas/sections'
import { sectionTidyEdits } from '../src/canvas/tidy-section'
import { applyEdit, type CanvasEdit, type CanvasFile } from '../src/lib/canvas-layout'

type Board = { name: string; x: number; y: number; width: number; height: number; section?: string; placed?: 'hand' }
const section = { id: 's', title: 'S', x: -64, y: -112, width: 2000, height: 1000 }
const board = (name: string, x: number, placed?: 'hand'): Board => ({
  name,
  x,
  y: 0,
  width: 400,
  height: 300,
  section: 's',
  ...(placed ? { placed } : {}),
})

/** A page on the server and what one browser tab knows of it: the boards it loaded and its own edits. */
function setup() {
  let file: CanvasFile = { pages: [{ id: 'p', sections: [section], boards: [board('A', 0), board('B', 900, 'hand')] }] }
  const loaded = file.pages[0]!.boards as Board[]
  let local: Record<string, LocalRect> = {}
  const write = (edit: CanvasEdit) => {
    const result = applyEdit(file, 'p', edit)
    if ('error' in result) throw new Error(result.error)
    file = result.canvas
  }
  const send = (edit: CanvasEdit) => {
    write(edit)
    local = applyPlaces(local, edit.boards, loaded)
  }
  const history = createHistory(async (edit) => {
    send(edit)
    return { ok: true }
  })
  const boards = () => loaded.map(({ placed, ...rest }) => ({ ...rest, ...(local[rest.name] ?? { placed }) }))
  const edit = ({ before, after }: { before: CanvasEdit; after: CanvasEdit }, merge?: string) => {
    send(after)
    history.record('edit', before, after, merge)
  }
  const movesOf = (names: string[], dx: number, dy: number): Move[] =>
    boards()
      .filter((entry) => names.includes(entry.name))
      .map((entry) => ({ name: entry.name, rect: moveRect(entry, dx, dy), before: placeOf(entry) }))
  return {
    history,
    write,
    edit,
    boards,
    movesOf,
    drag: (names: string[], dx: number, dy: number) => edit(editsOf(movesOf(names, dx, dy))),
    server: () => file.pages[0]!.boards as Board[],
    page: () => file.pages[0]!,
    text: () => JSON.stringify(file),
  }
}
const marks = (boards: { name: string; placed?: 'hand' | undefined }[]) =>
  boards.filter((entry) => entry.placed === 'hand').map((entry) => entry.name)

describe('undo and redo of the placement mark', () => {
  it('restores the file of a drag of several boards, and redo marks them again', async () => {
    const page = setup()
    const start = page.text()
    page.drag(['A', 'B'], 50, 20)
    const dragged = page.text()
    expect(marks(page.server())).toEqual(['A', 'B'])
    await page.history.undo()
    expect(page.text()).toBe(start)
    await page.history.redo()
    expect(page.text()).toBe(dragged)
  })

  it('goes back one drag at a time, without a new load of the page in between', async () => {
    const page = setup()
    page.drag(['A'], 50, 0)
    page.drag(['A'], 0, 70)
    await page.history.undo()
    expect(page.server()[0]).toMatchObject({ x: 50, y: 0, placed: 'hand' })
    await page.history.undo()
    expect(page.server()[0]).toEqual(board('A', 0))
    expect(marks(page.boards())).toEqual(['B'])
  })

  it('restores the marks and the stored area after a section drag', async () => {
    const page = setup()
    const moves = page.movesOf(['A', 'B'], 300, 0)
    const boards = editsOf(moves)
    const area = moveSectionEdits('s', [section], 300, 0)!
    page.edit({ before: { ...boards.before, ...area.before }, after: { ...boards.after, ...area.after } })
    expect(marks(page.server())).toEqual(['A', 'B'])
    await page.history.undo()
    expect(page.server()).toEqual([board('A', 0), board('B', 900, 'hand')])
    expect(page.page().sections).toEqual([section])
  })

  it('restores the marks an Arrange cleared, and redo clears them again', async () => {
    const page = setup()
    page.edit(sectionTidyEdits(section, page.boards(), { mode: 'row', gap: 40 })!)
    expect(marks(page.server())).toEqual([])
    await page.history.undo()
    expect(page.server()).toEqual([board('A', 0), board('B', 900, 'hand')])
    await page.history.redo()
    expect(page.server()[1]).toEqual(board('B', 440))
  })

  it('restores the mark of a resize that moved the board, and leaves it alone when the board stayed', async () => {
    const page = setup()
    const resize = (handle: 'w' | 'e') => {
      const entry = page.boards()[0]!
      page.edit(editsOf([{ name: 'A', rect: resizeRect(entry, handle, 40, 0), before: placeOf(entry) }]))
    }
    resize('e')
    expect(page.server()[0]).not.toHaveProperty('placed')
    resize('w')
    expect(page.server()[0]).toMatchObject({ x: 40, placed: 'hand' })
    await page.history.undo()
    await page.history.undo()
    expect(page.server()[0]).toEqual(board('A', 0))
  })

  it('keeps the axis another writer changed, with its mark, through a drag, undo and redo of the other axis', async () => {
    const page = setup()
    page.write({ boards: [{ name: 'A', y: 500 }] })
    page.drag(['A'], 50, 0)
    expect(page.server()[0]).toEqual({ ...board('A', 50, 'hand'), y: 500 })
    await page.history.undo()
    expect(page.server()[0]).toEqual({ ...board('A', 0, 'hand'), y: 500 })
    await page.history.redo()
    expect(page.server()[0]).toEqual({ ...board('A', 50, 'hand'), y: 500 })
  })

  it('marks nothing when another writer computed the axis the undo keeps', async () => {
    const page = setup()
    page.drag(['A', 'B'], 50, 0)
    page.write({ boards: [{ name: 'A', y: 500, placed: null }, { name: 'B', y: 600, width: 700, placed: null }] })
    await page.history.undo()
    expect(page.server()).toEqual([{ ...board('A', 0), y: 500 }, { ...board('B', 900, 'hand'), y: 600, width: 700 }])
  })

  it('restores both axes and the mark of two nudges that became one entry', async () => {
    const page = setup()
    page.edit(editsOf(page.movesOf(['A'], 10, 0)), 'nudge')
    page.edit(editsOf(page.movesOf(['A'], 0, 10)), 'nudge')
    expect(page.server()[0]).toEqual({ ...board('A', 10, 'hand'), y: 10 })
    await page.history.undo()
    expect(page.server()[0]).toEqual(board('A', 0))
    expect(page.history.canUndo()).toBe(false)
  })

  it('keeps the mark another writer set when the undo restores only a size', async () => {
    const page = setup()
    const entry = page.boards()[0]!
    page.edit(editsOf([{ name: 'A', rect: { ...moveRect(entry, 0, 0), width: 500 }, before: placeOf(entry) }]))
    page.write({ boards: [{ name: 'A', x: 80 }] })
    await page.history.undo()
    expect(page.server()[0]).toEqual({ ...board('A', 80), placed: 'hand' })
  })
})
