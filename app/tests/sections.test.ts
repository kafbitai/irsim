import { describe, expect, it } from 'vitest'
import { applyEdit, type CanvasEdit, type CanvasFile } from '../src/lib/canvas-layout'
import {
  applySectionEdit,
  assignEdits,
  colorEdits,
  moveSectionEdits,
  resizeSectionEdits,
  sectionAt,
  createSectionEdits,
  defaultTitle,
  deleteSectionEdits,
  detachSectionEdits,
  initialSectionState,
  newSectionId,
  placedSections,
  sectionBounds,
  sharedSection,
  withMembership,
} from '../src/canvas/sections'

const board = (name: string, x: number, y: number, section?: string) => ({
  name,
  x,
  y,
  width: 300,
  height: 200,
  ...(section ? { section } : {}),
})

describe('sectionBounds', () => {
  const boards = [board('A', 100, 200, 's'), board('B', 500, 300, 's'), board('C', 0, 0)]
  it('pads the member bounds and adds nothing for the label', () => {
    expect(sectionBounds({ id: 's', title: 'S' }, boards)).toEqual({
      x: 100 - 64,
      y: 200 - 48 - 64,
      width: 700 + 128,
      height: 348 + 128,
    })
  })
  it('is null and not drawn without members', () => {
    expect(sectionBounds({ id: 'x', title: 'X' }, boards)).toBeNull()
    expect(
      placedSections(
        [
          { id: 'x', title: 'X' },
          { id: 's', title: 'S' },
        ],
        boards,
      ),
    ).toHaveLength(1)
  })
})

describe('nested sections', () => {
  const sections = [
    { id: 'child', title: 'Child', parent: 'top' },
    { id: 'top', title: 'Top', color: 'blue' as const },
  ]
  const boards = [board('A', 0, 0, 'child'), board('B', 1000, 0, 'top')]
  it('holds the child area with a margin and draws parents first', () => {
    const placed = placedSections(sections, boards)
    expect(placed.map((item) => item.section.id)).toEqual(['top', 'child'])
    const [top, child] = placed
    expect(top!.bounds.x).toBeLessThan(child!.bounds.x)
    expect(top!.bounds.x + top!.bounds.width).toBeGreaterThan(child!.bounds.x + child!.bounds.width)
    expect(top!.members).toEqual(['A', 'B'])
    expect(child!.members).toEqual(['A'])
  })
  it('keeps only a color the section has itself, so a plain sub-section can read as a card', () => {
    expect(placedSections(sections, boards).map((item) => item.color)).toEqual(['blue', null])
  })
  it('counts the boards a section holds itself', () => {
    expect(placedSections(sections, boards).map((item) => item.own)).toEqual([1, 1])
  })
  it('makes a sub-section when the boards share a section', () => {
    const made = createSectionEdits(['A'], boards, sections)
    expect(made.section.parent).toBe('child')
    expect(createSectionEdits(['A', 'B'], boards, sections).section.parent).toBeUndefined()
  })
  it('stops at three levels', () => {
    const deep = [
      { id: 'a', title: 'A' },
      { id: 'b', title: 'B', parent: 'a' },
      { id: 'c', title: 'C', parent: 'b' },
    ]
    expect(createSectionEdits(['X'], [board('X', 0, 0, 'c')], deep).section.parent).toBeUndefined()
  })
})

describe('ids and titles', () => {
  it('picks the next free id and title', () => {
    expect(newSectionId([])).toBe('section-1')
    expect(newSectionId(['section-1', 'section-2'])).toBe('section-3')
    expect(newSectionId(['section-2'])).toBe('section-3')
    expect(defaultTitle([])).toBe('Section 1')
    expect(defaultTitle([{ id: 'a', title: 'Section 2' }])).toBe('Section 3')
  })
})

