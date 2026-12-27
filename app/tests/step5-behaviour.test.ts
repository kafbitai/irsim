import { describe, expect, it } from 'vitest'
import { endMinimapDrag } from '../src/canvas/minimap'
import { compactPhoneDefaults } from '../src/canvas/viewport'

describe('compactPhoneDefaults', () => {
  it('defaults a wide board to board preset and contain zoom when nothing is chosen', () => {
    expect(
      compactPhoneDefaults({
        compact: true,
        board: { width: 1440 },
        windowWidth: 390,
        hasChosenViewport: false,
        hasChosenZoom: false,
      }),
    ).toEqual({ boardPreset: true, containZoom: true })
  })

  it('keeps board preset when only zoom is chosen', () => {
    expect(
      compactPhoneDefaults({
        compact: true,
        board: { width: 1440 },
        windowWidth: 390,
        hasChosenViewport: false,
        hasChosenZoom: true,
      }),
    ).toEqual({ boardPreset: true, containZoom: false })
  })

  it('keeps contain zoom when only preset is chosen', () => {
    expect(
      compactPhoneDefaults({
        compact: true,
        board: { width: 1440 },
        windowWidth: 390,
        hasChosenViewport: true,
        hasChosenZoom: false,
      }),
    ).toEqual({ boardPreset: false, containZoom: true })
  })

  it('leaves phone boards, fill boards, and desktop windows unchanged', () => {
    for (const input of [
      { compact: true, board: { width: 390 }, windowWidth: 390, hasChosenViewport: false, hasChosenZoom: false },
      { compact: true, board: { width: 1440, fill: true }, windowWidth: 390, hasChosenViewport: false, hasChosenZoom: false },
      { compact: false, board: { width: 1440 }, windowWidth: 390, hasChosenViewport: false, hasChosenZoom: false },
    ]) {
      expect(compactPhoneDefaults(input)).toEqual({ boardPreset: false, containZoom: false })
    }
  })
})

describe('endMinimapDrag', () => {
  it('clears dragging, settles camera, schedules fade, and releases capture when held', () => {
    const released: number[] = []
    let settled = 0
    let scheduled = 0
    const dragging = { current: true }
    const target = {
      hasPointerCapture: (id: number) => id === 7,
      releasePointerCapture: (id: number) => released.push(id),
    } as unknown as HTMLDivElement

    endMinimapDrag(
      { currentTarget: target, pointerId: 7 },
      {
        dragging,
        camera: { settle: () => { settled += 1 } },
        scheduleFade: () => { scheduled += 1 },
      },
    )

    expect(dragging.current).toBe(false)
    expect(released).toEqual([7])
    expect(settled).toBe(1)
    expect(scheduled).toBe(1)
  })

  it('skips releasePointerCapture when pointer is not captured', () => {
    const released: number[] = []
    let settled = 0
    let scheduled = 0
    const dragging = { current: true }
    const target = {
      hasPointerCapture: () => false,
      releasePointerCapture: (id: number) => released.push(id),
    } as unknown as HTMLDivElement

    endMinimapDrag(
      { currentTarget: target, pointerId: 9 },
      {
        dragging,
        camera: { settle: () => { settled += 1 } },
        scheduleFade: () => { scheduled += 1 },
      },
    )

    expect(dragging.current).toBe(false)
    expect(released).toEqual([])
    expect(settled).toBe(1)
    expect(scheduled).toBe(1)
  })
})
