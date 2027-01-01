import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Camera } from '../src/canvas/camera'
import type { Comment } from '../src/canvas/comments/types'
import { useReveal } from '../src/canvas/comments/use-reveal'
import { type PlacedBoard, revealEdges, type View } from '../src/canvas/geometry'
import { openEffectsRoot } from './effects-root'

const board: PlacedBoard = { name: 'Long', title: 'Long', hash: 'h', x: 9000, y: 0, width: 800, height: 600 }
const comment = {
  id: 'c_1', board: 'Long', file: 'design/Long.html', line: 9,
  element: { tag: 'p', path: 'p', text: 'x' },
  rect: { x: 0, y: 2000, width: 100, height: 40 },
} as Comment

describe('useReveal, for a board that is not loaded', () => {
  const sent: { type: string }[] = []
  let root: ReturnType<typeof openEffectsRoot>
  let reveal: ReturnType<typeof useReveal>
  let now = 0
  const camera = {
    target: { x: 0, y: 0, k: 1 } as View,
    size: { width: 1200, height: 900 },
    go(view: View) {
      this.target = view
    },
  }

  function Canvas({ live }: { live: boolean }) {
    reveal = useReveal({
      camera: camera as unknown as Camera,
      isLive: () => live,
      edges: revealEdges(false, 0),
      onFound: () => {},
      onMissing: () => {},
    })
    return null
  }
  const show = (live: boolean) => root.render(createElement(Canvas, { live }))

  beforeEach(() => {
    sent.length = 0
    now = 1000
    camera.target = { x: 0, y: 0, k: 1 }
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    root = openEffectsRoot()
    const frame = { contentWindow: { postMessage: (message: { type: string }) => sent.push(message) } }
    Object.assign(globalThis.document, { querySelector: () => frame })
    Object.assign(globalThis, { CSS: { escape: (text: string) => text } })
    show(false)
  })
  afterEach(async () => {
    await root.close()
    vi.restoreAllMocks()
  })

  it('moves the camera to the board at once, and asks the frame when it is live', () => {
    reveal(comment, board)
    expect(camera.target.x).toBeLessThan(-7000)
    expect(sent).toEqual([])
    show(true)
    expect(sent.map((one) => one.type)).toEqual(['reveal'])
    show(true)
    expect(sent).toHaveLength(1)
  })

  it('does not ask after another comment was clicked', () => {
    reveal(comment, board)
    reveal(comment, null)
    show(true)
    expect(sent).toEqual([])
  })

  it('does not ask a board that loads long after the click', () => {
    reveal(comment, board)
    now += 60_000
    show(true)
    expect(sent).toEqual([])
  })
})
