import { describe, expect, it } from 'vitest'
import { MARKER_SIZE, placeAreaMarker, placeAreaMarkers } from '../src/canvas/changes/heat-layer'
import type { HeatArea } from '../src/lib/heat-map'

const stage = { width: 1440, height: 900 }

const overlaps = (
  a: { left: number; top: number },
  b: { x: number; y: number; width: number; height: number },
  size: number,
) =>
  a.left < b.x + b.width &&
  a.left + size > b.x &&
  a.top < b.y + b.height &&
  a.top + size > b.y

const inside = (spot: { left: number; top: number }, size: number) =>
  spot.left >= 0 &&
  spot.top >= 0 &&
  spot.left + size <= stage.width &&
  spot.top + size <= stage.height

describe('placeAreaMarkers', () => {
  it('places a 22 px screen marker clear of a small element at every edge at scale 0.3', () => {
    const scale = 0.3
    const size = MARKER_SIZE / scale
    const edges: HeatArea[] = [
      { x: 0, y: 0, width: 16, height: 16 },
      { x: 1424, y: 0, width: 16, height: 16 },
      { x: 0, y: 884, width: 16, height: 16 },
      { x: 1424, y: 884, width: 16, height: 16 },
      { x: 0, y: 440, width: 16, height: 16 },
      { x: 1424, y: 440, width: 16, height: 16 },
      { x: 712, y: 0, width: 16, height: 16 },
      { x: 712, y: 884, width: 16, height: 16 },
    ]
    for (const area of edges) {
      const spot = placeAreaMarker(area, stage, scale)
      expect(inside(spot, size)).toBe(true)
      expect(overlaps(spot, area, size)).toBe(false)
    }
  })

  it('keeps markers from overlapping each other when two areas are 4 px apart', () => {
    const scale = 0.3
    const size = MARKER_SIZE / scale
    const pair: HeatArea[] = [
      { x: 400, y: 300, width: 40, height: 24 },
      { x: 444, y: 300, width: 40, height: 24 },
    ]
    const [first, second] = placeAreaMarkers(pair, stage, scale)
    expect(first).toBeDefined()
    expect(second).toBeDefined()
    expect(overlaps(first!, { x: second!.left, y: second!.top, width: size, height: size }, size)).toBe(false)
  })
})
