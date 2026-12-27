import { describe, expect, it } from 'vitest'
import { shouldContainOnPhone } from '../src/canvas/viewport'

describe('shouldContainOnPhone', () => {
  it('defaults a wide board to contain on a compact window with no stored choice', () => {
    expect(
      shouldContainOnPhone({
        compact: true,
        board: { width: 1440 },
        windowWidth: 390,
        hasChosenViewport: false,
        hasChosenZoom: false,
      }),
    ).toBe(true)
  })

  it('leaves phone boards, fill boards, desktop windows, and explicit choices unchanged', () => {
    expect(
      shouldContainOnPhone({
        compact: true,
        board: { width: 390 },
        windowWidth: 390,
        hasChosenViewport: false,
        hasChosenZoom: false,
      }),
    ).toBe(false)
    expect(
      shouldContainOnPhone({
        compact: true,
        board: { width: 1440, fill: true },
        windowWidth: 390,
        hasChosenViewport: false,
        hasChosenZoom: false,
      }),
    ).toBe(false)
    expect(
      shouldContainOnPhone({
        compact: false,
        board: { width: 1440 },
        windowWidth: 390,
        hasChosenViewport: false,
        hasChosenZoom: false,
      }),
    ).toBe(false)
    expect(
      shouldContainOnPhone({
        compact: true,
        board: { width: 1440 },
        windowWidth: 390,
        hasChosenViewport: true,
        hasChosenZoom: false,
      }),
    ).toBe(false)
    expect(
      shouldContainOnPhone({
        compact: true,
        board: { width: 1440 },
        windowWidth: 390,
        hasChosenViewport: false,
        hasChosenZoom: true,
      }),
    ).toBe(false)
  })
})
