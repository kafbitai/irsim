import { describe, expect, it } from 'vitest'
import { FIELD_STEP, heatField, LEVELS } from '../src/lib/heat-field'
import type { HeatMap } from '../src/lib/heat-map'

const makeHeat = (width: number, height: number, cells: number[]): HeatMap => ({
  width,
  height,
  cells,
  areas: [],
  more: 0,
  share: 0,
})

const at = (field: ReturnType<typeof heatField>, xPx: number, yPx: number) => {
  const x = Math.floor(xPx / FIELD_STEP)
  const y = Math.floor(yPx / FIELD_STEP)
  return field.data[y * field.width + x]!
}

describe('heatField', () => {
  it('returns an empty field for an empty cell list', () => {
    const field = heatField(makeHeat(160, 120, []))
    expect(field.width).toBe(0)
    expect(field.height).toBe(0)
    expect(field.data.length).toBe(0)
  })

  it('keeps a single level-4 square strong in the middle and fades below 0.02 at 44 px', () => {
    const field = heatField(makeHeat(200, 200, [6, 6, 4]))
    const center = at(field, 6 * 16 + 8, 6 * 16 + 8)
    expect(center).toBeGreaterThanOrEqual(0.63)
    expect(center).toBeLessThanOrEqual(LEVELS[3])
    // 44 px outside the right edge (96 + 16 = 112 -> 156 px)
    expect(at(field, 156, 6 * 16 + 8)).toBeLessThan(0.02)
  })

  it('keeps a single level-1 square visible in the middle', () => {
    const field = heatField(makeHeat(200, 200, [5, 5, 1]))
    const center = at(field, 5 * 16 + 8, 5 * 16 + 8)
    expect(center).toBeGreaterThan(0.18)
    expect(center).toBeLessThanOrEqual(LEVELS[0])
  })

  it('joins two squares side by side without a dip over 5 percent', () => {
    const field = heatField(makeHeat(200, 200, [4, 5, 4, 5, 5, 4]))
    const peak = at(field, 4 * 16 + 8, 5 * 16 + 8)
    for (let x = 4 * 16 + 4; x < 6 * 16 - 4; x += FIELD_STEP) {
      expect(at(field, x, 5 * 16 + 8)).toBeGreaterThanOrEqual(peak * 0.95)
    }
  })

  it('does not make a large level-2 area stronger than 0.38', () => {
    const cells: number[] = []
    for (let r = 2; r < 10; r += 1) {
      for (let c = 2; c < 10; c += 1) cells.push(c, r, 2)
    }
    const field = heatField(makeHeat(240, 240, cells))
    let max = 0
    for (let i = 0; i < field.data.length; i += 1) {
      if (field.data[i]! > max) max = field.data[i]!
    }
    expect(max).toBeLessThanOrEqual(LEVELS[1] + 1e-6)
  })
})
