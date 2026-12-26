import { describe, expect, it } from 'vitest'
import { heatMap, type Pixels } from '../src/lib/heat-map'
import { heatSideOf } from '../src/lib/heat-render'

const picture = (width: number, height: number, ...boxes: [x: number, y: number, w: number, h: number, value: number][]): Pixels => {
  const data = new Uint8Array(width * height * 3).fill(200)
  for (const [x, y, w, h, value] of boxes) {
    for (let row = y; row < y + h; row += 1) data.fill(value, (row * width + x) * 3, (row * width + x + w) * 3)
  }
  return { data, width, height }
}

describe('heatMap', () => {
  it('marks the squares that changed and how much of each', () => {
    const heat = heatMap(picture(96, 64), picture(96, 64, [16, 16, 16, 16, 0], [32, 16, 4, 16, 0]))
    expect(heat.cells).toEqual([1, 1, 4, 2, 1, 1])
    expect(heat.share).toBeCloseTo((256 + 64) / (96 * 64))
  })

  it('finds nothing in equal pictures or in differences too small to see', () => {
    expect(heatMap(picture(64, 64), picture(64, 64, [0, 0, 64, 64, 205]))).toMatchObject({ cells: [], areas: [], share: 0 })
  })

  it('joins squares that are close and keeps far ones apart', () => {
    const heat = heatMap(picture(320, 64), picture(320, 64, [0, 0, 16, 16, 0], [32, 0, 16, 16, 0], [240, 20, 10, 10, 0]))
    expect(heat.areas).toEqual([
      { x: 0, y: 0, width: 52, height: 20 },
      { x: 236, y: 16, width: 18, height: 18 },
    ])
  })

  it('does not join the end of a row with the start of the next one', () => {
    expect(heatMap(picture(160, 48), picture(160, 48, [144, 0, 16, 16, 0], [0, 16, 16, 16, 0])).areas).toHaveLength(2)
  })

  it('counts what only one version has as changed, without scaling', () => {
    const heat = heatMap(picture(64, 32), picture(64, 40))
    expect(heat).toMatchObject({ width: 64, height: 40, share: 0.2 })
    expect(heat.cells.filter((_, index) => index % 3 === 1)).toEqual([2, 2, 2, 2])
    expect(heat.cells.filter((_, index) => index % 3 === 2)).toEqual([4, 4, 4, 4])
  })
})

describe('heatSideOf', () => {
  it('accepts only the frames of this server', () => {
    const commit = 'a'.repeat(40)
    expect(heatSideOf(`/b/at/${commit}/Home`, 10, 10)).toEqual({ board: 'Home', at: commit, width: 10, height: 10 })
    expect(heatSideOf('/b/Home?h=1', 10, 10)).toMatchObject({ board: 'Home', at: null })
    for (const src of ['http://example.com/b/Home', '//example.com/b/Home', '/b/../api/health', '/b/at/main/Home', '/b/shared/a.css', null]) {
      expect(heatSideOf(src, 10, 10)).toBeNull()
    }
    expect(heatSideOf('/b/Home', 100_000, 100_000)).toBeNull()
  })
})
