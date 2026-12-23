import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { POST } from '../src/app/api/canvas/arrange/route'
import { answersRepeat, arrangeEdits, arrangeMessage, NOTHING_TO_ARRANGE } from '../src/canvas/arrange-result'
import { createSaveQueue } from '../src/canvas/save-queue'
import { applySectionEdit } from '../src/canvas/sections'
import { type Arranged, arrangeCanvasPage } from '../src/lib/arrange-canvas'
import { applyEdit, type CanvasFile, coveredPairs } from '../src/lib/canvas-layout'
import { arrangeContent } from '../src/lib/layout-engine.mjs'

type Board = { name: string; x: number; y: number; placed?: string }

const size = { width: 400, height: 300 }
const scattered = (): CanvasFile => ({
  version: 1,
  pages: [
    {
      id: 'p',
      title: 'P',
      sections: [
        { id: 's', title: 'Checkout', x: 0, y: 0, width: 3000, height: 3000 },
        { id: 't', title: 'Reports' },
      ],
      boards: [
        { name: 'A', title: 'A', x: 100, y: 100, ...size, section: 's' },
        { name: 'B', title: 'B', x: 900, y: 777, ...size, section: 's', placed: 'hand' },
        { name: 'C', title: 'C', x: 1800, y: 150, ...size, section: 't' },
        { name: 'D', title: 'D', x: 1500, y: 2100, ...size, placed: 'hand' },
      ],
    },
  ],
  overrides: { colors: {}, radius: {}, type: {} },
  bindings: {},
})

const pageOf = (canvas: CanvasFile) => canvas.pages[0] as unknown as { boards: Board[]; sections: object[] }
const places = (canvas: CanvasFile) => pageOf(canvas).boards.map(({ name, x, y }) => ({ name, x, y }))
const arrange = (canvas: CanvasFile, section: string | null = null) => {
  const result = arrangeCanvasPage(canvas, 'p', section, [])
  if ('error' in result) throw new Error(result.error)
  return result
}

