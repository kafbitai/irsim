import { describe, expect, it } from 'vitest'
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
