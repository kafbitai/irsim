import { describe, expect, it } from 'vitest'
import {
  buildConvertEdits,
  convertPromptKey,
  findTallDeviceBoards,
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
