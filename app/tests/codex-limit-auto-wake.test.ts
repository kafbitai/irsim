import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const execFileMock = vi.fn()

vi.mock('node:child_process', () => ({
  execFile: (...args: unknown[]) => execFileMock(...args),
}))

import { POST as claimRoute } from '../src/app/api/comments/claim/route'
import { POST as replyRoute } from '../src/app/api/comments/[id]/reply/route'
import { POST as retryRoute } from '../src/app/api/sessions/[id]/retry/route'
import { DELETE as deleteSessionRoute } from '../src/app/api/sessions/[id]/route'
import {
  claim,
  createComment,
  forgetWake,
  getSessionForWake,
  getWakeError,
  listSessions,
  removeSession,
  reportTurn,
  sendDrafts,
  startWake,
  upsertSession,
} from '../src/lib/comments-store'
import { RESET_GRACE_MS } from '../src/lib/session-limit'
import {
  WAKE_PROMPT,
  cancelResetWake,
  clearAllResetWakes,
  reconcileResetWakes,
  resetReconcileFlagForTests,
  syncResetWake,
  wakeForQueued,
} from '../src/lib/wake-codex'

const CODEX = '01a2a31c-8d85-78f1-bb2b-373c13d6a9de'
const CLAUDE = 'claude-session-1'
const BASE = Date.parse('2026-12-30T12:00:00.000Z')
const MINUTE = 60_000
const DAY = 24 * 60 * 60 * 1000
const MAX_TIMER_MS = 2 ** 31 - 1

type PendingTimer = { id: number; at: number; delay: number; fn: () => void; cleared: boolean }

const succeedCodex = () => {
  execFileMock.mockImplementation((_cmd, _args, _opts, cb) => {
    cb(null, '', '')
  })
}

const failCodex = (message = 'codex: session not found') => {
  execFileMock.mockImplementation((_cmd, _args, _opts, cb) => {
    cb(new Error('Command failed'), '', message)
  })
}

