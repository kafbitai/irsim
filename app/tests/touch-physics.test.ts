import { describe, expect, it } from 'vitest'
import {
  accumulateScroll,
  allowsScroll,
  computeVelocity,
  DECAY_TIME_CONSTANT_MS,
  DOUBLE_TAP_MS,
  edgeFor,
  findScroller,
  hasSnap,
  isDoubleTap,
  lockAxis,
  MIN_VELOCITY,
  MOVE_THRESHOLD,
  pastThreshold,
  pruneSamples,
  stepMomentum,
  tapActions,
} from '../public/runtime/touch-physics.js'

type Box = {
  scrollTop: number
  scrollLeft: number
  scrollHeight: number
  scrollWidth: number
  clientHeight: number
  clientWidth: number
  parentElement: Box | null
  style: { overflowX: string; overflowY: string; direction: string }
}

const box = (over: Partial<Box> = {}, style: Partial<Box['style']> = {}): Box => ({
  scrollTop: 0,
  scrollLeft: 0,
  scrollHeight: 100,
  scrollWidth: 100,
  clientHeight: 100,
  clientWidth: 100,
  parentElement: null,
  ...over,
  style: { overflowX: 'visible', overflowY: 'visible', direction: 'ltr', ...style },
})

const styleOf = (node: Box) => node.style

