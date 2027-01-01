import { describe, expect, it } from 'vitest'
import {
  buildConvertEdits,
  convertPromptKey,
  findTallDeviceBoards,
  findTallDeviceBoardsInProject,
} from '../src/lib/device-convert'

describe('findTallDeviceBoards', () => {
  it('finds phone and tablet boards taller than their device height', () => {
    const found = findTallDeviceBoards([
      { name: 'ShopHome', title: 'Shop home', width: 390, height: 1840 },
      { name: 'Orders', title: 'Orders', width: 820, height: 1920 },
      { name: 'ShortPhone', title: 'Short phone', width: 390, height: 844 },
      { name: 'Part', title: 'Part', width: 390, height: 1500, deviceFlag: 'none' },
      { name: 'Desktop', title: 'Desktop', width: 1440, height: 2200 },
    ])
    expect(found.map((item) => item.name)).toEqual(['ShopHome', 'Orders'])
    expect(found[0]).toMatchObject({
      device: 'phone',
      deviceLabel: 'Phone',
      from: { width: 390, height: 1840 },
      to: { width: 390, height: 844 },
    })
    expect(found[1]).toMatchObject({
      device: 'tablet',
      deviceLabel: 'Tablet',
      from: { width: 820, height: 1920 },
      to: { width: 820, height: 1180 },
    })
  })
})

describe('buildConvertEdits', () => {
  it('builds reversible before and after edits preserving original explicit flags', () => {
    const boards = [
      { name: 'Home', title: 'Home', width: 390, height: 2000 },
      { name: 'List', title: 'List', width: 820, height: 1800, deviceFlag: 'tablet' as const },
    ]
    const candidates = findTallDeviceBoards(boards)
    const byName = new Map(boards.map((board) => [board.name, board]))
    const { before, after } = buildConvertEdits(candidates, byName)

    expect(before.boards).toEqual([
      { name: 'Home', device: null, turn: null, width: 390, height: 2000 },
      { name: 'List', device: 'tablet', turn: null, width: 820, height: 1800 },
    ])
    expect(after.boards).toEqual([
      { name: 'Home', device: 'phone', turn: null, width: 390, height: 844 },
      { name: 'List', device: 'tablet', turn: null, width: 820, height: 1180 },
    ])
  })
})

describe('convertPromptKey', () => {
  it('scopes the prompt flag per project', () => {
    expect(convertPromptKey('shop')).not.toBe(convertPromptKey('admin'))
    expect(convertPromptKey('')).toBe('irsim:device-convert-asked:default')
  })
})

describe('findTallDeviceBoardsInProject', () => {
  it('handles empty projects cleanly', () => {
    expect(findTallDeviceBoardsInProject([])).toEqual({
      totalPages: 0,
      affectedPages: 0,
      totalBoards: 0,
      phoneCount: 0,
      tabletCount: 0,
      pages: [],
    })
  })

  it('aggregates tall phone and tablet boards across all pages while skipping compliant ones', () => {
    const summary = findTallDeviceBoardsInProject([
      {
        id: 'shop',
        title: 'Shop',
        boards: [
          { name: 'ShopHome', title: 'Shop home', width: 390, height: 1840 },
          { name: 'ShopFit', title: 'Shop fit', width: 390, height: 844 },
          { name: 'ShopDesktop', title: 'Shop desktop', width: 1440, height: 2200 },
        ],
      },
      {
        id: 'settings',
        title: 'Settings',
        boards: [
          { name: 'Prefs', title: 'Prefs', width: 390, height: 844 },
          { name: 'Part', title: 'Part', width: 390, height: 1500, deviceFlag: 'none' },
        ],
      },
      {
        id: 'orders',
        title: 'Orders',
        boards: [
          { name: 'OrderHistory', title: 'Order history', width: 820, height: 1920 },
          { name: 'OrderDetail', title: 'Order detail', width: 390, height: 2100 },
        ],
      },
    ])

    expect(summary.totalPages).toBe(3)
    expect(summary.affectedPages).toBe(2)
    expect(summary.totalBoards).toBe(3)
    expect(summary.phoneCount).toBe(2)
    expect(summary.tabletCount).toBe(1)
    expect(summary.pages.map((p) => p.pageId)).toEqual(['shop', 'orders'])
    expect(summary.pages[1]).toMatchObject({
      boardCount: 2,
      phoneCount: 1,
      tabletCount: 1,
    })
  })
})
