import { describe, expect, it } from 'vitest'
import { createKnownSearch } from '../src/canvas/known-search'
import { rowKey, searchGroups, worksOffline } from '../src/canvas/search-dialog'
import type { ManifestBoard, PageManifest, PageSummary } from '../src/canvas/types'

const board = (name: string, extra: Partial<ManifestBoard> = {}): ManifestBoard => ({
  name, title: name, x: 0, y: 0, width: 10, height: 10, hash: '', closure: [], interactive: false, fill: false, ...extra,
})
const shop: PageManifest = {
  id: 'shop',
  title: 'Shop',
  sections: [{ id: 'flow', title: 'Order flow' }],
  boards: [board('Orders', { section: 'flow' }), board('OrderRow', { usedBy: ['Orders'] })],
}
const list: PageSummary[] = [
  { id: 'mail', title: 'Emails', boardCount: 9, boards: Array.from({ length: 6 }, (_, i) => `OrderMail${i}`), boardTitles: ['Order sent'] },
  { id: 'shop', title: 'Shop', boardCount: 2, boards: ['Orders', 'OrderRow'] },
]
const handlers = { actions: [], onOpenBoard: () => {}, onOpenSection: () => {}, onOpenPage: () => {} }

describe('known search', () => {
  it('finds boards, components, sections and pages without an answer of the server', () => {
    const known = createKnownSearch()
    known.page(shop)
    known.pages(list)
    const found = Object.fromEntries(
      searchGroups('order', known.data(), handlers).map((group) => [group.label, group.rows.map((row) => row.key)]),
    )
    expect(found.Components).toEqual(['OrderRow'])
    expect(found.Sections).toEqual(['shop:flow'])
    expect(searchGroups('order sent', known.data(), handlers)[0]?.rows[0]?.key).toBe('OrderMail0')
    expect(searchGroups('emails', known.data(), handlers).at(-1)?.rows[0]?.key).toBe('mail')
  })

  it('keeps the boards of this page when a group is cut and the server does not answer', () => {
    const known = createKnownSearch()
    known.pages(list)
    known.page(shop)
    const canOpen = (row: Parameters<typeof worksOffline>[0]) => worksOffline(row, 'shop')
    const boards = searchGroups('order', known.data(), { ...handlers, canOpen })[0]?.rows ?? []
    expect(boards).toHaveLength(6)
    expect(boards.slice(0, 2).map((row) => row.key).sort()).toEqual(['OrderRow', 'Orders'])
  })

  it('shows a page loaded after the search answer, and forgets a deleted one', () => {
    const known = createKnownSearch()
    known.answer({
      boards: [{ name: 'Old', title: 'Old', page: 'shop', pageTitle: 'Shop', width: 1, height: 1, usedBy: 0, interactive: false }],
      sections: [{ id: 'gone', title: 'Gone', page: 'mail', pageTitle: 'Emails', boards: 0 }],
      pages: [{ id: 'shop', title: 'Shop', boardCount: 1 }, { id: 'mail', title: 'Emails', boardCount: 0 }],
    })
    known.page(shop)
    known.pages(list.slice(1))
    expect(known.data().boards.map((one) => one.name)).toEqual(['Orders', 'OrderRow'])
    expect(known.data().sections.map((one) => one.id)).toEqual(['flow'])
    expect(known.data().pages.map((one) => one.id)).toEqual(['shop'])
  })
  it('gives a board that stands on two pages two rows the arrow keys can tell apart', () => {
    const known = createKnownSearch()
    known.page(shop)
    known.page({ ...shop, id: 'copy', title: 'Copy', sections: [] })
    const rows = searchGroups('orders', known.data(), handlers).flatMap((group) => group.rows)
    expect(rows.filter((row) => row.kind === 'board' && row.key === 'Orders')).toHaveLength(2)
    expect(new Set(rows.map(rowKey)).size).toBe(rows.length)
  })
})