describe('touch-physics', () => {
  it('checks the 10 px drag threshold', () => {
    expect(MOVE_THRESHOLD).toBe(10)
    expect(pastThreshold(0, 0)).toBe(false)
    expect(pastThreshold(6, 7)).toBe(false)
    expect(pastThreshold(6, 8)).toBe(true)
    expect(pastThreshold(0, 10)).toBe(true)
    expect(pastThreshold(-11, 0)).toBe(true)
  })

  it('locks to the dominant axis', () => {
    expect(lockAxis(15, 5)).toBe('x')
    expect(lockAxis(5, 15)).toBe('y')
    expect(lockAxis(10, 10)).toBe('x')
    expect(lockAxis(-20, 3)).toBe('x')
    expect(lockAxis(3, -20)).toBe('y')
  })

  it('prunes samples outside the 100 ms window and computes velocity', () => {
    const samples = [
      { t: 0, pos: 0 },
      { t: 50, pos: 10 },
      { t: 120, pos: 60 },
      { t: 170, pos: 110 },
    ]
    expect(pruneSamples(samples, 170, 100)).toEqual([
      { t: 120, pos: 60 },
      { t: 170, pos: 110 },
    ])
    expect(computeVelocity(samples, 170, 100)).toBeCloseTo(1.0)
    expect(computeVelocity([{ t: 100, pos: 10 }], 110)).toBe(0)
    expect(computeVelocity([{ t: 100, pos: 10 }, { t: 100, pos: 20 }], 110)).toBe(0)
  })

  it('decays velocity exponentially and stops below 0.02 px/ms', () => {
    const first = stepMomentum(1.0, 16)
    expect(first.done).toBe(false)
    expect(first.velocity).toBeCloseTo(Math.exp(-16 / DECAY_TIME_CONSTANT_MS))
    expect(first.step).toBeCloseTo(DECAY_TIME_CONSTANT_MS * (1 - Math.exp(-16 / DECAY_TIME_CONSTANT_MS)))

    const slow = stepMomentum(MIN_VELOCITY * 0.5, 16)
    expect(slow.done).toBe(true)
    expect(slow.step).toBe(0)
    expect(slow.velocity).toBe(0)

    const long = stepMomentum(0.5, 2000)
    expect(long.done).toBe(true)
    expect(long.velocity).toBe(0)
  })

  it('evaluates CSS touch-action along the ancestor chain', () => {
    expect(allowsScroll(['auto'], 'y', 10)).toBe(true)
    expect(allowsScroll(['manipulation'], 'x', -10)).toBe(true)
    expect(allowsScroll(['none'], 'y', 10)).toBe(false)
    expect(allowsScroll(['pan-y'], 'y', 10)).toBe(true)
    expect(allowsScroll(['pan-y'], 'x', 10)).toBe(false)
    expect(allowsScroll(['pan-x'], 'x', -10)).toBe(true)
    expect(allowsScroll(['pan-x'], 'y', 10)).toBe(false)
    expect(allowsScroll(['pan-x', 'pan-y'], 'y', 10)).toBe(false)
    expect(allowsScroll(['pan-up'], 'y', -10)).toBe(true)
    expect(allowsScroll(['pan-up'], 'y', 10)).toBe(false)
    expect(allowsScroll(['pan-right'], 'x', 10)).toBe(true)
    expect(allowsScroll(['pan-right'], 'x', -10)).toBe(false)
  })

  it('picks the innermost container with room in the gesture direction', () => {
    const root = box({ scrollHeight: 2000, clientHeight: 800 })
    const inner = box({ parentElement: root, scrollHeight: 500, clientHeight: 200 }, { overflowY: 'auto' })
    const item = box({ parentElement: inner })

    expect(findScroller(item, root, 'y', 20, styleOf)).toBe(inner)
    expect(findScroller(item, root, 'y', -20, styleOf)).toBeNull()

    inner.scrollTop = 300
    expect(findScroller(item, root, 'y', 20, styleOf)).toBe(root)
    expect(findScroller(item, root, 'y', -20, styleOf)).toBe(inner)

    root.scrollTop = 1200
    expect(findScroller(item, root, 'y', 20, styleOf)).toBeNull()
  })

  it('respects RTL horizontal scroll containers', () => {
    const root = box()
    const row = box(
      { parentElement: root, scrollWidth: 600, clientWidth: 200, scrollLeft: 0 },
      { overflowX: 'auto', direction: 'rtl' },
    )
    expect(findScroller(row, root, 'x', -10, styleOf)).toBe(row)
    expect(findScroller(row, root, 'x', 10, styleOf)).toBeNull()
    row.scrollLeft = -400
    expect(findScroller(row, root, 'x', -10, styleOf)).toBeNull()
    expect(findScroller(row, root, 'x', 10, styleOf)).toBe(row)
  })

  it('detects scroll-snap on the active axis', () => {
    expect(hasSnap('none', 'x')).toBe(false)
    expect(hasSnap(undefined, 'y')).toBe(false)
    expect(hasSnap('x mandatory', 'x')).toBe(true)
    expect(hasSnap('x mandatory', 'y')).toBe(false)
    expect(hasSnap('y proximity', 'y')).toBe(true)
    expect(hasSnap('y proximity', 'x')).toBe(false)
    expect(hasSnap('both mandatory', 'x')).toBe(true)
    expect(hasSnap('both mandatory', 'y')).toBe(true)
  })

  it('maps axis and delta to the edge glow', () => {
    expect(edgeFor('y', -5)).toBe('top')
    expect(edgeFor('y', 5)).toBe('bottom')
    expect(edgeFor('x', -5)).toBe('left')
    expect(edgeFor('x', 5)).toBe('right')
  })

  it('detects double taps within 300 ms and slop radius', () => {
    const first = { t: 1000, x: 50, y: 50 }
    expect(isDoubleTap(null, first)).toBe(false)
    expect(isDoubleTap(first, { t: 1000 + DOUBLE_TAP_MS, x: 55, y: 55 })).toBe(true)
    expect(isDoubleTap(first, { t: 1000 + DOUBLE_TAP_MS + 1, x: 55, y: 55 })).toBe(false)
    expect(isDoubleTap(first, { t: 1100, x: 200, y: 200 })).toBe(false)
  })

  it('decides tap mouse and click events from pointer vs touch preventDefault', () => {
    expect(tapActions({ pointerPrevented: false, touchPrevented: false })).toEqual({ mouse: true, click: true })
    expect(tapActions({ pointerPrevented: true, touchPrevented: false })).toEqual({ mouse: false, click: true })
    expect(tapActions({ pointerPrevented: false, touchPrevented: true })).toEqual({ mouse: false, click: false })
    expect(tapActions({ pointerPrevented: true, touchPrevented: true })).toEqual({ mouse: false, click: false })
  })

  it('accumulates fractional momentum steps across frames', () => {
    const a = accumulateScroll(0, 0.4)
    expect(a.whole).toBe(0)
    expect(a.remainder).toBeCloseTo(0.4)
    const b = accumulateScroll(a.remainder, 0.7)
    expect(b.whole).toBe(1)
    expect(b.remainder).toBeCloseTo(0.1)
    const c = accumulateScroll(-0.3, -0.8)
    expect(c.whole).toBe(-1)
    expect(c.remainder).toBeCloseTo(-0.1)
  })
})