describe('applySectionEdit mirrors the server', () => {
  const canvas: CanvasFile = {
    pages: [
      {
        id: 'p',
        sections: [{ id: 'a', title: 'A' }],
        boards: [
          { name: 'X', x: 0, y: 0, width: 300, height: 200, section: 'a' },
          { name: 'Y', x: 0, y: 0, width: 300, height: 200 },
        ],
      },
    ],
  }
  const state = initialSectionState(
    [{ id: 'a', title: 'A' }],
    [{ name: 'X', section: 'a' }, { name: 'Y' }],
  )
  const serverState = (edit: CanvasEdit) => {
    const result = applyEdit(canvas, 'p', edit)
    if (!('canvas' in result)) throw new Error(result.error)
    const page = result.canvas.pages[0]!
    return {
      sections: page.sections,
      sectionOf: Object.fromEntries(
        page.boards.filter((b) => typeof b.section === 'string').map((b) => [b.name, b.section]),
      ),
    }
  }
  const edits: CanvasEdit[] = [
    { sections: { set: [{ id: 'b', title: 'B' }] }, boards: [{ name: 'Y', section: 'b' }] },
    { sections: { remove: ['a'] } },
    { sections: { set: [{ id: 'a', title: 'Renamed' }] } },
    { boards: [{ name: 'X', section: null }] },
  ]
  for (const edit of edits) {
    it(`matches applyEdit for ${JSON.stringify(edit)}`, () => {
      expect(applySectionEdit(state, edit)).toEqual(serverState(edit))
    })
  }
  it('keeps the object for a geometry edit', () => {
    expect(applySectionEdit(state, { boards: [{ name: 'X', x: 5 }] })).toBe(state)
  })
})

describe('edit builders', () => {
  const sections = [{ id: 'a', title: 'A', variantOf: 'V' }]
  const boards = [board('X', 0, 0, 'a'), board('Y', 0, 0)]
  const state = initialSectionState(sections, boards)

  it('create then revert restores membership', () => {
    const { section, before, after } = createSectionEdits(['X', 'Y'], boards, sections)
    expect(section).toEqual({ id: 'section-2', title: 'Section 2' })
    const created = applySectionEdit(state, after)
    expect(created.sectionOf).toEqual({ X: 'section-2', Y: 'section-2' })
    expect(applySectionEdit(created, before)).toEqual(state)
  })
  it('delete clears members and the revert brings them back', () => {
    const { before, after } = deleteSectionEdits(sections[0]!, boards)
    const deleted = applySectionEdit(state, after)
    expect(deleted).toEqual({ sections: [], sectionOf: {} })
    expect(applySectionEdit(deleted, before)).toEqual(state)
  })
  it('assign and revert', () => {
    const { before, after } = assignEdits(['X', 'Y'], boards, null)
    const cleared = applySectionEdit(state, after)
    expect(cleared.sectionOf).toEqual({})
    expect(applySectionEdit(cleared, before)).toEqual(state)
  })
  it('reads the shared section', () => {
    expect(sharedSection(['X'], boards)).toBe('a')
    expect(sharedSection(['Y'], boards)).toBeNull()
    expect(sharedSection(['X', 'Y'], boards)).toBeUndefined()
  })
  it('withMembership keeps agreeing boards', () => {
    const [x, y] = withMembership(boards, { Y: 'a' })
    expect(x).toEqual(board('X', 0, 0))
    expect(y?.section).toBe('a')
    expect(withMembership(boards, { X: 'a' })[0]).toBe(boards[0])
  })
})

