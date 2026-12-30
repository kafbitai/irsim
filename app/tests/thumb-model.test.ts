import { describe, expect, it } from 'vitest'
import {
  checkingSeen,
  readThumbError,
  retryOnOpen,
  type Seen,
  THUMB_ICON_MAX_FRACTION,
  THUMB_ICON_PX,
  thumbFix,
  thumbIconStyle,
  thumbPrompt,
  thumbUrl,
  thumbView,
} from '../src/canvas/thumb-model'
import { NO_CHROMIUM } from '../src/lib/board-check'

describe('thumbView', () => {
  const src = '/api/thumbs/Tiny?h=a'
  const url = thumbUrl(src, 0, 0, 0)
  const failed: Seen = { url, status: 'failed', reason: 'board error: x' }

  it('asks again after a board change or a reconnect, and draws the old answer until then', () => {
    expect(thumbView(failed, url).requested).toBe(false)
    for (const next of [thumbUrl('/api/thumbs/Tiny?h=b', 0, 0, 0), thumbUrl(src, 0, 1, 0)]) {
      expect(thumbView(failed, next)).toMatchObject({ requested: true, reason: 'board error: x' })
      expect(thumbView({ url, status: 'loaded' }, next)).toMatchObject({
        requested: true,
        picture: 'loaded',
      })
      expect(thumbView({ url, status: 'pending' }, next).requested).toBe(true)
    }
  })

  it('counts only what the server is rendering, not an image that did not load yet', () => {
    expect(thumbView({ url, status: 'pending' }, url).waiting).toBe(true)
    expect(thumbView({ url, status: 'stale' }, url).waiting).toBe(true)
    expect(thumbView({ url, status: 'checking' }, url).waiting).toBe(false)
    expect(thumbView(failed, url).waiting).toBe(false)
  })
})

describe('retryOnOpen', () => {
  const url = '/api/thumbs/Tiny?h=a'
  const unsettled: Seen[] = [
    { url, status: 'pending' },
    { url, status: 'checking' },
    { url, status: 'failed', reason: 'x' },
    { url, status: 'stale' },
  ]

  it('asks again for what has not loaded, from the first opening on', () => {
    for (const seen of unsettled) {
      expect(retryOnOpen({ opens: 0, generation: 0 }, 1, seen).generation).toBe(1)
      expect(retryOnOpen({ opens: 1, generation: 1 }, 2, seen).generation).toBe(2)
    }
  })

  it('does not download a loaded or unanswered image again, so its URL is stable', () => {
    expect(retryOnOpen({ opens: 1, generation: 0 }, 2, { url, status: 'loaded' }).generation).toBe(0)
    expect(retryOnOpen({ opens: 0, generation: 0 }, 1, null).generation).toBe(0)
  })
})

describe('checkingSeen', () => {
  it('keeps the earlier reason over two load errors, so a failed frame stays failed', () => {
    const failed: Seen = { url: 'a', status: 'failed', reason: 'board error: x' }
    const twice = checkingSeen(checkingSeen(failed, 'b'), 'c')
    expect(twice).toEqual({ url: 'c', status: 'checking', reason: 'board error: x' })
  })
})

describe('readThumbError', () => {
  const read = (body: string, status: number, type = 'text/plain;charset=UTF-8') =>
    readThumbError(new Response(body, { status, headers: { 'Content-Type': type } }))

  it('tells a queued render from a finished one and from a failure', async () => {
    expect(await read('pending', 202)).toEqual({ status: 'pending' })
    expect(await read('bytes', 200, 'image/webp')).toEqual({ status: 'ready' })
    expect(await read('board error: x\n    at y', 404)).toEqual({
      status: 'failed',
      reason: 'board error: x',
    })
  })

  it('does not show an HTML error page as the reason', async () => {
    expect(await read('<!doctype html>', 500, 'text/html')).toEqual({
      status: 'failed',
      reason: 'the thumbnail request failed (500)',
    })
  })
})

describe('thumbFix', () => {
  it('asks for a restart for the failures the server keeps until it restarts', () => {
    expect(thumbFix(NO_CHROMIUM)).toContain('restart irsim serve')
    expect(thumbFix('IRSIM_BROWSER is not an executable file: /x')).toContain(
      'restart irsim serve',
    )
  })

  it('omits the CLI retry instruction for generic failures', () => {
    expect(thumbFix('the thumbnail request failed')).toBeNull()
    expect(thumbFix('page.screenshot: Timeout 30000ms exceeded.')).toBeNull()
  })
})

