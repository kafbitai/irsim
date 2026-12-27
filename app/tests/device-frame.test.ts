import { describe, expect, it } from 'vitest'
import {
  bodyRoom,
  buildBoardSize,
  DEVICE_IDS,
  deviceBodyOf,
  deviceOf,
  deviceSize,
  drawnBoardRect,
  effectiveTurn,
  isDevice,
  isTurn,
} from '../src/lib/device-frame'
import { arrangeContent } from '../src/lib/layout-engine.mjs'
import { sectionFit } from '../src/canvas/sections'
import { rememberScreenColor, resolveScreenColor } from '../src/canvas/device-body'

describe('isDevice', () => {
  it('accepts every listed device id and rejects unknown values', () => {
    for (const id of DEVICE_IDS) expect(isDevice(id)).toBe(true)
    expect(isDevice('phone')).toBe(true)
    expect(isDevice('tablet')).toBe(true)
    expect(isDevice('none')).toBe(true)
    expect(isDevice('desktop')).toBe(false)
    expect(isDevice('watch')).toBe(false)
    expect(isDevice(null)).toBe(false)
    expect(isDevice(undefined)).toBe(false)
  })
})

describe('isTurn', () => {
  it('accepts landscape only', () => {
    expect(isTurn('landscape')).toBe(true)
    expect(isTurn('portrait')).toBe(false)
    expect(isTurn(null)).toBe(false)
    expect(isTurn(undefined)).toBe(false)
  })
})

describe('deviceOf', () => {
  it('lets a valid flag win over the size', () => {
    expect(deviceOf('phone', 1280, 800)).toBe('phone')
    expect(deviceOf('android', 1280, 800)).toBe('android')
    expect(deviceOf('laptop', 390, 844)).toBe('laptop')
    expect(deviceOf('tablet', 390, 844)).toBe('tablet')
    expect(deviceOf('none', 390, 844)).toBe('none')
    expect(deviceOf('invalid', 390, 844)).toBe('phone')
  })

  it('matches phone presets in both orientations', () => {
    expect(deviceOf(undefined, 390, 844)).toBe('phone')
    expect(deviceOf(undefined, 844, 390)).toBe('phone')
    expect(deviceOf(undefined, 430, 932)).toBe('phone')
    expect(deviceOf(undefined, 932, 430)).toBe('phone')
  })

  it('guesses phone for narrow tall boards', () => {
    expect(deviceOf(undefined, 375, 812)).toBe('phone')
    expect(deviceOf(undefined, 390, 2600)).toBe('phone')
    expect(deviceOf(undefined, 402, 874)).toBe('phone')
    expect(deviceOf(undefined, 320, 820)).toBe('none')
    expect(deviceOf(undefined, 454, 960)).toBe('none')
    expect(deviceOf(undefined, 360, 240)).toBe('none')
  })

  it('matches tablet presets in both orientations', () => {
    expect(deviceOf(undefined, 768, 1024)).toBe('tablet')
    expect(deviceOf(undefined, 1024, 768)).toBe('tablet')
    expect(deviceOf(undefined, 820, 1180)).toBe('tablet')
    expect(deviceOf(undefined, 1180, 820)).toBe('tablet')
    expect(deviceOf(undefined, 834, 1194)).toBe('tablet')
    expect(deviceOf(undefined, 1194, 834)).toBe('tablet')
    expect(deviceOf(undefined, 1024, 1366)).toBe('tablet')
    expect(deviceOf(undefined, 1366, 1024)).toBe('tablet')
  })

  it('returns none for desktop and laptop sizes without a flag', () => {
    expect(deviceOf(undefined, 1280, 800)).toBe('none')
    expect(deviceOf(undefined, 1440, 900)).toBe('none')
    expect(deviceOf(undefined, 360, 240)).toBe('none')
  })
})

