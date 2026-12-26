import { describe, expect, it } from 'vitest'
import { approvalHref, pairChanges, pairHref, type PairBoard, roundHref, sourceIn } from '../src/canvas/changes/pairs'

const board = (name: string, extra: Partial<PairBoard> = {}): PairBoard => ({
  name,
  title: name,
  hash: `h${name}`,
  width: 720,
  height: 520,
  ...extra,
})
const home = board('Home')
const compact = board('HomeCompact', { variantOf: 'Home', variantLabel: 'Compact' })
const cards = board('HomeCards', { variantOf: 'Home', variantLabel: 'Cards' })
const plans = board('Plans')
const boards = [home, compact, cards, plans]
const labels = (before: string, after: string) =>
  pairChanges(boards, before, after)?.boards.map((entry) => [entry.labels?.before, entry.labels?.after])

describe('two chosen boards', () => {
  it('puts the original on the old side, whichever board came first', () => {
    const address = '/p/app/changes/HomeCompact?with=board%3AHome'
    expect(pairHref('app', home, compact)).toBe(address)
    expect(pairHref('app', compact, home)).toBe(address)
    expect(pairHref('app', plans, home)).toBe('/p/app/changes/Home?with=board%3APlans')
  })

  it('reads the address it writes', () => {
    const { searchParams } = new URL(pairHref('app', home, compact), 'http://localhost')
    expect(sourceIn(searchParams)).toEqual({ kind: 'board', board: 'Home' })
    expect(sourceIn(new URL(approvalHref('app', 'Home'), 'http://localhost').searchParams)).toEqual({ kind: 'approval' })
    expect(sourceIn(new URLSearchParams())).toEqual({ kind: 'branch' })
  })

  it('lists every variant against the original', () => {
    expect(labels('Home', 'HomeCompact')).toEqual([['Original', 'Compact'], ['Original', 'Cards']])
  })

  it('compares two variants, and two boards that are not related', () => {
    expect(labels('HomeCompact', 'HomeCards')).toEqual([['Compact', 'Cards']])
    expect(labels('Plans', 'HomeCards')).toEqual([['Plans', 'HomeCards']])
  })

  it('has nothing to show for a board that is gone or compared with itself', () => {
    expect(pairChanges(boards, 'Gone', 'Home')).toBeNull()
    expect(pairChanges(boards, 'Home', 'Home')).toBeNull()
  })
})

describe('a round of a climb', () => {
  it('reads the round from its own address', () => {
    const read = (href: string) => sourceIn(new URL(href, 'http://x').searchParams)
    expect(read(roundHref('app', 'Team', 'k_ab1', 2))).toEqual({ kind: 'round', council: 'k_ab1', round: 2 })
    expect(read('/p/app/changes/Team?with=council:../x:2')).toEqual({ kind: 'branch' })
  })
})
