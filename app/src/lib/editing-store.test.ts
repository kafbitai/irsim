import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearAllEditingForTests,
  EDITING_TTL_MS,
  endEditing,
  listEditing,
  refreshEditing,
  startEditing,
} from './editing-store'

describe('editing-store', () => {
  beforeEach(() => {
    clearAllEditingForTests()
  })

  it('tracks startedAt from the first edit and refreshes expiry on subsequent edits', () => {
    const t0 = 1_000_000
    startEditing('s1', 'claude-code', ['Home'], t0)
    const first = listEditing(t0).Home ?? []
    expect(first).toHaveLength(1)
    expect(first[0]?.startedAt).toBe(new Date(t0).toISOString())
    expect(first[0]?.expiresAt).toBe(t0 + EDITING_TTL_MS)

    const t1 = t0 + 30_000
    startEditing('s1', 'claude-code', ['Home'], t1)
    const second = listEditing(t1).Home ?? []
    expect(second).toHaveLength(1)
    expect(second[0]?.startedAt).toBe(new Date(t0).toISOString())
    expect(second[0]?.expiresAt).toBe(t1 + EDITING_TTL_MS)
  })

  it('refreshes expiry on heartbeat without resetting startedAt', () => {
    const t0 = 2_000_000
    startEditing('s1', 'claude-code', ['Cart'], t0)
    const t1 = t0 + 90_000
    expect(refreshEditing('s1', t1)).toBe(true)
    const entries = listEditing(t1).Cart ?? []
    expect(entries).toHaveLength(1)
    expect(entries[0]?.startedAt).toBe(new Date(t0).toISOString())
    expect(entries[0]?.expiresAt).toBe(t1 + EDITING_TTL_MS)
  })

  it('expires entries after 2 minutes without activity', () => {
    const t0 = 3_000_000
    startEditing('s1', 'claude-code', ['Checkout'], t0)
    expect(listEditing(t0 + EDITING_TTL_MS - 1).Checkout).toHaveLength(1)
    expect(listEditing(t0 + EDITING_TTL_MS).Checkout).toBeUndefined()
  })

  it('tracks two agents editing the same board sorted by startedAt', () => {
    const t0 = 4_000_000
    startEditing('s2', 'codex', ['Home'], t0 + 10_000)
    startEditing('s1', 'claude-code', ['Home'], t0)
    const entries = listEditing(t0 + 15_000).Home ?? []
    expect(entries).toHaveLength(2)
    expect(entries[0]?.sessionId).toBe('s1')
    expect(entries[1]?.sessionId).toBe('s2')
  })

  it('clears specific boards or all boards for a session', () => {
    const t0 = Date.now()
    startEditing('s1', 'claude-code', ['Home', 'Cart'], t0)
    expect(endEditing('s1', ['Home'])).toBe(true)
    expect(listEditing(t0).Home).toBeUndefined()
    expect(listEditing(t0).Cart).toHaveLength(1)
    expect(endEditing('s1')).toBe(true)
    expect(listEditing(t0).Cart).toBeUndefined()
  })
})