describe('deviceSize and effectiveTurn', () => {
  it('swaps width and height in landscape except for laptop', () => {
    expect(deviceSize('android')).toEqual({ width: 412, height: 915 })
    expect(deviceSize('android', 'landscape')).toEqual({ width: 915, height: 412 })
    expect(deviceSize('laptop', 'landscape')).toEqual({ width: 1440, height: 900 })
    expect(deviceSize('none', 'landscape')).toBeNull()
    expect(effectiveTurn('android', 'landscape')).toBe('landscape')
    expect(effectiveTurn('laptop', 'landscape')).toBeUndefined()
    expect(effectiveTurn('none', 'landscape')).toBeUndefined()
  })
})

describe('buildBoardSize', () => {
  it('keeps the entry size when a device other than none is set', () => {
    expect(buildBoardSize({ device: 'android', width: 915, height: 412 }, { width: 390, height: 844 })).toEqual({
      width: 915,
      height: 412,
    })
  })

  it('uses the file size when no device or none is set', () => {
    expect(buildBoardSize({ width: 915, height: 412 }, { width: 390, height: 844 })).toEqual({
      width: 390,
      height: 844,
    })
    expect(buildBoardSize({ device: 'none', width: 915, height: 412 }, { width: 390, height: 844 })).toEqual({
      width: 390,
      height: 844,
    })
  })
})

describe('deviceBodyOf', () => {
  it('returns null for none and unknown values', () => {
    expect(deviceBodyOf('none', 390, 844)).toBeNull()
    expect(deviceBodyOf('watch', 390, 844)).toBeNull()
  })

  it('places the status bar above the board in portrait and on the left in landscape for phones', () => {
    const portrait = deviceBodyOf('phone', 390, 844)
    expect(portrait?.top).toBe(46)
    expect(portrait?.left).toBe(0)
    expect(portrait?.strip?.height).toBe(46)
    expect(portrait?.outer.y).toBe(-60)

    const landscape = deviceBodyOf('phone', 844, 390, 'landscape')
    expect(landscape?.top).toBe(0)
    expect(landscape?.left).toBe(46)
    expect(landscape?.strip).toBeNull()
    expect(landscape?.cam).toBeTruthy()
  })

  it('keeps an unlisted width with the closest body', () => {
    const body = deviceBodyOf('phone', 402, 874)
    expect(body?.glass.width).toBe(402)
    expect(body?.glass.height).toBe(874 + 46)
  })
})

