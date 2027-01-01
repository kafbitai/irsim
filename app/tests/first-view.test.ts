import { describe, expect, it } from 'vitest'
import { fitPage, layoutOf, nameRooms, pageInView, type PlacedBoard } from '../src/canvas/geometry'
import { SECTION_LABEL } from '../src/canvas/sections'

const board = (name: string, x: number, y: number, width = 400, height = 300): PlacedBoard => ({
  name,
  title: name,
  hash: '',
  x,
  y,
  width,
  height,
})

describe('nameRooms', () => {
  it('measures up to the nearest board above, and ignores one that is beside it', () => {
    const rooms = nameRooms([board('A', 0, 0), board('B', 0, 360), board('C', 500, 340)], [])
    expect(rooms.get('B')).toBe(60)
    expect(rooms.get('C')).toBe(rooms.get('A'))
  })

  it('stops at the top edge of the section that holds the board, and at the bottom of one above', () => {
    const rooms = nameRooms(
      [board('A', 40, 90), board('B', 40, 500)],
      [
        { x: 0, y: 0, width: 480, height: 430 },
        { x: 0, y: 440, width: 480, height: 420 },
      ],
    )
    expect(rooms.get('A')).toBe(90)
    expect(rooms.get('B')).toBe(60)
  })

  it('leaves no room for a board that another one covers', () => {
    expect(nameRooms([board('A', 0, 0), board('B', 0, 200)], []).get('B')).toBe(0)
  })
})

describe('fitPage', () => {
  const size = { width: 900, height: 800 }

  it('keeps the page clear of the toolbar and the zoom controls', () => {
    const { all, boards } = layoutOf([board('A', 0, 0, 1440, 6000)])
    const view = fitPage({ all, boards }, size, false)
    expect(view.y + all.y * view.k).toBeGreaterThanOrEqual(100)
    expect(view.y + (all.y + all.height) * view.k).toBeLessThanOrEqual(size.height - 72 + 0.001)
  })

  it('keeps the page and the tab of its first section clear of the taller toolbar of a phone', () => {
    const phone = { width: 390, height: 700 }
    const { all, boards } = layoutOf([board('A', 0, 0, 1440, 6000)])
    const view = fitPage({ all, boards }, phone, true)
    const toolbarBottom = 12 + 54
    expect(view.y + all.y * view.k).toBeGreaterThanOrEqual(toolbarBottom + SECTION_LABEL)
    expect(view.y + (all.y + all.height) * view.k).toBeLessThanOrEqual(phone.height - 16 - 54)
  })

  it('shows an empty page at 100%', () => {
    expect(fitPage(layoutOf([]), size, false).k).toBe(1)
  })
})

describe('pageInView', () => {
  const size = { width: 500, height: 500 }
  const boards = [board('A', 0, 0)]
  const at = (x: number) => ({ x, y: 50, k: 1 })

  it('stays as it was while a board is within the margin of the edge', () => {
    expect(pageInView(boards, at(50), size, false)).toBe(true)
    expect(pageInView(boards, at(-10), size, true)).toBe(true)
    expect(pageInView(boards, at(-10), size, false)).toBe(false)
    expect(pageInView(boards, at(-30), size, true)).toBe(false)
  })
})