describe('automatic Codex wake when usage limit resets', () => {
  let dir = ''
  let nowMs = BASE
  let nextTimerId = 1
  let timers: PendingTimer[] = []
  const realSetTimeout = globalThis.setTimeout
  const savedData = process.env.IRSIM_DATA_DIR
  let nowSpy: ReturnType<typeof vi.spyOn>
  let setSpy: ReturnType<typeof vi.spyOn>
  let clearSpy: ReturnType<typeof vi.spyOn>

  const flushIo = async (ms = 25) => {
    await new Promise<void>((resolve) => realSetTimeout(resolve, ms))
  }

  const advance = async (ms: number) => {
    const end = nowMs + ms
    while (true) {
      const due = timers
        .filter((t) => !t.cleared && t.at <= end)
        .sort((a, b) => a.at - b.at)[0]
      if (!due) break
      nowMs = due.at
      due.cleared = true
      due.fn()
      await flushIo()
    }
    nowMs = end
    await flushIo()
  }

  beforeEach(async () => {
    nowMs = BASE
    nextTimerId = 1
    timers = []
    nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => nowMs)
    setSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, delay?: number) => {
      const ms = Number(delay ?? 0)
      const timer: PendingTimer = { id: nextTimerId++, at: nowMs + ms, delay: ms, fn, cleared: false }
      timers.push(timer)
      return { id: timer.id, unref: () => {} } as unknown as ReturnType<typeof setTimeout>
    }) as typeof setTimeout)
    clearSpy = vi.spyOn(globalThis, 'clearTimeout').mockImplementation(((handle?: unknown) => {
      const id = (handle as { id?: number } | undefined)?.id
      const entry = timers.find((t) => t.id === id)
      if (entry) entry.cleared = true
    }) as typeof clearTimeout)
    execFileMock.mockReset()
    succeedCodex()
    dir = mkdtempSync(join(tmpdir(), 'canvas-auto-wake-'))
    process.env.IRSIM_DATA_DIR = dir
    await upsertSession({ id: CODEX, label: 'app', cwd: '/work', agent: 'codex' }, nowMs)
  })

  afterEach(() => {
    clearAllResetWakes()
    resetReconcileFlagForTests()
    setSpy.mockRestore()
    clearSpy.mockRestore()
    nowSpy.mockRestore()
    if (savedData === undefined) delete process.env.IRSIM_DATA_DIR
    else process.env.IRSIM_DATA_DIR = savedData
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  const queueComment = async (sessionId = CODEX) => {
    const { id } = await createComment(
      {
        page: 'sales',
        board: 'Cart',
        file: 'design/Cart.html',
        line: 1,
        element: { tag: 'p', path: 'p', text: '' },
        rect: { x: 0, y: 0, width: 1, height: 1 },
        body: 'Make it blue.',
      },
      nowMs,
    )
    await sendDrafts({ sessionId, ids: [id] })
    return id
  }

  it('does not wake before resetsAt + RESET_GRACE_MS and wakes automatically once it passes', async () => {
    const resetsAt = new Date(BASE + 5 * MINUTE).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt } }, nowMs)
    await syncResetWake(CODEX)

    // Still before the grace period ends.
    await advance(5 * MINUTE + RESET_GRACE_MS - 1_000)
    expect(execFileMock).not.toHaveBeenCalled()

    // Crosses resetsAt + RESET_GRACE_MS.
    await advance(1_000)
    expect(execFileMock).toHaveBeenCalledTimes(1)
    expect(execFileMock.mock.calls[0]?.[0]).toBe('codex')
    expect(execFileMock.mock.calls[0]?.[1]).toEqual(['queue', '--thread', CODEX, '--message', WAKE_PROMPT])
  })

  it('does not wake if there is no queued work at resetsAt', async () => {
    const resetsAt = new Date(BASE + 2 * MINUTE).toISOString()
    await reportTurn(CODEX, { limited: { resetsAt } }, nowMs)
    await syncResetWake(CODEX)

    await advance(2 * MINUTE + RESET_GRACE_MS + 1_000)
    expect(execFileMock).not.toHaveBeenCalled()
  })

  it('arms the wake when work arrives while limited, and wakes only once for multiple comments', async () => {
    const resetsAt = new Date(BASE + 3 * MINUTE).toISOString()
    await reportTurn(CODEX, { limited: { resetsAt } }, nowMs)

    await queueComment()
    await wakeForQueued(CODEX)
    await queueComment()
    await wakeForQueued(CODEX)
    expect(execFileMock).not.toHaveBeenCalled()

    await advance(3 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).toHaveBeenCalledTimes(1)
  })

  it('cancels the timer when comments are claimed or the session ends before resetsAt', async () => {
    const resetsAt = new Date(BASE + 4 * MINUTE).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt } }, nowMs)
    await syncResetWake(CODEX)

    // Simulate claim after limit lifted early.
    await reportTurn(CODEX, { replied: true }, BASE + MINUTE)
    await claim(CODEX, BASE + MINUTE)
    cancelResetWake(CODEX)

    await advance(4 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).not.toHaveBeenCalled()

    // SessionEnd before reset.
    const resetsAt2 = new Date(nowMs + 2 * MINUTE).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt: resetsAt2 } }, nowMs)
    await syncResetWake(CODEX)
    await removeSession(CODEX)
    cancelResetWake(CODEX)

    await advance(2 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).not.toHaveBeenCalled()
  })

  it('reschedules cleanly when resetsAt moves later without firing at the old time', async () => {
    const firstReset = new Date(BASE + 2 * MINUTE).toISOString()
    const laterReset = new Date(BASE + 10 * MINUTE).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt: firstReset } }, nowMs)
    await syncResetWake(CODEX)

    await reportTurn(CODEX, { limited: { resetsAt: laterReset } }, BASE + MINUTE)
    await syncResetWake(CODEX)

    await advance(2 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).not.toHaveBeenCalled()

    await advance(8 * MINUTE)
    expect(execFileMock).toHaveBeenCalledTimes(1)
  })

  it('records wake failure without retrying in a loop and lists it for the canvas', async () => {
    failCodex('codex: thread not found')
    const resetsAt = new Date(BASE + 2 * MINUTE).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt } }, nowMs)
    await syncResetWake(CODEX)

    await advance(2 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).toHaveBeenCalledTimes(1)
    expect((await getWakeError(CODEX))?.message).toBe('codex: thread not found')
    expect((await listSessions(nowMs))[0]?.wakeError?.message).toBe('codex: thread not found')

    // No retry storm after waiting longer.
    await advance(30 * MINUTE)
    expect(execFileMock).toHaveBeenCalledTimes(1)
  })

  it('ignores non-Codex sessions', async () => {
    await upsertSession({ id: CLAUDE, label: 'app', cwd: '/work', agent: 'claude-code' }, nowMs)
    const resetsAt = new Date(BASE + 2 * MINUTE).toISOString()
    await queueComment(CLAUDE)
    await reportTurn(CLAUDE, { limited: { resetsAt } }, nowMs)
    await syncResetWake(CLAUDE)

    await advance(2 * MINUTE + RESET_GRACE_MS + MINUTE)
    expect(execFileMock).not.toHaveBeenCalled()
  })

  it('does not overflow setTimeout for a very far-future resetsAt', async () => {
    const farReset = new Date(BASE + 30 * DAY).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt: farReset } }, nowMs)
    await syncResetWake(CODEX)

    // Delay must be clamped to MAX_TIMER_MS (2^31 - 1).
    expect(timers[0]?.delay).toBe(MAX_TIMER_MS)

    // Advance 1 day — must NOT have fired due to 32-bit timer overflow.
    await advance(DAY)
    expect(execFileMock).not.toHaveBeenCalled()

    // Advance past 25 days (beyond MAX_TIMER_MS) — still before day 30.
    await advance(25 * DAY)
    expect(execFileMock).not.toHaveBeenCalled()

    // Refresh lastSeen within IDLE_CODEX_TTL_MS like a still-live Codex session.
    await advance(3 * DAY + 12 * 60 * MINUTE)
    await upsertSession({ id: CODEX, label: 'app', cwd: '/work', agent: 'codex' }, nowMs)
    expect(execFileMock).not.toHaveBeenCalled()

    // Now cross day 30 + RESET_GRACE_MS.
    await advance(12 * 60 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).toHaveBeenCalledTimes(1)
  })

  it('wakes once cleanly when resetsAt is already past the grace period', async () => {
    const pastReset = new Date(BASE - 5 * MINUTE).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt: pastReset } }, nowMs)
    await syncResetWake(CODEX)

    expect(execFileMock).toHaveBeenCalledTimes(1)
    await syncResetWake(CODEX)
    expect(execFileMock).toHaveBeenCalledTimes(1)
  })

  it('does not arm a zombie timer when cancelResetWake races with an in-flight syncResetWake', async () => {
    const resetsAt = new Date(BASE + 5 * MINUTE).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt } }, nowMs)

    // Start syncResetWake and immediately cancel before its file reads complete.
    const syncing = syncResetWake(CODEX)
    cancelResetWake(CODEX)
    await syncing

    await advance(5 * MINUTE + RESET_GRACE_MS + MINUTE)
    expect(execFileMock).not.toHaveBeenCalled()
  })

  it('reconciles persisted limited Codex sessions once per process on restart recovery', async () => {
    resetReconcileFlagForTests()
    const resetsAt = new Date(BASE + 4 * MINUTE).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt } }, nowMs)

    await reconcileResetWakes()
    // Calling a second time is a no-op because the one-time guard is already set.
    clearAllResetWakes()
    await reconcileResetWakes()
    expect(timers.filter((t) => !t.cleared)).toHaveLength(0)

    // Reset guard to verify the first call actually arms the timer and wakes on reset.
    resetReconcileFlagForTests()
    await reconcileResetWakes()
    await advance(4 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).toHaveBeenCalledTimes(1)
  })

  it('reconciles resets that already elapsed past RESET_GRACE_MS during downtime', async () => {
    resetReconcileFlagForTests()
    const resetsAt = new Date(BASE + 2 * MINUTE).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt } }, nowMs)

    // Simulate server downtime extending past resetsAt + RESET_GRACE_MS.
    nowMs = BASE + 2 * MINUTE + RESET_GRACE_MS + 5 * MINUTE
    // listSessions() strips expired limits, which is why reconcileResetWakes() must read raw state.
    expect((await listSessions(nowMs)).find((s) => s.id === CODEX)?.limit).toBeUndefined()

    await reconcileResetWakes()
    expect(execFileMock).toHaveBeenCalledTimes(1)
    expect(execFileMock.mock.calls[0]?.[1]).toEqual(['queue', '--thread', CODEX, '--message', WAKE_PROMPT])
  })

  it('clears stale wokenAt when reportTurn records a new limited turn', async () => {
    await queueComment()
    expect(await startWake(CODEX, nowMs)).toBe(true)
    expect((await getSessionForWake(CODEX, nowMs))?.wokenAt).toBeDefined()

    const shortReset = new Date(nowMs + 2 * MINUTE).toISOString()
    await reportTurn(CODEX, { limited: { resetsAt: shortReset } }, nowMs)
    expect((await getSessionForWake(CODEX, nowMs))?.wokenAt).toBeUndefined()

    // Even before WAKE_TTL_MS has passed since the prior wake, the short new limit wakes on reset.
    await syncResetWake(CODEX)
    await advance(2 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).toHaveBeenCalledTimes(1)
  })

  it('keeps wokenAt when reportTurn records a limited turn whose resetsAt has already passed', async () => {
    await queueComment()
    const pastReset = new Date(nowMs - 5 * MINUTE).toISOString()
    await reportTurn(CODEX, { limited: { resetsAt: pastReset } }, nowMs)
    await syncResetWake(CODEX)
    expect(execFileMock).toHaveBeenCalledTimes(1)
    expect((await getSessionForWake(CODEX, nowMs))?.wokenAt).toBeDefined()

    await reportTurn(CODEX, { limited: { resetsAt: pastReset } }, nowMs)
    expect((await getSessionForWake(CODEX, nowMs))?.wokenAt).toBeDefined()

    await syncResetWake(CODEX)
    expect(execFileMock).toHaveBeenCalledTimes(1)
  })

  it('prevents duplicate wakes across wakeForQueued and manual retry, and clears wakeError on success', async () => {
    failCodex('codex: temporary error')
    const resetsAt = new Date(BASE + 2 * MINUTE).toISOString()
    await queueComment()
    await reportTurn(CODEX, { limited: { resetsAt } }, nowMs)
    await syncResetWake(CODEX)
    await advance(2 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).toHaveBeenCalledTimes(1)
    expect((await getWakeError(CODEX))?.message).toBe('codex: temporary error')

    // Manual retry while a wake is already recorded within WAKE_TTL_MS must not send a duplicate.
    await reportTurn(CODEX, { limited: { resetsAt: new Date(nowMs + 5 * MINUTE).toISOString() } }, nowMs)
    const sessionsFile = join(dir, 'sessions.json')
    const stored = JSON.parse(readFileSync(sessionsFile, 'utf8')) as Array<{ id: string; wokenAt?: string }>
    writeFileSync(
      sessionsFile,
      JSON.stringify(
        stored.map((s) => (s.id === CODEX ? { ...s, wokenAt: new Date(nowMs).toISOString() } : s)),
        null,
        2,
      ),
    )
    const beforeCalls = execFileMock.mock.calls.length
    const dupRes = await retryRoute(new Request('http://x/api', { method: 'POST' }), {
      params: Promise.resolve({ id: CODEX }),
    })
    expect(dupRes.status).toBe(200)
    expect(execFileMock).toHaveBeenCalledTimes(beforeCalls)

    // Seed a persisted wakeError after wokenAt expires, then verify retry clears it on success.
    succeedCodex()
    nowMs += 11 * MINUTE
    await upsertSession({ id: CODEX, label: 'app', cwd: '/work', agent: 'codex' }, nowMs)
    await reportTurn(CODEX, { limited: { resetsAt: new Date(nowMs + 5 * MINUTE).toISOString() } }, nowMs)
    await forgetWake(CODEX, { at: new Date(nowMs).toISOString(), message: 'codex: prior wake failed' })
    expect((await getWakeError(CODEX))?.message).toBe('codex: prior wake failed')

    const okRes = await retryRoute(new Request('http://x/api', { method: 'POST' }), {
      params: Promise.resolve({ id: CODEX }),
    })
    expect(okRes.status).toBe(200)
    expect(execFileMock).toHaveBeenCalledTimes(beforeCalls + 1)
    expect(await getWakeError(CODEX)).toBeUndefined()
  })

  it('cancels pending reset timers on claim, retry, DELETE /api/sessions/[id], and agent reply routes', async () => {
    const arm = async () => {
      const id = await queueComment()
      await reportTurn(CODEX, { limited: { resetsAt: new Date(nowMs + 3 * MINUTE).toISOString() } }, nowMs)
      await syncResetWake(CODEX)
      return id
    }

    // 1. claim route
    await arm()
    await reportTurn(CODEX, { replied: true }, nowMs)
    await claimRoute(
      new Request('http://x/api', { method: 'POST', body: JSON.stringify({ sessionId: CODEX }) }),
    )
    await advance(3 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).not.toHaveBeenCalled()

    // 2. agent reply route
    const commentId = await arm()
    const replyRes = await replyRoute(
      new Request('http://x/api', {
        method: 'POST',
        body: JSON.stringify({ author: 'claude', body: 'Done', session: CODEX }),
      }),
      { params: Promise.resolve({ id: commentId }) },
    )
    expect(replyRes.status).toBe(200)
    await advance(3 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).not.toHaveBeenCalled()

    // 3. DELETE /api/sessions/[id] route
    await arm()
    const delRes = await deleteSessionRoute(new Request('http://x/api', { method: 'DELETE' }), {
      params: Promise.resolve({ id: CODEX }),
    })
    expect(delRes.status).toBe(200)
    await advance(3 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).not.toHaveBeenCalled()

    // 4. retry route cancels the pending reset timer
    await upsertSession({ id: CODEX, label: 'app', cwd: '/work', agent: 'codex' }, nowMs)
    await arm()
    const retryRes = await retryRoute(new Request('http://x/api', { method: 'POST' }), {
      params: Promise.resolve({ id: CODEX }),
    })
    expect(retryRes.status).toBe(200)
    const afterRetry = execFileMock.mock.calls.length
    expect(afterRetry).toBe(1)
    await advance(3 * MINUTE + RESET_GRACE_MS)
    expect(execFileMock).toHaveBeenCalledTimes(afterRetry)
  })
})