describe('stored area, resize, move and color edits', () => {
  const sections = [
    { id: 'top', title: 'Top', x: 0, y: 0, width: 2000, height: 1000 },
    { id: 'sub', title: 'Sub', parent: 'top', x: 100, y: 100, width: 500, height: 400 },
  ]
  const boards = [board('A', 500, 400, 'sub')]

  it('keeps the stored area when it holds the boards and grows to hold them otherwise', () => {
    const [top] = placedSections(sections, boards)
    expect(top!.bounds).toEqual({ x: 0, y: 0, width: 2000, height: 1000 })
    const small = placedSections([{ id: 'top', title: 'Top', x: 600, y: 500, width: 10, height: 10 }], [board('A', 0, 0, 'top')])
    expect(small[0]!.bounds.x).toBeLessThanOrEqual(0 - 64)
    expect(small[0]!.fit).toEqual({ x: -64, y: -48 - 64, width: 300 + 128, height: 248 + 128 })
  })

  it('does not draw a stored area without a board', () => {
    expect(placedSections([{ id: 'e', title: 'E', x: 0, y: 0, width: 5, height: 5 }], [])).toEqual([])
  })

  it('moves the stored area of the section and of the sections below it', () => {
    const edits = moveSectionEdits('top', sections, 10, -20)!
    expect(edits.after.sections?.set).toEqual([
      { id: 'top', title: 'Top', x: 10, y: -20, width: 2000, height: 1000 },
      { id: 'sub', title: 'Sub', x: 110, y: 80, width: 500, height: 400 },
    ])
    expect(moveSectionEdits('top', [{ id: 'top', title: 'Top' }], 1, 1)).toBeNull()
  })

  it('resizes and restores, with null for no stored area', () => {
    const { before, after } = resizeSectionEdits({ id: 'a', title: 'A' }, { x: 1, y: 2, width: 3, height: 4 })
    const state = initialSectionState([{ id: 'a', title: 'A' }], [])
    const grown = applySectionEdit(state, after)
    expect(grown.sections[0]).toEqual({ id: 'a', title: 'A', x: 1, y: 2, width: 3, height: 4 })
    expect(applySectionEdit(grown, before).sections[0]).toEqual({ id: 'a', title: 'A' })
  })

  it('sets and restores a color', () => {
    const section = { id: 'a', title: 'A' }
    const { before, after } = colorEdits(section, 'red')
    const state = initialSectionState([section], [])
    const red = applySectionEdit(state, after)
    expect(red.sections[0]?.color).toBe('red')
    expect(applySectionEdit(red, before).sections[0]).toEqual({ id: 'a', title: 'A' })
  })

  it('finds the deepest section that holds a frame center', () => {
    const placed = placedSections(sections, boards)
    expect(sectionAt({ x: 500, y: 400, width: 100, height: 100 }, placed)).toBe('sub')
    expect(sectionAt({ x: 1500, y: 800, width: 100, height: 100 }, placed)).toBe('top')
    expect(sectionAt({ x: 5000, y: 5000, width: 100, height: 100 }, placed)).toBeNull()
  })
})

describe('server accepts a stored area only whole', () => {
  const file = (): CanvasFile => ({
    pages: [{ id: 'p', sections: [{ id: 'a', title: 'A' }], boards: [] }],
  })
  it('refuses a partial or non-positive area and keeps a whole one', () => {
    expect(applyEdit(file(), 'p', { sections: { set: [{ id: 'a', title: 'A', x: 1 }] } })).toMatchObject({ status: 400 })
    expect(applyEdit(file(), 'p', { sections: { set: [{ id: 'a', title: 'A', x: 0, y: 0, width: 0, height: 5 }] } })).toMatchObject({ status: 400 })
    const result = applyEdit(file(), 'p', { sections: { set: [{ id: 'a', title: 'A', x: 1.4, y: 2, width: 30, height: 40 }] } })
    expect('canvas' in result && result.canvas.pages[0]?.sections).toEqual([{ id: 'a', title: 'A', x: 1, y: 2, width: 30, height: 40 }])
  })
})

