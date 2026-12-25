import { describe, expect, it } from 'vitest'
import {
  createServerConnection,
  probeServerHealth,
  visibleQueuedThumbs,
} from '../src/canvas/server-status'

describe('createServerConnection', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  const make = async (answers: boolean) => {
    const connection = createServerConnection(async () => answers)
    connection.dropped()
    await settle()
    return connection
  }

  it('is down only when the health route fails too', async () => {
    expect((await make(true)).isDown()).toBe(false)
    expect((await make(false)).isDown()).toBe(true)
  })

  it('stays online when the events connection opens before the health route fails', async () => {
    const connection = createServerConnection(async () => false)
    connection.dropped()
    connection.opened()
    await settle()
    expect(connection.isDown()).toBe(false)
  })

  it('is online again only after the loads that the revision started have ended', async () => {
    const connection = await make(false)
    let changes = 0
    connection.subscribe(() => (changes += 1))
    connection.opened()
    expect(connection.isDown()).toBe(true)
    let loaded = () => {}
    connection.load(new Promise<void>((resolve) => (loaded = resolve)))
    connection.revision()
    expect(connection.isDown()).toBe(true)
    loaded()
    await settle()
    expect(connection.isDown()).toBe(false)
    expect(changes).toBe(1)
  })

  it('stays down when the server drops again during those loads', async () => {
    const connection = await make(false)
    connection.opened()
    let loaded = () => {}
    connection.load(new Promise<void>((resolve) => (loaded = resolve)))
    connection.revision()
    connection.dropped()
    loaded()
    await settle()
    expect(connection.isDown()).toBe(true)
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

describe('visibleQueuedThumbs', () => {
  it('hides the rendering thumbnail counter when the server is down', () => {
    expect(visibleQueuedThumbs(4, true)).toBe(0)
    expect(visibleQueuedThumbs(0, true)).toBe(0)
    expect(visibleQueuedThumbs(4, false)).toBe(4)
  })
})
