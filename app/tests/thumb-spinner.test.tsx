import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Frame } from '../src/canvas/frame'
import type { PlacedBoard } from '../src/canvas/geometry'
import { THUMB_ICON_MAX_FRACTION, THUMB_ICON_PX } from '../src/canvas/thumb-model'

const noop = () => {}

function makeBoard(overrides: Partial<PlacedBoard> = {}): PlacedBoard {
  return {
    name: 'PhoneHome',
    file: 'design/PhoneHome.html',
    title: 'Phone home',
    width: 390,
    height: 844,
    hash: 'abc123',
    interactive: false,
    x: 0,
    y: 0,
    ...overrides,
  }
}

function renderFrame(board: PlacedBoard): string {
  return renderToStaticMarkup(
    <Frame
      board={board}
      room={40}
      shared={undefined}
      named={false}
      mounted={false}
      hidden={false}
      report={undefined}
      interacting={false}
      commenting={false}
      selected={false}
      reload={0}
      thumbRev={0}
      thumbOpens={0}
      onThumbQueued={noop}
      onCopyThumbError={noop}
      onSelect={noop}
      onComment={noop}
      onPlay={noop}
      onStop={noop}
    />,
  )
}

describe('Frame thumbnail pending spinner scaling', () => {
  it('clamps the spinner svg size to frame dimensions instead of fixed size-3.5 inside scale(var(--inv))', () => {
    const board = makeBoard({ width: 390, height: 844 })
    const html = renderFrame(board)
    const expectedSize = `min(${THUMB_ICON_PX}px, calc(var(--k, 1) * ${390 * THUMB_ICON_MAX_FRACTION}px))`

    const svgMatch = html.match(/<svg[^>]*lucide-loader-circle[^>]*>/)
    expect(svgMatch).not.toBeNull()
    const svgTag = svgMatch![0]
    expect(svgTag).not.toContain('size-3.5')
    expect(svgTag).toContain(`width:${expectedSize}`)
    expect(svgTag).toContain(`height:${expectedSize}`)
    expect(svgTag).toContain('shrink-0')
  })

  it('clips thumbnail placeholder overflow and hides name/padding/gap on cramped frames', () => {
    const html = renderFrame(makeBoard({ width: 120, height: 80 }))
    expect(html).toContain('overflow-hidden')
    expect(html).toContain('[@container_(width&lt;80px)]:hidden')
    expect(html).toContain('[@container_(height&lt;50px)]:hidden')
    expect(html).toContain('[@container_(width&gt;=48px)_and_(height&gt;=48px)]:p-2')
  })
})
