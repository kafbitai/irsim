import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  claim,
  createComment,
  isSessionLive,
  listSessions,
  removeSession,
  reportTurn,
  sendDrafts,
  startWake,
  upsertSession,
} from '../src/lib/comments-store'
import { wakeForQueued } from '../src/lib/wake-codex'

const CODEX = '01a2a31c-8d85-78f1-bb2b-373c13d6a9de'
const MINUTE = 60_000

describe('wake Codex for what is queued', () => {
  let dir: string
  const saved = { data: process.env.IRSIM_DATA_DIR, path: process.env.PATH }

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'canvas-wake-'))
    process.env.IRSIM_DATA_DIR = dir
    writeFileSync(join(dir, 'log'), '')
    await upsertSession({ id: CODEX, label: 'app', cwd: '/work', agent: 'codex' })
  })
  afterEach(() => {
    if (saved.data === undefined) delete process.env.IRSIM_DATA_DIR
    else process.env.IRSIM_DATA_DIR = saved.data
    process.env.PATH = saved.path
    rmSync(dir, { recursive: true, force: true })
  })

  /** A fake `codex` that logs its arguments and exits with `code`. */
  const installCodex = (code: number) => {
    const bin = join(dir, 'codex')
    writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$1 $2 $3" >> '${join(dir, 'log')}'\nexit ${code}\n`)
    chmodSync(bin, 0o755)
    process.env.PATH = `${dir}:/usr/bin:/bin`
  }
  const wakes = () => readFileSync(join(dir, 'log'), 'utf8').split('\n').filter(Boolean)
  const send = async () => {
    const { id } = await createComment({
      page: 'sales',
      board: 'Cart',
      file: 'design/Cart.html',
      line: 1,
      element: { tag: 'p', path: 'p', text: '' },
      rect: { x: 0, y: 0, width: 1, height: 1 },
      body: 'Make it blue.',
    })
    await sendDrafts({ sessionId: CODEX, ids: [id] })
    return id
  }

  it('wakes once for several comments, which one claim takes, and again for the next one', async () => {
    installCodex(0)
    const ids = [await send(), await send()]
    await wakeForQueued(CODEX)
    await wakeForQueued(CODEX)
    expect(wakes()).toEqual([`queue --thread ${CODEX}`])
    expect((await claim(CODEX)).comments.map((one) => one.id).sort()).toEqual(ids.sort())
    expect((await claim(CODEX)).count).toBe(0)
    await wakeForQueued(CODEX)
    expect(wakes()).toHaveLength(2)
  })

  it('keeps the wake over a hook that registers the session, and gives a lost one up', async () => {
    const now = Date.now()
    expect(await startWake(CODEX, now)).toBe(true)
    await upsertSession({ id: CODEX, label: 'app', cwd: '/work', agent: 'codex' }, now)
    expect(await startWake(CODEX, now + MINUTE)).toBe(false)
    expect(await startWake(CODEX, now + 11 * MINUTE)).toBe(true)
    expect(Object.keys((await listSessions(now))[0] ?? {})).not.toContain('wokenAt')
  })

  it('tries again after a wake that failed', async () => {
    installCodex(1)
    await wakeForQueued(CODEX)
    await wakeForQueued(CODEX)
    expect(wakes()).toHaveLength(2)
  })

  it('does not wake another harness, an agent at its limit, or a session that ended', async () => {
    await upsertSession({ id: 's1', label: 'app', cwd: '/work', agent: 'claude-code' })
    expect(await startWake('s1')).toBe(false)
    await reportTurn(CODEX, { limited: {} })
    expect(await startWake(CODEX)).toBe(false)
    await reportTurn(CODEX, { replied: true })
    expect(await startWake(CODEX)).toBe(true)
    await removeSession(CODEX)
    expect(await startWake(CODEX)).toBe(false)
  })

  it('keeps an idle Codex listed, and no other harness', async () => {
    await upsertSession({ id: 's1', label: 'app', cwd: '/work', agent: 'claude-code' })
    const later = Date.now() + 60 * MINUTE
    expect((await listSessions(later)).map((one) => one.id)).toEqual([CODEX])
    expect(await isSessionLive(CODEX, later + 24 * 60 * MINUTE)).toBe(false)
  })
})