describe('bodyRoom and arrangeContent', () => {
  it('returns zero room for boards without an explicit device flag or with none', () => {
    expect(bodyRoom({ width: 1440, height: 900 })).toEqual({ left: 0, right: 0, top: 0, bottom: 0 })
    expect(bodyRoom({ device: 'none', width: 1440, height: 900 })).toEqual({ left: 0, right: 0, top: 0, bottom: 0 })
  })

  it('keeps exact positions for boards without a device flag', () => {
    const boards = [
      { name: 'A', x: 0, y: 0, width: 390, height: 844 },
      { name: 'B', x: 470, y: 0, width: 390, height: 844 },
    ]
    const result = arrangeContent(boards, [])
    expect(result?.boards[0]).toMatchObject({ x: 0, y: 0 })
    expect(result?.boards[1]).toMatchObject({ x: 470, y: 0 })
  })

  it('keeps two laptops side by side clear of each other', () => {
    const boards = [
      { name: 'L1', x: 0, y: 0, width: 1440, height: 900, device: 'laptop', section: 's' },
      { name: 'L2', x: 1520, y: 0, width: 1440, height: 900, device: 'laptop', section: 's' },
    ]
    const result = arrangeContent(boards, [{ id: 's', title: 'S', layout: { mode: 'row' } }])
    const [l1, l2] = result!.boards
    const b1 = deviceBodyOf('laptop', l1.width, l1.height)!.outer
    const b2 = deviceBodyOf('laptop', l2.width, l2.height)!.outer
    const right1 = l1.x + b1.x + b1.width
    const left2 = l2.x + b2.x
    expect(left2).toBeGreaterThanOrEqual(right1)
  })

  it('keeps a laptop above a phone clear of its body and frame title', () => {
    const boards = [
      { name: 'Lap', x: 0, y: 0, width: 1440, height: 900, device: 'laptop', section: 's' },
      { name: 'Ph', x: 0, y: 980, width: 390, height: 844, device: 'phone', section: 's' },
    ]
    const result = arrangeContent(boards, [{ id: 's', title: 'S', layout: { mode: 'column' } }])
    const lap = result!.boards.find((b) => b.name === 'Lap')!
    const ph = result!.boards.find((b) => b.name === 'Ph')!
    const bLap = deviceBodyOf('laptop', lap.width, lap.height)!.outer
    const bPh = deviceBodyOf('phone', ph.width, ph.height)!.outer
    expect(ph.y + bPh.y - 48).toBeGreaterThanOrEqual(lap.y + bLap.y + bLap.height)
  })

  it('keeps a tablet above a tablet clear of its body and frame title', () => {
    const boards = [
      { name: 'T1', x: 0, y: 0, width: 820, height: 1180, device: 'tablet', section: 's' },
      { name: 'T2', x: 0, y: 1260, width: 820, height: 1180, device: 'tablet', section: 's' },
    ]
    const result = arrangeContent(boards, [{ id: 's', title: 'S', layout: { mode: 'column' } }])
    const t1 = result!.boards.find((b) => b.name === 'T1')!
    const t2 = result!.boards.find((b) => b.name === 'T2')!
    const b1 = deviceBodyOf('tablet', t1.width, t1.height)!.outer
    const b2 = deviceBodyOf('tablet', t2.width, t2.height)!.outer
    expect(t2.y + b2.y - 48).toBeGreaterThanOrEqual(t1.y + b1.y + b1.height)
  })

  it('fits a section around a laptop base with 64 px margin on both sides', () => {
    const laptop = { name: 'L', x: 0, y: 0, width: 1440, height: 900, device: 'laptop' as const, section: 's' }
    const fit = sectionFit({ id: 's', title: 'Laptop' }, [laptop])!
    const outer = deviceBodyOf('laptop', 1440, 900)!.outer
    expect(fit.x).toBe(laptop.x + outer.x - 64)
    expect(fit.x + fit.width).toBe(laptop.x + outer.x + outer.width + 64)
    expect(drawnBoardRect(laptop, 48).width).toBe(outer.width)
  })

  it('keeps two sections with laptops clear of each other after arrange', () => {
    const boards = [
      { name: 'L1', x: 0, y: 0, width: 1440, height: 900, device: 'laptop', section: 's1' },
      { name: 'L2', x: 1600, y: 0, width: 1440, height: 900, device: 'laptop', section: 's2' },
    ]
    const sections = [
      { id: 's1', title: 'One' },
      { id: 's2', title: 'Two' },
    ]
    const result = arrangeContent(boards, sections)!
    const fit1 = sectionFit(sections[0]!, result.boards)!
    const fit2 = sectionFit(sections[1]!, result.boards)!
    const overlaps =
      fit1.x < fit2.x + fit2.width &&
      fit2.x < fit1.x + fit1.width &&
      fit1.y < fit2.y + fit2.height &&
      fit2.y < fit1.y + fit1.height
    expect(overlaps).toBe(false)
  })

  it('gives the exact same section area for a page without devices', () => {
    const plain = { name: 'P', x: 100, y: 200, width: 480, height: 320, section: 's' }
    const fit = sectionFit({ id: 's', title: 'Plain' }, [plain])
    expect(fit).toEqual({
      x: 100 - 64,
      y: 200 - 48 - 64,
      width: 480 + 128,
      height: 320 + 48 + 128,
    })
  })
})

describe('resolveScreenColor', () => {
  it('falls back to device color with light ink when no color is known', () => {
    expect(resolveScreenColor('UnknownBoard', 'h1', 'top')).toEqual({
      bg: 'var(--device)',
      ink: '#ffffff',
    })
  })

  it('keeps the last known color for the same board name when hash changes', () => {
    rememberScreenColor('ThemeBoard', 'h1', 'top', { bg: 'rgb(20, 30, 40)', ink: '#ffffff' })
    expect(resolveScreenColor('ThemeBoard', 'h2', 'top')).toEqual({
      bg: 'rgb(20, 30, 40)',
      ink: '#ffffff',
    })
  })
})
