import { afterEach, describe, expect, it } from 'vitest'
import { type SearchData, searchGroups } from '../src/canvas/search-dialog'

const data: SearchData = {
  boards: [
    { name: 'Orders', title: 'Orders', page: 'shop', pageTitle: 'Shop', width: 10, height: 10, usedBy: 0, interactive: true },
  ],
  sections: [],
  pages: [{ id: 'shop', title: 'Shop', boardCount: 1 }],
}
const handlers = {
  actions: [{ id: 'arrange-page', label: 'Arrange page', run: () => {} }],
  onOpenBoard: () => {},
  onOpenSection: () => {},
  onOpenPage: () => {},
}
const keys = (query: string, from: SearchData | null) =>
  searchGroups(query, from, handlers).flatMap((group) => group.rows.map((row) => row.key))

describe('searchGroups', () => {
  const saved = globalThis.window
  afterEach(() => {
    globalThis.window = saved
  })

  it('has no row for Enter to run while the boards are not loaded', () => {
    expect(keys('', null)).toEqual([])
    expect(keys('ar', null)).toEqual([])
  })

  it('lists pages before actions when nothing is recent', () => {
    globalThis.window = { localStorage: { getItem: () => null } } as unknown as typeof window
    expect(keys('', data)).toEqual(['shop', 'arrange-page'])
  })
})
