import { describe, expect, it } from 'vitest'
import { deviceBodyOf } from '../src/lib/device-frame'
import {
  deviceCopyNote,
  fullPageCopyState,
  imageSizeForMode,
  MAX_COPY_FULL_SCREENS,
  parseImageMode,
} from '../src/lib/device-image'

describe('fullPageCopyState', () => {
  it('returns short when content fits in one screen or length is unknown', () => {
    expect(fullPageCopyState(undefined, 844)).toEqual({ kind: 'short' })
    expect(fullPageCopyState(844, 844)).toEqual({ kind: 'short' })
  })

  it('allows full page copy up to 5 screens', () => {
    expect(fullPageCopyState(844 * 4, 844)).toEqual({
      kind: 'allowed',
      screens: 4,
      height: 844 * 4,
    })
    expect(fullPageCopyState(844 * MAX_COPY_FULL_SCREENS, 844)).toEqual({
      kind: 'allowed',
      screens: MAX_COPY_FULL_SCREENS,
      height: 844 * MAX_COPY_FULL_SCREENS,
    })
  })

  it('disables full page copy when page is longer than 5 screens', () => {
    expect(fullPageCopyState(844 * 5 + 1, 844)).toEqual({
      kind: 'too-long',
      screens: 6,
      max: MAX_COPY_FULL_SCREENS,
    })
    expect(fullPageCopyState(844 * 13, 844)).toEqual({
      kind: 'too-long',
      screens: 13,
      max: MAX_COPY_FULL_SCREENS,
    })
  })
})

describe('imageSizeForMode', () => {
  it('returns exact board pixels for screen mode', () => {
    expect(imageSizeForMode('screen', 390, 844, 'phone')).toEqual({
      width: 390,
      height: 844,
      offsetX: 0,
      offsetY: 0,
    })
  })

  it('caps full page height at 5 screens', () => {
    expect(imageSizeForMode('full', 390, 844, 'phone', null, 3194)).toEqual({
      width: 390,
      height: 3194,
      offsetX: 0,
      offsetY: 0,
    })
    expect(imageSizeForMode('full', 390, 844, 'phone', null, 9999)).toEqual({
      width: 390,
      height: 844 * MAX_COPY_FULL_SCREENS,
      offsetX: 0,
      offsetY: 0,
    })
  })

  it('returns outer device body pixels for device mode', () => {
    const body = deviceBodyOf('phone', 390, 844)!
    const dims = imageSizeForMode('device', 390, 844, 'phone')
    expect(dims.width).toBe(Math.ceil(body.outer.width))
    expect(dims.height).toBe(Math.ceil(body.outer.height))
    expect(dims.width).toBeGreaterThan(390)
    expect(dims.height).toBeGreaterThan(844)
  })
})

describe('parseImageMode and deviceCopyNote', () => {
  it('defaults to device when a device exists and screen otherwise', () => {
    expect(parseImageMode(null, true)).toBe('device')
    expect(parseImageMode(null, false)).toBe('screen')
    expect(parseImageMode('device', false)).toBe('screen')
    expect(parseImageMode('screen', true)).toBe('screen')
    expect(parseImageMode('full', true)).toBe('full')
  })

  it('formats device subtitles', () => {
    expect(deviceCopyNote('phone')).toBe('With the phone')
    expect(deviceCopyNote('tablet')).toBe('With the tablet')
    expect(deviceCopyNote('none')).toBe('')
  })
})
