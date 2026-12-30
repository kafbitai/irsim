import { describe, expect, it } from 'vitest'
import { buildPageLayout } from '../src/canvas/geometry'
import type { PageManifest } from '../src/canvas/types'
import {
  deviceLinkRole,
  fixedWidthWarningOf,
  isFixedWidthOnWiderDevice,
  nextDeviceFrameName,
  siblingDevicesOf,
  siblingLinkSegments,
  sourceBoardOf,
  stablePropsKey,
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

  it('isolates placed state frames with props from multi-device siblings', () => {
    expect(stablePropsKey(undefined)).toBe('')
    expect(stablePropsKey({})).toBe('')
    expect(stablePropsKey({ a: 1, b: 2 })).toBe(stablePropsKey({ b: 2, a: 1 }))

    const mixed = [
      { name: 'Home', x: 0, y: 0, width: 390, height: 844 },
      { name: 'HomeDark', board: 'Home', props: { theme: 'dark' }, x: 500, y: 0, width: 390, height: 844 },
      {
        name: 'HomeDarkTablet',
        board: 'Home',
        props: { theme: 'dark' },
        x: 970,
        y: 0,
        width: 820,
        height: 1180,
      },
      { name: 'HomeAlt', board: 'Home', props: { theme: 'light', step: 2 }, x: 1900, y: 0, width: 390, height: 844 },
    ]
    expect(siblingDevicesOf(mixed, mixed[0]!).map((b) => b.name)).toEqual(['Home'])
    expect(siblingDevicesOf(mixed, mixed[1]!).map((b) => b.name)).toEqual([
      'HomeDark',
      'HomeDarkTablet',
    ])
    expect(siblingDevicesOf(mixed, mixed[3]!).map((b) => b.name)).toEqual(['HomeAlt'])
    expect(siblingLinkSegments(mixed).map((s) => s.source)).toEqual(['Home'])
    expect(siblingLinkSegments(mixed)).toHaveLength(1)
  })

  it('detects fixed-width content on a wider device using measured width only', () => {
    expect(isFixedWidthOnWiderDevice(390, 820)).toBe(true)
    expect(isFixedWidthOnWiderDevice(800, 820)).toBe(false)
    expect(isFixedWidthOnWiderDevice(undefined, 820)).toBe(false)

    expect(
      fixedWidthWarningOf({
        measuredWidth: undefined,
        deviceWidth: 820,
        narrowSiblingWidth: 390,
        deviceLabel: 'Tablet',
      }),
    ).toBeNull()
    expect(
      fixedWidthWarningOf({
        measuredWidth: 820,
        deviceWidth: 820,
        narrowSiblingWidth: 390,
        deviceLabel: 'Tablet',
      }),
    ).toBeNull()
    expect(
      fixedWidthWarningOf({
        measuredWidth: 390,
        deviceWidth: 820,
        narrowSiblingWidth: 390,
        deviceLabel: 'Tablet',
      }),
    ).toEqual({ contentWidth: 390, deviceLabel: 'Tablet' })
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

  it('preserves the shared board and props fields through buildPageLayout', () => {
    const manifest: PageManifest = {
      id: 'shop',
      title: 'Shop',
      sections: [],
      boards: [
        { name: 'ShopHome', title: 'Shop home', x: 0, y: 0, width: 390, height: 844, hash: 'a', deviceFlag: 'phone' },
        {
          name: 'ShopHomeTablet',
          board: 'ShopHome',
          title: 'Shop home',
          x: 470,
          y: 0,
          width: 820,
          height: 1180,
          hash: 'a',
          deviceFlag: 'tablet',
        },
        {
          name: 'ShopHomeDark',
          board: 'ShopHome',
          props: { theme: 'dark' },
          title: 'Shop home dark',
          x: 1370,
          y: 0,
          width: 390,
          height: 844,
          hash: 'b',
          deviceFlag: 'phone',
        },
      ],
    }
    const layout = buildPageLayout(manifest)
    expect(siblingDevicesOf(layout.boards, layout.boards[0]!).map((b) => b.name)).toEqual([
      'ShopHome',
      'ShopHomeTablet',
    ])
    expect(siblingDevicesOf(layout.boards, layout.boards[2]!).map((b) => b.name)).toEqual([
      'ShopHomeDark',
    ])
    expect(deviceLinkRole(layout.boards, layout.boards[0]!)).toBe('yes')
    expect(deviceLinkRole(layout.boards, layout.boards[1]!)).toBe('other')
    expect(deviceLinkRole(layout.boards, layout.boards[2]!)).toBe('no')
  })
})