describe('arrangeCanvasPage', () => {
  it('puts the boards where irsim arrange puts them and clears the hand marks', () => {
    const canvas = scattered()
    const { boards, sections } = pageOf(canvas)
    const expected = arrangeContent(boards as never[], sections as never[]) as unknown as { boards: Board[] }
    const result = arrange(canvas)
    expect(places(result.canvas)).toEqual(expected.boards.map(({ name, x, y }) => ({ name, x, y })))
    expect(pageOf(result.canvas).boards.some((board) => board.placed)).toBe(false)
  })

  it.each([null, 's'])('one undo restores every position, placed-by-hand mark and stored area (section %s)', (section) => {
    const canvas = scattered()
    const { canvas: next, arranged } = arrange(canvas, section)
    expect(arranged.moves.length).toBeGreaterThan(0)
    const { before, after } = arrangeEdits(arranged, pageOf(canvas).boards as never[])
    const undone = applyEdit(next, 'p', before)
    if ('error' in undone) throw new Error(undone.error)
    expect(pageOf(undone.canvas).boards).toEqual(pageOf(canvas).boards)
    expect(pageOf(undone.canvas).sections).toEqual(pageOf(canvas).sections)
    const redone = applyEdit(undone.canvas, 'p', after)
    expect(redone).toEqual({ canvas: next })
  })

  it('one undo puts overlapping boards back, and does not cover a board that took a place since', () => {
    const canvas = scattered()
    const [a, b] = pageOf(canvas).boards as [Board, Board]
    Object.assign(b, { x: a.x + 20, y: a.y + 20 })
    const { canvas: next, arranged } = arrange(canvas)
    const { before } = arrangeEdits(arranged, pageOf(canvas).boards as never[])
    const undone = applyEdit(next, 'p', before)
    if ('error' in undone) throw new Error(undone.error)
    expect(pageOf(undone.canvas).boards).toEqual(pageOf(canvas).boards)

    const taken = structuredClone(next)
    const d = pageOf(canvas).boards.find((board) => board.name === 'D') as Board
    pageOf(taken).boards.push({ name: 'New', title: 'New', x: d.x + 20, y: d.y + 20, ...size, placed: 'hand' } as Board)
    const clear = applyEdit(taken, 'p', before)
    if ('error' in clear) throw new Error(clear.error)
    const drawn = pageOf(clear.canvas).boards as never[]
    expect(coveredPairs(drawn, new Set(['New']))).toEqual([])
  })

  it('an undo skips a board that another writer deleted and puts the others back, and so does the redo', () => {
    const canvas = scattered()
    const { canvas: next, arranged } = arrange(canvas)
    const { before, after } = arrangeEdits(arranged, pageOf(canvas).boards as never[])
    const without = (from: CanvasFile) => pageOf(from).boards.filter((board) => board.name !== 'D')
    const left = structuredClone(next)
    pageOf(left).boards = without(left)
    const undone = applyEdit(left, 'p', before)
    if ('error' in undone) throw new Error(undone.error)
    expect(pageOf(undone.canvas).boards).toEqual(without(canvas))
    expect(undone.skipped).toEqual(['D'])
    expect(applyEdit(undone.canvas, 'p', after)).toEqual({ canvas: left, skipped: ['D'] })
    pageOf(left).boards = []
    expect(applyEdit(left, 'p', before)).toMatchObject({ status: 404 })
  })

  it('an undo keeps the new name of a section and does not bring a deleted one back', () => {
    const canvas = scattered()
    const { canvas: next, arranged } = arrange(canvas)
    const { before } = arrangeEdits(arranged, pageOf(canvas).boards as never[])
    const renamed = structuredClone(next)
    ;(pageOf(renamed).sections[0] as { title: string }).title = 'Payment'
    const undone = applyEdit(renamed, 'p', before)
    if ('error' in undone) throw new Error(undone.error)
    expect(pageOf(undone.canvas).sections[0]).toEqual({ ...pageOf(canvas).sections[0], title: 'Payment' })
    expect(pageOf(undone.canvas).boards).toEqual(pageOf(canvas).boards)
    const state = { sections: pageOf(renamed).sections as never[], sectionOf: {} }
    expect(applySectionEdit(state, before).sections).toEqual(pageOf(undone.canvas).sections as never[])

    pageOf(renamed).sections = pageOf(renamed).sections.slice(1)
    for (const board of pageOf(renamed).boards as { section?: string }[]) if (board.section === 's') delete board.section
    const gone = applyEdit(renamed, 'p', before)
    if ('error' in gone) throw new Error(gone.error)
    expect(pageOf(gone.canvas).sections).toEqual(pageOf(renamed).sections)
  })

  it('returns the same canvas when no board moves', () => {
    const { canvas } = arrange(scattered())
    const again = arrange(canvas)
    expect(again.canvas).toBe(canvas)
    expect(arrangeMessage(again.arranged, null)).toBe(NOTHING_TO_ARRANGE)
  })

  it('leaves boards outside the section and counts the neighbours it pushes', () => {
    const canvas = scattered()
    const boards = pageOf(canvas).boards as (Board & { section?: string })[]
    boards.push(
      ...['E', 'F', 'G', 'H'].map((name) => ({ name, title: name, x: 100, y: 100, ...size, section: 's' })),
    )
    const near = boards.find((board) => board.name === 'C') as Board
    near.x = 600
    near.y = 100
    const { arranged } = arrange(canvas, 's')
    const outside = arranged.moves.filter((move) => ['C', 'D'].includes(move.name))
    expect(outside.map((move) => move.name)).toEqual(['C'])
    expect(arranged.neighbours).toBe(1)
  })

  it('names an unknown page or section and a parent cycle', () => {
    expect(arrangeCanvasPage(scattered(), 'x', null, [])).toMatchObject({ status: 404 })
    expect(arrangeCanvasPage(scattered(), 'p', 'x', [])).toMatchObject({ status: 404 })
    const cycle = scattered()
    pageOf(cycle).sections = [
      { id: 's', title: 'S', parent: 't' },
      { id: 't', title: 'T', parent: 's' },
    ]
    expect(arrangeCanvasPage(cycle, 'p', 's', [])).toMatchObject({ status: 400 })
  })
})

describe('arrangeMessage', () => {
  const moved = (hand: boolean[], neighbours = 0): Arranged => ({
    moves: hand.map((placed, at) => ({
      name: `B${at}`,
      before: { x: 0, y: 0, ...size, ...(placed ? { placed: 'hand' as const } : {}) },
      rect: { x: 1, y: 1, ...size },
    })),
    neighbours,
    sections: [],
    after: {},
  })
  it('counts the boards, the ones placed by hand and the neighbours', () => {
    expect(arrangeMessage(moved([false, false]), null)).toBe('Arranged 2 boards')
    expect(arrangeMessage(moved([true, true, false]), null)).toBe('Arranged 3 boards, 2 of them placed by hand')
    expect(arrangeMessage(moved([true]), null)).toBe('Arranged 1 board, placed by hand')
    expect(arrangeMessage(moved([false, false, false], 1), 'Checkout')).toBe('Arranged 2 boards in Checkout, moved 1 nearby')
  })
})

