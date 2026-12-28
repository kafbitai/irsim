import { describe, expect, it } from 'vitest'
import {
  deviceLinkRole,
  isFixedWidthOnWiderDevice,
  nextDeviceFrameName,
  siblingDevicesOf,
  siblingLinkSegments,
  sourceBoardOf,
  usedDevicesForBoard,
} from '../src/lib/device-group'

describe('device-group helpers', () => {
  const boards = [
    { name: 'ShopHome', x: 100, y: 100, width: 390, height: 844, deviceFlag: 'phone' as const },
    {
      name: 'ShopHomeTablet',
      board: 'ShopHome',
      x: 570,
      y: 100,
      width: 820,
      height: 1180,
      deviceFlag: 'tablet' as const,
    },
    { name: 'Basket', x: 1500, y: 100, width: 390, height: 844, deviceFlag: 'phone' as const },
  ]

  it('resolves shared source board name and sibling frames', () => {
    expect(sourceBoardOf(boards[0]!)).toBe('ShopHome')
    expect(sourceBoardOf(boards[1]!)).toBe('ShopHome')
    expect(siblingDevicesOf(boards, boards[0]!).map((b) => b.name)).toEqual([
      'ShopHome',
      'ShopHomeTablet',
    ])
    expect(deviceLinkRole(boards, boards[0]!)).toBe('yes')
    expect(deviceLinkRole(boards, boards[1]!)).toBe('other')
    expect(deviceLinkRole(boards, boards[2]!)).toBe('no')
  })

  it('tracks used devices and generates unique frame names', () => {
    const used = usedDevicesForBoard(boards, boards[0]!)
    expect(used.has('phone')).toBe(true)
    expect(used.has('tablet')).toBe(true)
    expect(used.has('laptop')).toBe(false)

    const existing = new Set(boards.map((b) => b.name))
    expect(nextDeviceFrameName(existing, 'ShopHome', 'laptop')).toBe('ShopHomeLaptop')
    expect(nextDeviceFrameName(existing, 'ShopHome', 'tablet')).toBe('ShopHomeTablet2')
  })

  it('detects fixed-width content on a wider device', () => {
    expect(isFixedWidthOnWiderDevice(390, 820)).toBe(true)
    expect(isFixedWidthOnWiderDevice(800, 820)).toBe(false)
    expect(isFixedWidthOnWiderDevice(undefined, 820)).toBe(false)
  })

  it('computes dashed connector segments between adjacent sibling frames', () => {
    const segs = siblingLinkSegments(boards)
    expect(segs).toHaveLength(1)
    expect(segs[0]).toMatchObject({
      x: 490,
      width: 80,
      cx: 530,
      source: 'ShopHome',
    })
  })
})
