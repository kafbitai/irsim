import { describe, expect, it } from 'vitest'
import { inOwnProcess, movedBy } from '../src/canvas/comments/frame-input'

// A 40 px drag over a frame that the canvas draws at half its size, as Chromium reports it.
describe('a middle-button drag over a scaled frame', () => {
  it('reads the screen position in the process of the canvas', () => {
    expect(inOwnProcess(40, 80, 0.5)).toBe(false)
    expect(movedBy(40, 80, 0.5, false)).toBe(40)
  })

  it('takes the scale into account in a process of its own', () => {
    expect(inOwnProcess(80, 80, 0.5)).toBe(true)
    expect(movedBy(80, 80, 0.5, true)).toBe(40)
  })

  it('follows the pointer when the camera has moved the frame along', () => {
    // The frame followed 20 px, so the pointer is 20 px further on the screen and 40 px further in the frame.
    expect(movedBy(60, 40, 0.5, true)).toBe(40)
  })

  it('waits for a step that is large enough to tell', () => {
    expect(inOwnProcess(2, 2, 0.5)).toBeNull()
  })
})