describe('answersRepeat', () => {
  const entry = { label: 'arrange', before: {}, after: {}, at: 0 }
  const shown = { message: 'Arranged 2 boards', tone: 'info' as const, entry }
  const last = { entry, section: null }
  it('keeps the message of the same arrange, and asks for a new one when it is gone or of another section', () => {
    expect(answersRepeat(shown, last, entry, null)).toBe(true)
    expect(answersRepeat(null, last, entry, null)).toBe(false)
    expect(answersRepeat(shown, last, entry, 's')).toBe(false)
    expect(answersRepeat(shown, last, { ...entry }, null)).toBe(false)
  })
})

describe('createSaveQueue', () => {
  it('runs an arrange of another section after the one that runs, and drops a repeat of the same one', async () => {
    const queue = createSaveQueue()
    const ran: string[] = []
    let finish = () => {}
    const first = queue.addOnce('s', () => new Promise<void>((resolve) => (finish = resolve)).then(() => void ran.push('s')))
    expect(queue.addOnce('s', async () => void ran.push('again'))).toBeNull()
    const second = queue.addOnce('t', async () => void ran.push('t'))
    await Promise.resolve()
    finish()
    await Promise.all([first, second])
    expect(ran).toEqual(['s', 't'])
    await queue.addOnce('s', async () => void ran.push('s'))
    expect(ran).toEqual(['s', 't', 's'])
  })

  it('runs the next task after one that throws', async () => {
    const queue = createSaveQueue()
    const failed = queue.add(() => Promise.reject(new Error('no')))
    const next = queue.add(async () => 'ran')
    await expect(failed).rejects.toThrow('no')
    expect(await next).toBe('ran')
  })
})

describe('POST /api/canvas/arrange', () => {
  let root: string
  const saved = process.env.IRSIM_DESIGN_DIR
  const file = () => join(root, 'canvas.json')
  const post = (body: unknown) =>
    POST(new Request('http://x/api/canvas/arrange', { method: 'POST', body: JSON.stringify(body) }))

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'arrange-canvas-'))
    ;(globalThis as { __irsimCanvasSnapshot?: unknown }).__irsimCanvasSnapshot = null
    process.env.IRSIM_DESIGN_DIR = root
    writeFileSync(file(), JSON.stringify(scattered()))
  })
  afterEach(() => {
    if (saved === undefined) delete process.env.IRSIM_DESIGN_DIR
    else process.env.IRSIM_DESIGN_DIR = saved
    rmSync(root, { recursive: true, force: true })
  })

  it('moves the boards once when two requests arrive together', async () => {
    const [first, second] = await Promise.all([post({ page: 'p' }), post({ page: 'p' })])
    expect(((await first.json()) as Arranged).moves.length).toBeGreaterThan(0)
    expect(((await second.json()) as Arranged).moves).toEqual([])
  })

  it('does not write the file when nothing moves or the page is empty', async () => {
    const arranged = JSON.stringify(arrange(scattered()).canvas)
    writeFileSync(file(), arranged)
    expect((await post({ page: 'p' })).status).toBe(200)
    expect(readFileSync(file(), 'utf8')).toBe(arranged)
    const empty = scattered()
    ;(empty.pages[0] as { boards: unknown[] }).boards = []
    writeFileSync(file(), JSON.stringify(empty))
    ;(globalThis as { __irsimCanvasSnapshot?: unknown }).__irsimCanvasSnapshot = null
    expect(await (await post({ page: 'p' })).json()).toMatchObject({ moves: [] })
    expect(readFileSync(file(), 'utf8')).toBe(JSON.stringify(empty))
  })

  it('follows the links between the boards, as irsim arrange does', async () => {
    const canvas = scattered()
    ;(canvas.pages[0] as { sections: unknown[] }).sections = []
    for (const board of pageOf(canvas).boards) delete (board as { section?: string }).section
    writeFileSync(file(), JSON.stringify(canvas))
    writeFileSync(join(root, 'D.html'), '<board><a href="A.html">next</a></board>')
    const { boards } = pageOf(canvas)
    const expected = arrangeContent(boards as never[], [], { edges: [['D', 'A']] }) as unknown as { boards: Board[] }
    await post({ page: 'p' })
    expect(places(JSON.parse(readFileSync(file(), 'utf8')) as CanvasFile)).toEqual(
      expected.boards.map(({ name, x, y }) => ({ name, x, y })),
    )
  })
})
