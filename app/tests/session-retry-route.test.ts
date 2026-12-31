import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { POST } from '../src/app/api/sessions/[id]/retry/route'
import { listSessions, reportTurn, upsertSession } from '../src/lib/comments-store'
import type { Session } from '../src/lib/comments-types'

const CODEX = '01a2a31c-8d85-78f1-bb2b-373c13d6a9de'
const retry = (id: string) =>
  POST(new Request('http://x/api', { method: 'POST' }), { params: Promise.resolve({ id }) })

describe('session retry route', () => {
  let dir: string
  const saved = { data: process.env.IRSIM_DATA_DIR, path: process.env.PATH }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'canvas-retry-route-'))
    process.env.IRSIM_DATA_DIR = dir
  })
  afterEach(() => {
    if (saved.data === undefined) delete process.env.IRSIM_DATA_DIR
    else process.env.IRSIM_DATA_DIR = saved.data
    process.env.PATH = saved.path
    rmSync(dir, { recursive: true, force: true })
  })

  const log = () => join(dir, 'codex.log')
  /** A fake `codex` that logs its arguments and exits with `code`. */
  const installCodex = (code: number) => {
    const bin = join(dir, 'codex')
    writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$1 $2 $3" >> '${log()}'\nexit ${code}\n`)
    chmodSync(bin, 0o755)
    process.env.PATH = `${dir}:/usr/bin:/bin`
  }
  const limited = async (id: string, agent: Session['agent']) => {
    await upsertSession({ id, label: 'app', cwd: '/work', agent })
    await reportTurn(id, { limited: {} })
  }
  const triedBy = async () => (await listSessions())[0]?.tried?.by

  it('starts a turn in Codex', async () => {
    installCodex(0)
    await limited(CODEX, 'codex')
    expect((await retry(CODEX)).status).toBe(200)
    expect(readFileSync(log(), 'utf8').trim()).toBe(`queue --thread ${CODEX}`)
    expect(await triedBy()).toBe('agent')
  })

  it('waits for a prompt when Codex cannot be woken', async () => {
    installCodex(1)
    await limited(CODEX, 'codex')
    await retry(CODEX)
    expect(await triedBy()).toBe('prompt')
  })

  it('tries Codex again from the failed wake note, when no limit is listed any more', async () => {
    installCodex(1)
    await limited(CODEX, 'codex')
    await retry(CODEX)
    expect((await listSessions())[0]?.wakeError).toBeDefined()

    installCodex(0)
    await retry(CODEX)
    expect(readFileSync(log(), 'utf8').trim().split('\n')).toHaveLength(2)
    expect((await listSessions())[0]?.wakeError).toBeUndefined()
  })

  it('runs no codex for another harness, a session without a limit, or an id that is not a session id', async () => {
    installCodex(0)
    await limited('s1', 'claude-code')
    await retry('s1')
    expect(await triedBy()).toBe('agent')
    await retry('s1')
    await limited('--remote=ws://x', 'codex')
    await retry('--remote=ws://x')
    expect((await retry('missing')).status).toBe(404)
    expect(existsSync(log())).toBe(false)
  })
})
