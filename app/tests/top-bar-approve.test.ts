import { describe, expect, it } from 'vitest'
import {
  approveLabel,
  pendingList,
  pendingNames,
  pendingOf,
  shortApproveLabel,
  wholePageApproveLabel,
} from '../src/canvas/approvals/pending'

describe('pending approvals', () => {
  it('collects only changed and new boards for approve button', () => {
    const states = new Map([
      ['Home', 'approved' as const],
      ['Billing', 'changed' as const],
      ['Team', 'new' as const],
      ['Settings', 'approved' as const],
    ])
    const pending = pendingOf(['Home', 'Billing', 'Team', 'Settings'], (name) => states.get(name))
    const sent = pendingNames(pending)

    expect(sent).toEqual(['Billing', 'Team'])
    expect(pendingList(pending)).toEqual([
      { name: 'Billing', state: 'changed' },
      { name: 'Team', state: 'new' },
    ])
    expect(approveLabel(sent.length)).toBe('Approve 2 boards and build')
    expect(approveLabel(sent.length, true)).toBe('Approve all (2)')
    expect(shortApproveLabel(sent.length)).toBe('Approve 2')
    expect(wholePageApproveLabel(4)).toBe('Approve the whole page (4)')
  })

  it('uses singular wording for one board', () => {
    expect(approveLabel(1)).toBe('Approve 1 board and build')
    expect(approveLabel(1, true)).toBe('Approve all (1)')
    expect(shortApproveLabel(1)).toBe('Approve 1')
  })

  it('keeps zero pending distinct from page total', () => {
    const pending = pendingOf(['Home', 'Settings'], () => 'approved')
    expect(pendingNames(pending)).toEqual([])
    expect(wholePageApproveLabel(2)).toBe('Approve the whole page (2)')
  })
})
