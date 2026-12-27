import { describe, expect, it } from 'vitest'
import { fitChipCount } from '../src/canvas/page-index'

describe('fitChipCount', () => {
  it('fits as many chips as possible in two lines and leaves room for +N more on the same line', () => {
    const widths = [80, 80, 80, 80, 80, 80]
    // Container width 220: row 1 holds 2 chips (166), row 2 holds 2 chips (166).
    // +2 more needs ~68px so it won't fit beside the 2nd chip on row 2 -> drops to 3 chips + "+3 more".
    const count = fitChipCount(widths, 6, 220, 6)
    expect(count).toBe(3)
  })

  it('shows all chips when they fit within two lines without a remainder', () => {
    expect(fitChipCount([60, 60, 60], 3, 220, 6)).toBe(3)
  })

  it('handles 300 total boards with a capped chip list', () => {
    const widths = Array.from({ length: 10 }, () => 70)
    const count = fitChipCount(widths, 300, 240, 6)
    expect(count).toBeGreaterThanOrEqual(1)
    expect(count).toBeLessThan(300)
  })
})
