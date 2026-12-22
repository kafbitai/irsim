import { describe, expect, it } from 'vitest'
import {
  clearStaleBoardParam,
  initialBoardSelection,
  missingBoardNotice,
  revealSelectedSections,
} from '../src/canvas/board-focus'
import { NO_SELECTION } from '../src/canvas/selection'

describe('initialBoardSelection', () => {
  const onPage = new Set(['BoardA', 'BoardB'])

  it('selects the focused board on initial load when it exists on the page', () => {
    expect(initialBoardSelection('BoardA', null, onPage)).toEqual({
      names: ['BoardA'],
      interacting: false,
    })
  })

  it('starts interacting when play is canvas and the board exists', () => {
    expect(initialBoardSelection('BoardA', 'canvas', onPage)).toEqual({
      names: ['BoardA'],
      interacting: true,
    })
  })

  it('selects without interacting when play is full and the board exists', () => {
    expect(initialBoardSelection('BoardA', 'full', onPage)).toEqual({
      names: ['BoardA'],
      interacting: false,
    })
  })

  it('returns NO_SELECTION when focus is null or not on the page', () => {
    expect(initialBoardSelection(null, null, onPage)).toBe(NO_SELECTION)
    expect(initialBoardSelection('MissingBoard', null, onPage)).toBe(NO_SELECTION)
    expect(initialBoardSelection('MissingBoard', 'canvas', onPage)).toBe(NO_SELECTION)
  })
})

describe('revealSelectedSections', () => {
  const sections = [
    { id: 'root', parent: undefined },
    { id: 'child', parent: 'root' },
    { id: 'other', parent: undefined },
  ]
  const boards = [
    { name: 'NestedBoard', section: 'child' },
    { name: 'LooseBoard', section: undefined },
  ]

  it('expands collapsed ancestor sections of selected boards while preserving unrelated ones', () => {
    expect(
      revealSelectedSections(['root', 'child', 'other'], ['NestedBoard'], boards, sections),
    ).toEqual(['other'])
  })

  it('returns the same array reference when nothing needs expanding', () => {
    const collapsed = ['other']
    expect(revealSelectedSections(collapsed, ['NestedBoard'], boards, sections)).toBe(collapsed)
    expect(revealSelectedSections(collapsed, ['LooseBoard'], boards, sections)).toBe(collapsed)
    expect(revealSelectedSections(collapsed, [], boards, sections)).toBe(collapsed)
  })

  it('handles cyclic section parent references without looping', () => {
    const cyclic = [
      { id: 'a', parent: 'b' },
      { id: 'b', parent: 'a' },
      { id: 'other', parent: undefined },
    ]
    const cyclicBoards = [{ name: 'LoopBoard', section: 'a' }]
    expect(
      revealSelectedSections(['a', 'b', 'other'], ['LoopBoard'], cyclicBoards, cyclic),
    ).toEqual(['other'])
  })
})

describe('clearStaleBoardParam', () => {
  it('keeps ?board= when it matches the single selected board', () => {
    expect(
      clearStaleBoardParam('http://localhost:3000/p/canvas-app?board=BoardA', 'BoardA'),
    ).toBeNull()
  })

  it('clears ?board= when selection changes or clears while preserving other params', () => {
    expect(
      clearStaleBoardParam('http://localhost:3000/p/canvas-app?board=BoardA&foo=1', 'BoardB'),
    ).toBe('http://localhost:3000/p/canvas-app?foo=1')
    expect(
      clearStaleBoardParam('http://localhost:3000/p/canvas-app?board=BoardA', null),
    ).toBe('http://localhost:3000/p/canvas-app')
  })

  it('returns null when ?board= is not present', () => {
    expect(clearStaleBoardParam('http://localhost:3000/p/canvas-app', null)).toBeNull()
  })
})

describe('missingBoardNotice', () => {
  it('names the missing board', () => {
    expect(missingBoardNotice('GhostBoard')).toBe('No board named GhostBoard on this page.')
  })
})
