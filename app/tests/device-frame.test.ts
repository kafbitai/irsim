import { describe, expect, it } from 'vitest'
import {
  BEZEL,
  buildBoardSize,
  DEVICE_IDS,
  deviceBodyOf,
  deviceOf,
  deviceSize,
  effectiveTurn,
  isDevice,
  isTurn,
} from '../src/lib/device-frame'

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

describe('BEZEL', () => {
  it('defines phone and tablet dimensions', () => {
    expect(BEZEL.phone).toEqual({ side: 12, top: 28, bottom: 20, outer: 56, screen: 44 })
    expect(BEZEL.tablet).toEqual({ side: 18, top: 18, bottom: 18, outer: 32, screen: 18 })
  })
})
