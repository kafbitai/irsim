import { describe, expect, it } from 'vitest'
import { clusterGroups, placeClusters } from '../src/canvas/clusters'
import { layoutOf, nameRooms, type PlacedBoard } from '../src/canvas/geometry'
import { placedSections } from '../src/canvas/sections'
import type { CanvasSection } from '../src/canvas/types'
import { arrangeContent, layoutPage } from '../src/lib/layout-engine.mjs'

const STATES = ['', 'Dark', 'Phone', 'Empty']
const SUBJECTS = ['Login', 'Cart', 'Order', 'Profile', 'Search', 'Invoice']
const screens = (section: string): PlacedBoard[] =>
  SUBJECTS.flatMap((subject, row) =>
    STATES.map((state, column) => ({
      name: `${section}${subject}${state}`,
      title: '',
      hash: '',
      x: column * 7,
      y: row * 5,
      width: state === 'Phone' ? 390 : 1440,
      height: state === 'Phone' ? 844 : 900,
      section,
    })),
  )
const place = (boards: PlacedBoard[], sections: CanvasSection[]) => {
  const sectionOf = Object.fromEntries(boards.flatMap((board) => (board.section ? [[board.name, board.section]] : [])))
  const placed = placedSections(sections, boards)
  const areas = placed.map((entry) => entry.bounds)
  const sectionBounds = new Map(placed.map((entry) => [entry.section.id, entry.bounds]))
  return placeClusters(clusterGroups(boards, sectionOf, sections), boards, nameRooms(boards, areas), sectionBounds)
}
const arranged = () => arrangeContent([...screens('Desk'), ...screens('Shop')], [{ id: 'Desk', title: 'Desk' }, { id: 'Shop', title: 'Shop' }])!

describe('placeClusters', () => {
  it('names every cluster of an arranged page, with room for the name when the page is in view', () => {
    const { boards, sections } = arranged()
    const { clusters, under } = place(boards, sections)
    expect(clusters.map(({ section, name }) => `${section} ${name}`).sort()).toEqual(
      ['Desk', 'Shop'].flatMap((id) => SUBJECTS.map((subject) => `${id} ${subject}`)).sort(),
    )
    const { all } = layoutOf(boards, sections)
    const k = Math.min(1300 / all.width, 680 / all.height)
    for (const cluster of clusters) {
      expect(cluster.room * k).toBeGreaterThanOrEqual(21)
      expect(cluster.boards.some((name) => under.get(name) === cluster.room)).toBe(true)
    }
  })

  it('names no cluster that a build put next to other boards, and none in a section with a layout', () => {
    const sections: CanvasSection[] = [{ id: 'Desk', title: 'Desk' }]
    const unplaced = screens('Desk').map(({ x: _x, y: _y, ...board }) => board)
    const built = layoutPage(undefined, { sections, boards: unplaced }).boards as PlacedBoard[]
    expect(place(built, sections).clusters).toEqual([])
    const { boards, sections: areas } = arranged()
    const manual = areas.map((section) => (section.id === 'Desk' ? { ...section, layout: { mode: 'free' as const } } : section))
    expect(new Set(place(boards, manual).clusters.map((cluster) => cluster.section))).toEqual(new Set(['Shop']))
  })

  it('drops the name when one of its boards moves away, or another one moves between them', () => {
    const { boards, sections } = arranged()
    const moved = (name: string, by: (board: PlacedBoard) => object) =>
      place(boards.map((board) => (board.name === name ? { ...board, ...by(board) } : board)), sections).clusters.map(({ section, name: title }) => `${section} ${title}`)
    expect(moved('DeskLoginDark', (board) => ({ y: board.y - 9000 }))).not.toContain('Desk Login')
    const login = boards.find((board) => board.name === 'DeskLogin')!
    const names = moved('DeskCart', () => ({ x: login.x, y: login.y }))
    expect(names).not.toContain('Desk Login')
    expect(names).toContain('Desk Order')
  })

  it('stops a name at the next board or name beside it', () => {
    const { boards, sections } = arranged()
    const { clusters } = place(boards, sections)
    for (const { bounds, reach, room } of clusters) {
      const beside = boards.filter((board) => board.x > bounds.x + bounds.width && board.y < bounds.y && board.y + board.height > bounds.y - room)
      for (const board of beside) expect(bounds.x + reach).toBeLessThanOrEqual(board.x)
    }
  })

  it('stops a name at the right edge of its section, and leaves it free outside a section', () => {
    const { boards, sections } = arranged()
    const placed = placedSections(sections, boards)
    const sectionBounds = new Map(placed.map((entry) => [entry.section.id, entry.bounds]))
    const { clusters } = place(boards, sections)
    for (const cluster of clusters) {
      const section = sectionBounds.get(cluster.section!)!
      expect(cluster.bounds.x + cluster.reach).toBeLessThanOrEqual(section.x + section.width)
    }
    const free = arrangeContent(screens('Desk'), [])!.boards
    const { clusters: freeClusters } = place(free, [])
    expect(freeClusters.some((cluster) => !Number.isFinite(cluster.reach))).toBe(true)
  })
})
