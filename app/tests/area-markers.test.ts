import { describe, expect, it } from 'vitest'
import { MARKER_SIZE, placeAreaMarker } from '../src/canvas/changes/heat-layer'
import type { HeatArea } from '../src/lib/heat-map'

const stage = { width: 400, height: 300 }

const overlaps = (spot: { left: number; top: number }, area: HeatArea) =>
  spot.left < area.x + area.width &&
  spot.left + MARKER_SIZE > area.x &&
  spot.top < area.y + area.height &&
  spot.top + MARKER_SIZE > area.y

const inside = (spot: { left: number; top: number }) =>
  spot.left >= 0 &&
  spot.top >= 0 &&
  spot.left + MARKER_SIZE <= stage.width &&
  spot.top + MARKER_SIZE <= stage.height

describe('placeAreaMarker', () => {
  it('places a marker clear of a small element at every edge of the board', () => {
    const edges: HeatArea[] = [
      { x: 0, y: 0, width: 12, height: 12 },
      { x: 388, y: 0, width: 12, height: 12 },
      { x: 0, y: 288, width: 12, height: 12 },
      { x: 388, y: 288, width: 12, height: 12 },
      { x: 0, y: 144, width: 12, height: 12 },
      { x: 388, y: 144, width: 12, height: 12 },
      { x: 194, y: 0, width: 12, height: 12 },
      { x: 194, y: 288, width: 12, height: 12 },
    ]
    for (const area of edges) {
      const spot = placeAreaMarker(area, stage)
      expect(inside(spot)).toBe(true)
      expect(overlaps(spot, area)).toBe(false)
    }
  })
})
