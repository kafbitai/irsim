import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { POST } from '../src/app/api/sessions/[id]/turn/route'
import { listSessions, upsertSession } from '../src/lib/comments-store'

const turn = (id: string, body: unknown) =>
  POST(new Request('http://x/api', { method: 'POST', body: JSON.stringify(body) }), {
    params: Promise.resolve({ id }),
  })

describe('session turn route', () => {
  let dir: string
  const saved = process.env.IRSIM_DATA_DIR

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'canvas-turn-route-'))
    process.env.IRSIM_DATA_DIR = dir
    await upsertSession({ id: 's1', label: 'app', cwd: '/work' })
  })
  afterEach(() => {
    if (saved === undefined) delete process.env.IRSIM_DATA_DIR
    else process.env.IRSIM_DATA_DIR = saved
    rmSync(dir, { recursive: true, force: true })
  })

  it('refuses a malformed limit and sets nothing', async () => {
    expect((await turn('s1', { limited: true })).status).toBe(400)
    expect((await turn('s1', { limited: { resetsAt: 'soon' } })).status).toBe(400)
    expect((await turn('s1', { limited: { resetsAt: 5 } })).status).toBe(400)
    expect((await listSessions())[0]?.limit).toBeUndefined()
  })

  it('sets the limit of a known session only', async () => {
    const resetsAt = new Date(Date.now() + 3_600_000).toISOString()
    expect(await (await turn('gone', { limited: {} })).json()).toEqual({ ok: false })
    expect(await (await turn('s1', { limited: { resetsAt } })).json()).toEqual({ ok: true })
    expect((await listSessions()).map((session) => session.limit?.resetsAt)).toEqual([resetsAt])
  })
})
