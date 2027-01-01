import { describe, expect, it } from 'vitest'
import type { CanvasFile } from '../src/lib/canvas-layout'
import {
  applyPageEdits,
  resizeAndArrangeAllPages,
  summarizeProjectResize,
} from '../src/lib/resize-all-pages'

describe('summarizeProjectResize', () => {
  it('summarizes eligible boards across all pages without mutating input', () => {
    const canvas: CanvasFile = {
      pages: [
        {
          id: 'home',
          title: 'Home',
          boards: [
            { name: 'HomeMobile', title: 'Home mobile', x: 0, y: 0, width: 390, height: 1840 },
            { name: 'HomeTablet', title: 'Home tablet', x: 500, y: 0, width: 820, height: 1920 },
          ],
        },
        {
          id: 'empty',
          title: 'Empty',
          boards: [],
        },
      ],
    }

    const summary = summarizeProjectResize(canvas)
    expect(summary.totalPages).toBe(2)
    expect(summary.affectedPages).toBe(1)
    expect(summary.totalBoards).toBe(2)
    expect(summary.phoneCount).toBe(1)
    expect(summary.tabletCount).toBe(1)
    expect(canvas.pages[0]!.boards[0]!.height).toBe(1840)
  })
})

describe('resizeAndArrangeAllPages', () => {
  it('handles empty projects cleanly', () => {
    const empty: CanvasFile = { pages: [] }
    const out = resizeAndArrangeAllPages(empty)
    expect('error' in out).toBe(false)
    if ('error' in out) return
    expect(out.result.totalPages).toBe(0)
    expect(out.result.resizedBoards).toBe(0)
    expect(out.result.arrangedBoards).toBe(0)
    expect(out.result.before).toEqual([])
    expect(out.result.after).toEqual([])
  })

  it('resizes tall phone and tablet boards across all pages, runs auto layout on every page, and supports full undo and redo', () => {
    const original: CanvasFile = {
      pages: [
        {
          id: 'shop',
          title: 'Shop',
          boards: [
            { name: 'ShopHome', title: 'Shop home', x: 0, y: 0, width: 390, height: 1840 },
            { name: 'ShopList', title: 'Shop list', x: 10, y: 10, width: 390, height: 2420, placed: 'hand' },
            { name: 'ShopFit', title: 'Shop fit', x: 20, y: 20, width: 390, height: 844 },
            { name: 'ShopDesktop', title: 'Shop desktop', x: 30, y: 30, width: 1440, height: 2200 },
            { name: 'ShopNone', title: 'Shop none', x: 40, y: 40, width: 390, height: 1500, device: 'none' },
          ],
        },
        {
          id: 'orders',
          title: 'Orders',
          boards: [
            { name: 'OrdersTablet', title: 'Orders tablet', x: 0, y: 0, width: 820, height: 1920, device: 'tablet' },
          ],
        },
        {
          id: 'settings',
          title: 'Settings',
          boards: [
            // No tall boards, but overlapping so algorithmic auto layout still arranges this page.
            { name: 'SetA', title: 'Set A', x: 0, y: 0, width: 390, height: 844 },
            { name: 'SetB', title: 'Set B', x: 0, y: 0, width: 390, height: 844 },
          ],
        },
      ],
    }

    const out = resizeAndArrangeAllPages(structuredClone(original))
    expect('error' in out).toBe(false)
    if ('error' in out) return

    const { canvas: afterCanvas, result } = out
    expect(result.totalPages).toBe(3)
    expect(result.resizedPages).toBe(2)
    expect(result.resizedBoards).toBe(3)
    expect(result.phoneCount).toBe(2)
    expect(result.tabletCount).toBe(1)
    expect(result.arrangedPages).toBeGreaterThanOrEqual(2)

    // Verify resized targets
    const shopAfter = afterCanvas.pages.find((p) => p.id === 'shop')!
    expect(shopAfter.boards.find((b) => b.name === 'ShopHome')).toMatchObject({
      width: 390,
      height: 844,
      device: 'phone',
    })
    expect(shopAfter.boards.find((b) => b.name === 'ShopList')).toMatchObject({
      width: 390,
      height: 844,
      device: 'phone',
    })
    // Compliant, desktop, and explicit device: 'none' boards keep their sizes
    expect(shopAfter.boards.find((b) => b.name === 'ShopFit')).toMatchObject({
      width: 390,
      height: 844,
    })
    expect(shopAfter.boards.find((b) => b.name === 'ShopDesktop')).toMatchObject({
      width: 1440,
      height: 2200,
    })
    expect(shopAfter.boards.find((b) => b.name === 'ShopNone')).toMatchObject({
      width: 390,
      height: 1500,
      device: 'none',
    })

    const ordersAfter = afterCanvas.pages.find((p) => p.id === 'orders')!
    expect(ordersAfter.boards.find((b) => b.name === 'OrdersTablet')).toMatchObject({
      width: 820,
      height: 1180,
      device: 'tablet',
    })

    // Overlapping boards on settings page (with no tall boards) were arranged apart
    const settingsAfter = afterCanvas.pages.find((p) => p.id === 'settings')!
    const setA = settingsAfter.boards.find((b) => b.name === 'SetA')!
    const setB = settingsAfter.boards.find((b) => b.name === 'SetB')!
    expect(setA.x !== setB.x || setA.y !== setB.y).toBe(true)

    // Undo restores all pages cleanly (sizes, device flags, positions, placed marks)
    const undone = applyPageEdits(afterCanvas, result.before)
    expect('error' in undone).toBe(false)
    if ('error' in undone) return

    const shopUndone = undone.canvas.pages.find((p) => p.id === 'shop')!
    expect(shopUndone.boards.find((b) => b.name === 'ShopHome')).toMatchObject({
      width: 390,
      height: 1840,
      x: 0,
      y: 0,
    })
    expect(shopUndone.boards.find((b) => b.name === 'ShopHome')?.device).toBeUndefined()
    expect(shopUndone.boards.find((b) => b.name === 'ShopList')).toMatchObject({
      width: 390,
      height: 2420,
      x: 10,
      y: 10,
      placed: 'hand',
    })

    const ordersUndone = undone.canvas.pages.find((p) => p.id === 'orders')!
    expect(ordersUndone.boards.find((b) => b.name === 'OrdersTablet')).toMatchObject({
      width: 820,
      height: 1920,
      device: 'tablet',
      x: 0,
      y: 0,
    })

    const settingsUndone = undone.canvas.pages.find((p) => p.id === 'settings')!
    expect(settingsUndone.boards.find((b) => b.name === 'SetA')).toMatchObject({ x: 0, y: 0 })
    expect(settingsUndone.boards.find((b) => b.name === 'SetB')).toMatchObject({ x: 0, y: 0 })

    // Redo reapplies the exact resized + arranged state
    const redone = applyPageEdits(undone.canvas, result.after)
    expect('error' in redone).toBe(false)
    if ('error' in redone) return
    expect(redone.canvas).toEqual(afterCanvas)
  })
})
