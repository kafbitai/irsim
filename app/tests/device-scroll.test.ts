import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickScroller, scrollStateOf } from '../public/runtime/scroll.js'
import { compareDesigns } from '../../bin/lib/compare-designs.mjs'
import {
  clampScrollTop,
  fullPageStep,
  furtherDownCount,
  hasDeviceScroll,
  isPinVisible,
  MAX_FULL_SCREENS,
  thumbMetrics,
  wheelRoute,
} from '../src/canvas/device-scroll'

const makeBox = (
  scrollHeight: number,
  clientHeight: number,
  rect = { left: 0, top: 0, right: 390, bottom: 844 },
  overflowY = 'auto',
  scrollTop = 0,
) => ({
  scrollTop,
  scrollLeft: 0,
  scrollHeight,
  scrollWidth: rect.right - rect.left,
  clientHeight,
  clientWidth: rect.right - rect.left,
  parentElement: null,
  getBoundingClientRect: () => rect,
  overflowY,
})

test('pickScroller prefers document scrollingElement when it has room', () => {
  const root = makeBox(2400, 844)
  const inner = makeBox(3000, 700, { left: 0, top: 60, right: 390, bottom: 760 }, 'auto')
  const picked = pickScroller(root, [inner], 390, 844, (n: any) => ({ overflowY: n.overflowY }))
  assert.equal(picked, root)
})

test('pickScroller picks largest vertical scroller covering >= 60% of the screen', () => {
  const root = makeBox(844, 844)
  const small = makeBox(1500, 300, { left: 0, top: 0, right: 390, bottom: 300 }, 'auto')
  const main = makeBox(2200, 620, { left: 0, top: 60, right: 390, bottom: 680 }, 'scroll')
  const nonScroll = makeBox(2200, 700, { left: 0, top: 0, right: 390, bottom: 700 }, 'hidden')
  const picked = pickScroller(
    root,
    [small, nonScroll, main],
    390,
    844,
    (n: any) => ({ overflowY: n.overflowY }),
  )
  assert.equal(picked, main)
})

test('pickScroller ignores vertical scrollers covering less than 60% of the screen', () => {
  const root = makeBox(844, 844)
  const half = makeBox(2000, 400, { left: 0, top: 0, right: 390, bottom: 400 }, 'auto')
  const picked = pickScroller(root, [half], 390, 844, (n: any) => ({ overflowY: n.overflowY }))
  assert.equal(picked, root)
})

test('scrollStateOf clamps and rounds values', () => {
  const node = makeBox(2000.6, 844.2, undefined, 'auto', 123.7)
  assert.deepEqual(scrollStateOf(node, 844), { top: 124, length: 2001, screen: 844 })
  assert.deepEqual(scrollStateOf(null, 844), { top: 0, length: 844, screen: 844 })
})

test('wheelRoute routes zoom, scroll and pan correctly', () => {
  const base = {
    ctrlKey: false,
    metaKey: false,
    space: false,
    hand: false,
    commenting: false,
    fullPage: false,
    selectedCount: 1,
    hasDevice: true,
    isLong: true,
    insideDevice: true,
  }
  assert.equal(wheelRoute(base), 'scroll')
  assert.equal(wheelRoute({ ...base, ctrlKey: true }), 'zoom')
  assert.equal(wheelRoute({ ...base, metaKey: true }), 'zoom')
  assert.equal(wheelRoute({ ...base, space: true }), 'pan')
  assert.equal(wheelRoute({ ...base, hand: true }), 'pan')
  assert.equal(wheelRoute({ ...base, commenting: true }), 'pan')
  assert.equal(wheelRoute({ ...base, fullPage: true }), 'pan')
  assert.equal(wheelRoute({ ...base, selectedCount: 0 }), 'pan')
  assert.equal(wheelRoute({ ...base, selectedCount: 2 }), 'pan')
  assert.equal(wheelRoute({ ...base, hasDevice: false }), 'pan')
  assert.equal(wheelRoute({ ...base, isLong: false }), 'pan')
  assert.equal(wheelRoute({ ...base, insideDevice: false }), 'pan')
})

test('thumbMetrics computes thumb height, position and screen labels', () => {
  const start = thumbMetrics(0, 3194, 844, 633)
  assert.equal(start.totalScreens, 4)
  assert.equal(start.currentScreen, 1)
  assert.equal(start.percent, 0)
  assert.equal(start.restLabel, '4 screens')
  assert.equal(start.activeLabel, 'Screen 1 of 4')
  assert.equal(start.thumbY, 0)

  const mid = thumbMetrics(900, 3194, 844, 633)
  assert.equal(mid.currentScreen, 2)
  assert.equal(mid.activeLabel, 'Screen 2 of 4')
  assert.ok(mid.thumbY > 0 && mid.thumbY < 633 - mid.thumbHeight)

  const end = thumbMetrics(2350, 3194, 844, 633)
  assert.equal(end.currentScreen, 4)
  assert.equal(end.percent, 100)
  assert.equal(end.activeLabel, 'Screen 4 of 4')
})

