import { beforeEach, describe, expect, it } from 'vitest'
import { clearAllEditingForTests } from '../../../../../lib/editing-store'
import { POST } from './route'

const postEditing = (
  sessionId: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> =>
  POST(
    new Request(`http://localhost:3232/api/sessions/${sessionId}/editing`, {
      method: 'POST',
      headers: {
        host: 'localhost:3232',
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: sessionId }) },
  )

describe('POST /api/sessions/[id]/editing', () => {
  beforeEach(() => {
    clearAllEditingForTests()
  })

  it('rejects cross-origin and sandboxed iframe requests with 403', async () => {
    const crossOrigin = await postEditing(
      's1',
      { state: 'start', boards: ['CanvasFrameAgentState'] },
      { origin: 'https://evil.example' },
    )
    expect(crossOrigin.status).toBe(403)

    const crossSite = await postEditing(
      's1',
      { state: 'heartbeat' },
      { 'sec-fetch-site': 'cross-site' },
    )
    expect(crossSite.status).toBe(403)

    const nullOrigin = await postEditing('s1', { state: 'end' }, { origin: 'null' })
    expect(nullOrigin.status).toBe(403)
  })

  it('rejects invalid board names with 400 and missing boards with 404', async () => {
    const invalid = await postEditing('s1', { state: 'start', boards: ['../secret'] })
    expect(invalid.status).toBe(400)

    const missing = await postEditing('s1', { state: 'start', boards: ['NoSuchBoardXYZ'] })
    expect(missing.status).toBe(404)
  })

  it('accepts valid start, heartbeat, and end from localhost', async () => {
    const start = await postEditing('s1', { state: 'start', boards: ['CanvasFrameAgentState'] })
    expect(start.status).toBe(200)
    const startJson = (await start.json()) as {
      ok: boolean
      boards: Record<string, { startedAt: string; expiresAt: number }[]>
    }
    const startedAt = startJson.boards.CanvasFrameAgentState?.[0]?.startedAt
    expect(startJson.ok).toBe(true)
    expect(startedAt).toBeDefined()

    const beat = await postEditing('s1', { state: 'heartbeat' })
    expect(beat.status).toBe(200)
    const beatJson = (await beat.json()) as {
      ok: boolean
      boards: Record<string, { startedAt: string; expiresAt: number }[]>
    }
    expect(beatJson.boards.CanvasFrameAgentState?.[0]?.startedAt).toBe(startedAt)

    const end = await postEditing('s1', { state: 'end' })
    expect(end.status).toBe(200)
    const endJson = (await end.json()) as { ok: boolean; boards: Record<string, unknown> }
    expect(endJson.boards).toEqual({})
  })
})
