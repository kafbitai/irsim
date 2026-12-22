import { describe, expect, it } from 'vitest'
import { cullChanges } from '../src/canvas/use-culling'

const size = { width: 1000, height: 800 }
const view = { x: 0, y: 0, k: 1 }
const near = { name: 'Near', x: 100, y: 100, width: 400, height: 300 }
const far = { name: 'Far', x: 5000, y: 100, width: 400, height: 300 }

describe('cullChanges', () => {
  it('reports a board once, and nothing while a drag gives new lists with the same outcome', () => {
    const culled = new Set<string>()
    expect(cullChanges(culled, [near, far], view, size)).toEqual([{ name: 'Far', away: true }])
    expect(cullChanges(culled, [{ ...near, x: 140 }, { ...far }], view, size)).toEqual([])
    expect([...culled]).toEqual(['Far'])
  })

  it('shows a board again when it or the camera comes back', () => {
    const culled = new Set(['Far'])
    expect(cullChanges(culled, [near, { ...far, x: 1500 }], view, size)).toEqual([
      { name: 'Far', away: false },
    ])
    expect(cullChanges(culled, [near, far], { x: -4800, y: 0, k: 1 }, size)).toEqual([
      { name: 'Near', away: true },
    ])
  })

  it('forgets a removed board, so the same name is culled again when it returns', () => {
    const culled = new Set<string>()
    cullChanges(culled, [near, far], view, size)
    expect(cullChanges(culled, [near], view, size)).toEqual([])
    expect(culled.size).toBe(0)
    expect(cullChanges(culled, [near, far], view, size)).toEqual([{ name: 'Far', away: true }])
  })
})