test('thumbMetrics percentages stay contained within 0..100% of board height', () => {
  const boardHeight = 844
  for (const [top, length] of [
    [0, 1688],
    [422, 1688],
    [844, 1688],
    [0, 16880],
    [16036, 16880],
    [99999, 1688],
  ] as const) {
    const m = thumbMetrics(top, length, boardHeight, boardHeight)
    const topPct = (m.thumbY / boardHeight) * 100
    const heightPct = (m.thumbHeight / boardHeight) * 100
    assert.ok(topPct >= 0, `expected topPct >= 0, got ${topPct}`)
    assert.ok(heightPct > 0 && heightPct <= 100, `expected 0 < heightPct <= 100, got ${heightPct}`)
    assert.ok(
      topPct + heightPct <= 100.001,
      `expected topPct + heightPct <= 100, got ${topPct + heightPct}`,
    )
  }
})

test('fullPageStep stops for 100vh growth and caps at 20 screens', () => {
  const step0 = fullPageStep(844, 3000, 844, 0)
  assert.deepEqual(step0, { height: 3000, done: false, capped: false })

  const step1 = fullPageStep(3000, 3000, 844, 1)
  assert.deepEqual(step1, { height: 3000, done: true, capped: false })

  const runaway1 = fullPageStep(844, 1800, 844, 0)
  assert.deepEqual(runaway1, { height: 1800, done: false, capped: false })
  const runaway2 = fullPageStep(1800, 2600, 844, 1)
  assert.deepEqual(runaway2, { height: 2600, done: false, capped: false })
  const runawayStop = fullPageStep(2600, 3400, 844, 2)
  assert.deepEqual(runawayStop, { height: 2600, done: true, capped: false })

  const huge = fullPageStep(844, 844 * 30, 844, 0)
  assert.deepEqual(huge, { height: 844 * MAX_FULL_SCREENS, done: false, capped: true })
})

test('pickScroller ignores root when overflowY is hidden or clip', () => {
  const root = makeBox(1200, 844, { left: 0, top: 0, right: 390, bottom: 844 }, 'hidden')
  const inner = makeBox(2400, 700, { left: 0, top: 56, right: 390, bottom: 756 }, 'auto')
  const picked = pickScroller(root, [inner], 390, 844, (n: any) => ({ overflowY: n.overflowY }))
  assert.equal(picked, inner)
})

test('compareDesigns carries scroll into changed board info', () => {
  const html = Buffer.from(
    '<!doctype html><html lang="en" dir="ltr"><head><title>Long</title></head><body><board></board></body></html>',
  )
  const canvas = (scroll?: number) =>
    Buffer.from(
      JSON.stringify({
        pages: [{ id: 'p', title: 'P', boards: [{ name: 'Long', width: 390, height: 844, ...(scroll ? { scroll } : {}) }] }],
      }),
    )
  const result = compareDesigns(
    new Map([
      ['Long.html', html],
      ['canvas.json', canvas(400)],
    ]),
    new Map([
      ['Long.html', html],
      ['canvas.json', canvas(900)],
    ]),
  )
  assert.equal(result.status, 'compared')
  assert.equal(result.changed.length, 1)
  assert.equal(result.changed[0]?.before.scroll, 400)
  assert.equal(result.changed[0]?.after.scroll, 900)
})

test('furtherDownCount, isPinVisible, clampScrollTop and hasDeviceScroll', () => {
  assert.equal(furtherDownCount([100, 840, 1200, 2400], 0, 844), 2)
  assert.equal(furtherDownCount([100, 840, 1200, 2400], 500, 844), 1)
  assert.equal(isPinVisible(100, 0, 844, false), true)
  assert.equal(isPinVisible(1200, 0, 844, false), false)
  assert.equal(isPinVisible(1200, 0, 844, true), true)
  assert.equal(clampScrollTop(-10, 3000, 844), 0)
  assert.equal(clampScrollTop(5000, 3000, 844), 2156)
  assert.equal(clampScrollTop(900.4, 3000, 844), 900)
  assert.equal(hasDeviceScroll({ top: 0, length: 844, screen: 844 }), false)
  assert.equal(hasDeviceScroll({ top: 0, length: 1200, screen: 844 }), true)
})