describe('thumbPrompt', () => {
  it('names the board, the error, the URLs and the check, with the names encoded in the URLs', () => {
    const prompt = thumbPrompt({
      board: 'Tiny',
      reason: 'board error: x',
      origin: 'http://box:3000',
      page: 'my page',
    })
    expect(prompt).toContain('board Tiny')
    expect(prompt).toContain('Error: board error: x')
    expect(prompt).toContain('How to fix: Open the board and run the check.')
    expect(prompt).toContain('Page: http://box:3000/p/my%20page\n')
    expect(prompt).toContain('Board: http://box:3000/p/my%20page?board=Tiny')
    expect(prompt).toContain('irsim bridge tool --action check --board Tiny')
  })

  it('omits the How to fix line when no specific fix applies', () => {
    const prompt = thumbPrompt({
      board: 'Tiny',
      reason: 'the thumbnail request failed',
      origin: 'http://box:3000',
      page: 'my page',
    })
    expect(prompt).not.toContain('How to fix:')
  })
})

describe('thumbIconStyle', () => {
  it('caps icons at THUMB_ICON_PX and scales down proportionally with the smaller frame side', () => {
    const phone = thumbIconStyle(390, 844)
    expect(phone.width).toBe(`min(${THUMB_ICON_PX}px, calc(var(--k, 1) * ${390 * THUMB_ICON_MAX_FRACTION}px))`)
    expect(phone.height).toBe(phone.width)

    const toast = thumbIconStyle(420, 44)
    expect(toast.width).toBe(`min(${THUMB_ICON_PX}px, calc(var(--k, 1) * ${44 * THUMB_ICON_MAX_FRACTION}px))`)
    expect(toast.height).toBe(toast.width)

    const fractional = thumbIconStyle(125.5, 80.25)
    expect(fractional.width).toBe(`min(${THUMB_ICON_PX}px, calc(var(--k, 1) * 40.125px))`)
    expect(fractional.height).toBe(fractional.width)

    // Parse the actual CSS formula returned by thumbIconStyle across zoom levels.
    const evalStylePx = (width: number, height: number, k: number) => {
      const style = thumbIconStyle(width, height)
      expect(style.height).toBe(style.width)
      const match = style.width.match(/^min\((\d+(?:\.\d+)?)px, calc\(var\(--k, 1\) \* (\d+(?:\.\d+)?)px\)\)$/)
      expect(match).not.toBeNull()
      const cap = Number(match![1])
      const factor = Number(match![2])
      return Math.min(cap, k * factor)
    }

    for (const [w, h] of [
      [1280, 800],
      [390, 844],
      [380, 40],
      [120, 80],
      [125.5, 80.25],
    ] as const) {
      for (const k of [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2]) {
        const size = evalStylePx(w, h, k)
        expect(size).toBeLessThanOrEqual(THUMB_ICON_PX)
        expect(size).toBeLessThanOrEqual(k * w * THUMB_ICON_MAX_FRACTION)
        expect(size).toBeLessThanOrEqual(k * h * THUMB_ICON_MAX_FRACTION)
      }
    }
    expect(evalStylePx(390, 844, 1)).toBe(THUMB_ICON_PX)
    expect(evalStylePx(390, 844, 0.02)).toBeCloseTo(3.9, 5)
    expect(evalStylePx(1280, 800, 0.02)).toBeCloseTo(8, 5)
    expect(evalStylePx(125.5, 80.25, 0.2)).toBeCloseTo(8.025, 5)
  })

  it('handles zero, negative, and non-finite dimensions safely', () => {
    for (const [w, h] of [
      [0, 100],
      [-50, 100],
      [Number.NaN, 100],
      [100, Number.POSITIVE_INFINITY],
    ] as const) {
      expect(thumbIconStyle(w, h)).toEqual({
        width: `min(${THUMB_ICON_PX}px, calc(var(--k, 1) * 0px))`,
        height: `min(${THUMB_ICON_PX}px, calc(var(--k, 1) * 0px))`,
      })
    }
  })
})
