import { describe, expect, it } from 'vitest'
import { countLabel, emptyText, filterBoards, reviewStatus } from '../src/canvas/sidebar-filter'
import type { ApprovalState } from '../src/canvas/approvals/use-approvals'
import type { ManifestBoard } from '../src/canvas/types'

const board = (name: string, title = name): ManifestBoard => ({ name, title }) as ManifestBoard

const boards = [board('Button'), board('Table', 'Data table'), board('Card', 'Profile card')]

const states: Record<string, ApprovalState> = {
  Button: 'changed',
  Table: 'new',
  Card: 'approved',
}

const statusOf = (name: string) => states[name]

describe('reviewStatus', () => {
  it('names a board that needs a look and nothing else', () => {
    expect(reviewStatus('changed')).toBe('changed')
    expect(reviewStatus('new')).toBe('new')
    expect(reviewStatus('approved')).toBeUndefined()
    expect(reviewStatus(undefined)).toBeUndefined()
  })
})

describe('filterBoards', () => {
  it('keeps every board in All', () => {
    expect(filterBoards(boards, { filter: 'all', query: '', statusOf })).toHaveLength(3)
  })

  it('keeps only Changed and New boards in Changed', () => {
    expect(
      filterBoards(boards, { filter: 'changed', query: '', statusOf }).map((one) => one.name),
    ).toEqual(['Button', 'Table'])
  })

  it('applies the search and the filter together', () => {
    expect(
      filterBoards(boards, { filter: 'changed', query: 'data', statusOf }).map((one) => one.name),
    ).toEqual(['Table'])
    expect(filterBoards(boards, { filter: 'changed', query: 'profile', statusOf })).toEqual([])
  })

  it('matches the title and the name, ignoring case and surrounding spaces', () => {
    expect(
      filterBoards(boards, { filter: 'all', query: '  BUTTON ', statusOf }).map((one) => one.name),
    ).toEqual(['Button'])
  })

  it('keeps nothing when every board is approved and the filter is Changed', () => {
    expect(
      filterBoards(boards, { filter: 'changed', query: '', statusOf: () => 'approved' }),
    ).toEqual([])
  })
})

describe('countLabel', () => {
  it('names the page total in Changed', () => {
    expect(countLabel(2, 3, 'changed')).toBe('2 of 3 boards')
    expect(countLabel(0, 3, 'changed')).toBe('0 of 3 boards')
  })

  it('counts the boards the list shows in All, with a singular for one', () => {
    expect(countLabel(1, 3, 'all')).toBe('1 board')
    expect(countLabel(3, 3, 'all')).toBe('3 boards')
  })
})

describe('emptyText', () => {
  it('says there is nothing to review without a search', () => {
    expect(emptyText('changed', '', 4)).toBe('No boards to review.')
    expect(emptyText('changed', '  ', 4)).toBe('No boards to review.')
  })

  it('says nothing matched when a search or the All filter is on', () => {
    expect(emptyText('changed', 'cart', 4)).toBe('No boards match')
    expect(emptyText('all', 'cart', 0)).toBe('No boards match')
  })

  it('says that the page has no boards', () => {
    expect(emptyText('all', '', 0)).toBe('No boards yet')
    expect(emptyText('changed', '', 0)).toBe('No boards yet')
  })
})
