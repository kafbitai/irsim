import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Frame } from '../src/canvas/frame'
import type { PlacedBoard } from '../src/canvas/geometry'
import { Failed } from '../src/canvas/thumb'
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

describe('Failed thumbnail placeholder scaling and container rules', () => {
  it('clamps TriangleAlert to frame dimensions without fixed size-3.5', () => {
    const html = renderToStaticMarkup(
      <Failed
        name="PhoneHome"
        reason="board error: broken"
        width={390}
        height={844}
        onCopy={noop}
        onRetry={noop}
      />,
    )
    const expectedSize = `min(${THUMB_ICON_PX}px, calc(var(--k, 1) * ${390 * THUMB_ICON_MAX_FRACTION}px))`

    const svgMatch = html.match(/<svg[^>]*lucide-triangle-alert[^>]*>/)
    expect(svgMatch).not.toBeNull()
    const svgTag = svgMatch![0]
    expect(svgTag).not.toContain('size-3.5')
    expect(svgTag).toContain(`width:${expectedSize}`)
    expect(svgTag).toContain(`height:${expectedSize}`)
    expect(svgTag).toContain('shrink-0')
    expect(html).toContain('overflow-hidden')
  })

  it('uses disjoint downward and roomy container rules with base p-1.5 and gap-1', () => {
    const html = renderToStaticMarkup(
      <Failed
        name="Desktop"
        reason="board error: broken"
        width={1280}
        height={800}
        onCopy={noop}
        onRetry={noop}
      />,
    )
    const rootMatch = html.match(/^<div[^>]*class="([^"]*)"/)
    expect(rootMatch).not.toBeNull()
    const classes = rootMatch![1]!.replaceAll('&lt;', '<').replaceAll('&gt;', '>').split(/\s+/)

    expect(classes).toContain('overflow-hidden')
    expect(classes).toContain('p-1.5')
    expect(classes).toContain('gap-1')
    expect(classes).toContain('[@container_(width<48px)]:p-0')
    expect(classes).toContain('[@container_(height<48px)]:p-0')
    expect(classes).toContain('[@container_(width<80px)]:gap-0')
    expect(classes).toContain('[@container_(height<50px)]:gap-0')
    expect(classes).toContain('[@container_(width>=280px)_and_(height>=220px)]:p-4')
    expect(classes).toContain('[@container_(width>=280px)_and_(height>=220px)]:gap-2')

    // Guard against Tailwind v4 ASCII-sorted @container collision where >=48px/>=80px would override >=280px.
    expect(classes.some((c) => c.includes('>=48px') && c.endsWith(':p-1.5'))).toBe(false)
    expect(classes.some((c) => c.includes('>=80px') && c.endsWith(':gap-1'))).toBe(false)
  })
})