describe('detachSectionEdits (Remove from section on a subsection)', () => {
  it('detaches a subsection to top-level without ungrouping its frames or child sections, and undo restores it', () => {
    const sections = [
      { id: 'parent', title: 'Parent' },
      { id: 'sub', title: 'Sub', parent: 'parent' },
      { id: 'leaf', title: 'Leaf', parent: 'sub' },
    ]
    const boards = [board('A', 0, 0, 'parent'), board('B', 400, 0, 'sub'), board('C', 800, 0, 'leaf')]
    const edits = detachSectionEdits(sections[1]!, sections)
    expect(edits).not.toBeNull()

    const initial = initialSectionState(sections, boards)
    const after = applySectionEdit(initial, edits!.after)
    expect(after.sections.find((s) => s.id === 'sub')?.parent).toBeUndefined()
    expect(after.sections.find((s) => s.id === 'leaf')?.parent).toBe('sub')
    expect(after.sectionOf).toEqual({ A: 'parent', B: 'sub', C: 'leaf' })

    const undone = applySectionEdit(after, edits!.before)
    expect(undone.sections.find((s) => s.id === 'sub')?.parent).toBe('parent')
    expect(undone.sectionOf).toEqual(initial.sectionOf)
  })

  it('promotes a nested subsection to its grandparent, and undo restores its parent', () => {
    const sections = [
      { id: 'gp', title: 'Grandparent' },
      { id: 'parent', title: 'Parent', parent: 'gp' },
      { id: 'sub', title: 'Sub', parent: 'parent' },
    ]
    const boards = [board('A', 0, 0, 'sub')]
    const edits = detachSectionEdits(sections[2]!, sections)
    expect(edits).not.toBeNull()

    const initial = initialSectionState(sections, boards)
    const after = applySectionEdit(initial, edits!.after)
    expect(after.sections.find((s) => s.id === 'sub')?.parent).toBe('gp')
    expect(after.sectionOf).toEqual({ A: 'sub' })

    const undone = applySectionEdit(after, edits!.before)
    expect(undone.sections.find((s) => s.id === 'sub')?.parent).toBe('parent')
  })

  it('returns null for a top-level section', () => {
    const sections = [{ id: 'top', title: 'Top' }]
    expect(detachSectionEdits(sections[0]!, sections)).toBeNull()
  })
})

