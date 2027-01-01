import { describe, expect, it } from 'vitest'
import { type Rect, revealEdges, revealView, type View } from '../src/canvas/geometry'
import { parseRevealed, pickedRect, shownPart, storedPart } from '../src/canvas/comments/model'

const size = { width: 1200, height: 900 }
const edges = revealEdges(false, 0)
const frame: Rect = { x: 5000, y: 3000, width: 1440, height: 900 }
const button: Rect = { x: 5600, y: 3700, width: 120, height: 40 }

const onScreen = (rect: Rect, view: View) => ({
  left: rect.x * view.k + view.x,
  top: rect.y * view.k + view.y,
  right: (rect.x + rect.width) * view.k + view.x,
  bottom: (rect.y + rect.height) * view.k + view.y,
})

const expectInside = (rect: Rect, view: View, screen = size, free = edges) => {
  const at = onScreen(rect, view)
  expect(at.left).toBeGreaterThanOrEqual(free.left - 1)
  expect(at.top).toBeGreaterThanOrEqual(free.top - 1)
  expect(at.right).toBeLessThanOrEqual(screen.width - free.right + 1)
  expect(at.bottom).toBeLessThanOrEqual(screen.height - free.bottom + 1)
}

describe('revealView', () => {
  it('shows the element at a readable zoom from a page that is zoomed out', () => {
    const view = revealView({ frame, target: button, view: { x: 0, y: 0, k: 0.05 }, size, edges })
    expect(view.k).toBeGreaterThanOrEqual(0.5)
    expect(view.k).toBeLessThanOrEqual(1)
    expectInside(button, view)
  })

  it('keeps the zoom the user reads at, above actual size too', () => {
    for (const k of [0.6, 1, 2]) {
      const view = revealView({ frame, target: button, view: { x: 0, y: 0, k }, size, edges })
      expect(view.k).toBe(k)
      expectInside(button, view)
    }
  })

  it('does not move for an element that shows already', () => {
    const view = { x: -5300, y: -3300, k: 1 }
    expectInside(button, view)
    expect(revealView({ frame, target: button, view, size, edges })).toEqual(view)
  })

  it('does not move on a second click, for every kind of target', () => {
    const phone = { width: 390, height: 844 }
    const targets: Rect[] = [
      button,
      { ...frame, height: 80 },
      { ...frame },
      { x: 5000, y: 3895, width: 10, height: 5 },
    ]
    for (const target of targets) {
      for (const k of [0.01, 0.3, 0.7, 2]) {
        for (const whole of [false, true]) {
          for (const [screen, free] of [[size, edges], [phone, revealEdges(true, 0)]] as const) {
            const args = { frame, target, size: screen, edges: free, whole }
            const view = revealView({ ...args, view: { x: 9, y: 9, k } })
            const again = revealView({ ...args, view })
            expect(again.k).toBe(view.k)
            expect(again.x).toBeCloseTo(view.x, 6)
            expect(again.y).toBeCloseTo(view.y, 6)
          }
        }
      }
    }
  })

  it('leaves no space under or beside a frame that fills the screen', () => {
    const corner = { x: 6400, y: 3880, width: 40, height: 20 }
    const view = revealView({ frame, target: corner, view: { x: 0, y: 0, k: 1 }, size, edges })
    const at = onScreen(frame, view)
    expect(at.right).toBeCloseTo(size.width - edges.right)
    expect(at.bottom).toBeCloseTo(size.height - edges.bottom)
  })

  it('shows a row too wide to read whole from the side its text starts', () => {
    const phone = { width: 390, height: 844 }
    const free = revealEdges(true, 0)
    const row = { ...frame, height: 80 }
    const at = (rtl: boolean) =>
      onScreen(row, revealView({ frame, target: row, view: { x: 0, y: 0, k: 1 }, size: phone, edges: free, rtl }))
    expect(at(false).left).toBeCloseTo(free.left)
    expect(at(true).right).toBeCloseTo(phone.width - free.right)
  })

  it('shows a whole board when the comment is on the board', () => {
    const tall = { x: 0, y: 0, width: 390, height: 4000 }
    const view = revealView({ frame: tall, target: tall, view: { x: 0, y: 0, k: 1 }, size, edges, whole: true })
    expectInside(tall, view)
  })

  it('stays clear of the drawer of a tablet', () => {
    const tablet = { width: 900, height: 900 }
    const free = revealEdges(false, 320)
    const view = revealView({ frame, target: button, view: { x: 0, y: 0, k: 1 }, size: tablet, edges: free })
    expectInside(button, view, tablet, free)
  })
})

describe('the place of a comment in its frame', () => {
  it('draws a picked element where the scrolled frame shows it', () => {
    const pick = {
      board: 'Long', file: 'design/Long.html', line: 9,
      element: { tag: 'p', path: 'p', text: 'x' },
      rect: { x: 0, y: 1600, width: 300, height: 40 },
      scroll: { x: 0, y: 1400 },
    }
    expect(pickedRect(frame, pick).y).toBe(200)
  })

  it('never puts a part outside its frame', () => {
    for (const y of [-500, 0, 890, 1600, 9000]) {
      const rect = { x: 0, y, width: 300, height: 40 }
      for (const part of [shownPart(rect, frame), storedPart(rect, frame)]) {
        expect(part.y).toBeGreaterThanOrEqual(frame.y)
        expect(part.y + part.height).toBeLessThanOrEqual(frame.y + frame.height)
      }
    }
  })

  it('refuses an answer of a frame with a bad rect or screen', () => {
    const details = {
      id: 'c_1', found: true, rtl: false,
      rect: { x: 0, y: 0, width: 1, height: 1 }, offset: { x: 0, y: 0 }, screen: { width: 10, height: 10 },
    }
    expect(parseRevealed({ type: 'revealed', details })?.id).toBe('c_1')
    for (const bad of [{ rect: null }, { offset: 3 }, { screen: { width: 0, height: 10 } }, { id: 4 }]) {
      expect(parseRevealed({ type: 'revealed', details: { ...details, ...bad } })).toBeNull()
    }
  })
})
