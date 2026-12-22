import { describe, expect, it } from 'vitest'
import {
  nextServerStatus,
  probeServerHealth,
  resolveToast,
  SERVER_DOWN_MESSAGE,
  visibleQueuedThumbs,
} from '../src/canvas/server-status'

describe('nextServerStatus', () => {
  it('marks the server down when a health probe fails and recovers on open or ok probe', () => {
    expect(nextServerStatus('online', { type: 'probe', ok: false })).toBe('down')
    expect(nextServerStatus('down', { type: 'open' })).toBe('online')
    expect(nextServerStatus('down', { type: 'probe', ok: true })).toBe('online')
    expect(nextServerStatus('online', { type: 'probe', ok: true })).toBe('online')
  })
})

describe('probeServerHealth', () => {
  it('returns true on an ok /api/health response with cache no-store', async () => {
    let seenUrl = ''
    let seenCache: RequestCache | undefined
    const ok = await probeServerHealth((async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input)
      seenCache = init?.cache
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as typeof fetch)
    expect(ok).toBe(true)
    expect(seenUrl).toBe('/api/health')
    expect(seenCache).toBe('no-store')
  })

  it('returns false on a non-ok response or network failure', async () => {
    const httpError = await probeServerHealth(
      (async () => new Response('down', { status: 503 })) as typeof fetch,
    )
    const networkError = await probeServerHealth(
      (async () => {
        throw new TypeError('Failed to fetch')
      }) as typeof fetch,
    )
    expect(httpError).toBe(false)
    expect(networkError).toBe(false)
  })
})

describe('resolveToast', () => {
  it('shows the server-down error toast when the server is down', () => {
    expect(
      resolveToast({
        serverDown: true,
        editError: 'Could not move frame',
        notice: { message: 'Copied', tone: 'info' },
      }),
    ).toEqual({ message: SERVER_DOWN_MESSAGE, tone: 'error' })
  })

  it('dismisses the server-down toast and falls back to editError or notice when online', () => {
    expect(resolveToast({ serverDown: false, editError: null, notice: null })).toBeNull()
    expect(
      resolveToast({
        serverDown: false,
        editError: 'Could not move frame',
        notice: { message: 'Copied', tone: 'info' },
      }),
    ).toEqual({ message: 'Could not move frame', tone: 'error' })
    expect(
      resolveToast({
        serverDown: false,
        editError: null,
        notice: { message: 'Copied', tone: 'info' },
      }),
    ).toEqual({ message: 'Copied', tone: 'info' })
  })
})

describe('visibleQueuedThumbs', () => {
  it('hides the rendering thumbnail counter when the server is down', () => {
    expect(visibleQueuedThumbs(4, true)).toBe(0)
    expect(visibleQueuedThumbs(0, true)).toBe(0)
    expect(visibleQueuedThumbs(4, false)).toBe(4)
  })
})