describe('deleteSectionEdits on subsections and top-level sections', () => {
  it('reparents direct boards and nested subsections into the parent section without moving them when parent has no layout', () => {
    const sections = [
      { id: 'parent', title: 'Parent' },
      { id: 'sub', title: 'Sub', parent: 'parent' },
      { id: 'leaf', title: 'Leaf', parent: 'sub' },
    ]
    const boards = [
      board('P1', 0, 0, 'parent'),
      board('S1', 420, 50, 'sub'),
      board('L1', 900, 50, 'leaf'),
    ]
    const { before, after } = deleteSectionEdits(sections[1]!, boards, sections)
    const file: CanvasFile = { pages: [{ id: 'p', sections, boards }] }
    const applied = applyEdit(file, 'p', after)
    expect('canvas' in applied).toBe(true)
    if (!('canvas' in applied)) return
    const page = applied.canvas.pages[0]!
    expect(page.sections?.map((s) => ({ id: s.id, parent: s.parent }))).toEqual([
      { id: 'parent', parent: undefined },
      { id: 'leaf', parent: 'parent' },
    ])
    expect(page.boards.find((b) => b.name === 'S1')).toMatchObject({ section: 'parent', x: 420, y: 50 })
    expect(page.boards.find((b) => b.name === 'P1')).toMatchObject({ section: 'parent', x: 0, y: 0 })
    expect(page.boards.find((b) => b.name === 'L1')).toMatchObject({ section: 'leaf', x: 900, y: 50 })

    const undone = applyEdit(applied.canvas, 'p', before)
    expect('canvas' in undone).toBe(true)
    if (!('canvas' in undone)) return
    expect(undone.canvas.pages[0]?.boards.find((b) => b.name === 'S1')?.section).toBe('sub')
    expect(undone.canvas.pages[0]?.sections?.find((s) => s.id === 'leaf')?.parent).toBe('sub')
  })

  it('lays out reparented boards in the parent grid layout and restores on undo', () => {
    const sections = [
      { id: 'parent', title: 'Parent', layout: { mode: 'grid' as const, gap: 40, columns: 2 } },
      { id: 'sub', title: 'Sub', parent: 'parent' },
    ]
    const boards = [
      board('A', 0, 0, 'parent'),
      board('B', 600, 0, 'sub'),
      board('C', 1000, 0, 'sub'),
    ]
    const { before, after } = deleteSectionEdits(sections[1]!, boards, sections)
    const file: CanvasFile = { pages: [{ id: 'p', sections, boards }] }
    const applied = applyEdit(file, 'p', after)
    expect('canvas' in applied).toBe(true)
    if (!('canvas' in applied)) return
    const nextBoards = applied.canvas.pages[0]!.boards
    expect(nextBoards.map((b) => ({ name: b.name, section: b.section, x: b.x, y: b.y }))).toEqual([
      { name: 'A', section: 'parent', x: 0, y: 0 },
      { name: 'B', section: 'parent', x: 340, y: 0 },
      { name: 'C', section: 'parent', x: 0, y: 288 },
    ])

    const undone = applyEdit(applied.canvas, 'p', before)
    expect('canvas' in undone).toBe(true)
    if (!('canvas' in undone)) return
    expect(undone.canvas.pages[0]!.boards.map((b) => ({ name: b.name, section: b.section, x: b.x, y: b.y }))).toEqual([
      { name: 'A', section: 'parent', x: 0, y: 0 },
      { name: 'B', section: 'sub', x: 600, y: 0 },
      { name: 'C', section: 'sub', x: 1000, y: 0 },
    ])
  })

  const afterDelete = (sections: Parameters<typeof deleteSectionEdits>[2], boards: ReturnType<typeof board>[]) => {
    const { before, after } = deleteSectionEdits(sections!.find((entry) => entry.id === 'sub')!, boards, sections)
    const applied = applyEdit({ pages: [{ id: 'p', sections, boards }] }, 'p', after)
    if (!('canvas' in applied)) throw new Error(applied.error)
    const undone = applyEdit(applied.canvas, 'p', before)
    if (!('canvas' in undone)) throw new Error(undone.error)
    return { deleted: applied.canvas.pages[0]!.boards, undone: undone.canvas.pages[0]!.boards }
  }
  const covers = (boards: Record<string, unknown>[]) => {
    const rects = boards as unknown as { name: string; x: number; y: number; width: number; height: number }[]
    return rects.flatMap((a, at) =>
      rects.slice(at + 1).flatMap((b) =>
        a.x < b.x + b.width && b.x < a.x + a.width && a.y - 48 < b.y + b.height && b.y - 48 < a.y + a.height ? [`${a.name}/${b.name}`] : [],
      ),
    )
  }

  it('keeps hand-placed boards still, lays the others out around them, and marks nothing', () => {
    const sections = [
      { id: 'parent', title: 'Parent', layout: { mode: 'grid' as const, gap: 40, columns: 2 } },
      { id: 'sub', title: 'Sub', parent: 'parent' },
    ]
    const hand = (name: string, x: number, y: number, section: string) => ({ ...board(name, x, y, section), placed: 'hand' as const })
    const boards = [board('A', 0, 0, 'parent'), hand('H', 340, 20, 'parent'), board('B', 900, 0, 'sub'), hand('K', 1300, 700, 'sub')]
    const { deleted, undone } = afterDelete(sections, boards)
    expect(deleted.find((entry) => entry.name === 'H')).toEqual(boards[1]!)
    expect(deleted.find((entry) => entry.name === 'K')).toEqual({ ...boards[3]!, section: 'parent' })
    expect(deleted.filter((entry) => entry.placed).map((entry) => entry.name)).toEqual(['H', 'K'])
    expect(deleted.find((entry) => entry.name === 'B')?.x).not.toBe(900)
    expect(covers(deleted)).toEqual([])
    expect(undone).toEqual(boards)
  })

  it('keeps what another writer moved on the other axis, with its mark, through delete, undo and redo', () => {
    const sections = [
      { id: 'parent', title: 'Parent', layout: { mode: 'row' as const, gap: 40 } },
      { id: 'sub', title: 'Sub', parent: 'parent' },
    ]
    const boards = [board('A', 0, 0, 'parent'), board('B', 900, 0, 'sub')]
    const { before, after } = deleteSectionEdits(sections[1]!, boards, sections)
    let file: CanvasFile = { pages: [{ id: 'p', sections, boards }] }
    const write = (edit: Parameters<typeof applyEdit>[2]) => {
      const result = applyEdit(file, 'p', edit)
      if (!('canvas' in result)) throw new Error(result.error)
      file = result.canvas
      return file.pages[0]!.boards[1]
    }
    write({ boards: [{ name: 'B', y: 500 }] })
    const deleted = write(after)
    expect(deleted).toMatchObject({ section: 'parent', y: 500, placed: 'hand' })
    expect(deleted?.x).not.toBe(900)
    expect(write(before)).toMatchObject({ section: 'sub', x: 900, y: 500, placed: 'hand' })
    expect(write(after)).toEqual(deleted!)
  })

  it('does not lay boards out over a sub-section that stays in the parent', () => {
    const sections = [
      { id: 'parent', title: 'Parent', layout: { mode: 'row' as const, gap: 40 } },
      { id: 'sub', title: 'Sub', parent: 'parent' },
      { id: 'leaf', title: 'Leaf', parent: 'sub' },
    ]
    const boards = [board('A', 0, 0, 'parent'), board('L', 500, 0, 'leaf'), board('B', 1000, 0, 'sub')]
    const { deleted } = afterDelete(sections, boards)
    expect(deleted.find((entry) => entry.name === 'L')).toEqual(boards[1]!)
    expect(covers(deleted)).toEqual([])
  })

  it('moves nothing in a flow parent, whose order comes from board links', () => {
    const sections = [
      { id: 'parent', title: 'Parent', layout: { mode: 'flow' as const } },
      { id: 'sub', title: 'Sub', parent: 'parent' },
    ]
    const boards = [board('A', 0, 0, 'parent'), board('B', 900, 300, 'sub')]
    expect(afterDelete(sections, boards).deleted).toEqual([boards[0]!, { ...boards[1]!, section: 'parent' }])
  })

  it('lays out reparented boards in the parent column layout', () => {
    const sections = [
      { id: 'parent', title: 'Parent', layout: { mode: 'column' as const, gap: 40 } },
      { id: 'sub', title: 'Sub', parent: 'parent' },
    ]
    const boards = [board('A', 100, 50, 'parent'), board('B', 500, 50, 'sub')]
    const { after } = deleteSectionEdits(sections[1]!, boards, sections)
    const file: CanvasFile = { pages: [{ id: 'p', sections, boards }] }
    const applied = applyEdit(file, 'p', after)
    expect('canvas' in applied).toBe(true)
    if (!('canvas' in applied)) return
    expect(applied.canvas.pages[0]!.boards.map((b) => ({ name: b.name, section: b.section, x: b.x, y: b.y }))).toEqual([
      { name: 'A', section: 'parent', x: 100, y: 50 },
      { name: 'B', section: 'parent', x: 100, y: 338 },
    ])
  })

  it('lays out reparented boards in the parent row layout', () => {
    const sections = [
      { id: 'parent', title: 'Parent', layout: { mode: 'row' as const, gap: 40 } },
      { id: 'sub', title: 'Sub', parent: 'parent' },
    ]
    const boards = [board('A', 100, 50, 'parent'), board('B', 100, 400, 'sub')]
    const { after } = deleteSectionEdits(sections[1]!, boards, sections)
    const file: CanvasFile = { pages: [{ id: 'p', sections, boards }] }
    const applied = applyEdit(file, 'p', after)
    expect('canvas' in applied).toBe(true)
    if (!('canvas' in applied)) return
    expect(applied.canvas.pages[0]!.boards.map((b) => ({ name: b.name, section: b.section, x: b.x, y: b.y }))).toEqual([
      { name: 'A', section: 'parent', x: 100, y: 50 },
      { name: 'B', section: 'parent', x: 440, y: 50 },
    ])
  })

  it('keeps children positions and ejects direct boards to top-level when deleting a top-level section', () => {
    const sections = [
      { id: 'top', title: 'Top', layout: { mode: 'grid' as const, gap: 40, columns: 2 } },
      { id: 'sub', title: 'Sub', parent: 'top' },
    ]
    const boards = [board('A', 100, 200, 'top'), board('B', 600, 300, 'sub')]
    const { after } = deleteSectionEdits(sections[0]!, boards, sections)
    const file: CanvasFile = { pages: [{ id: 'p', sections, boards }] }
    const applied = applyEdit(file, 'p', after)
    expect('canvas' in applied).toBe(true)
    if (!('canvas' in applied)) return
    expect(applied.canvas.pages[0]!.boards.map((b) => ({ name: b.name, section: b.section, x: b.x, y: b.y }))).toEqual([
      { name: 'A', section: undefined, x: 100, y: 200 },
      { name: 'B', section: 'sub', x: 600, y: 300 },
    ])
    expect(applied.canvas.pages[0]!.sections).toEqual([{ id: 'sub', title: 'Sub' }])
  })
})
