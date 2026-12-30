import { execFile } from 'node:child_process'
import {
  WAKE_TTL_MS,
  clearWakeError,
  forgetWake,
  getSessionForWake,
  hasQueuedWork,
  listSessions,
  startWake,
} from './comments-store'
import { RESET_GRACE_MS, isLimitActive } from './session-limit'

const TIMEOUT_MS = 15_000
const MAX_TIMER_MS = 2 ** 31 - 1
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const RETRY_PROMPT = 'Continue with the irsim design canvas comments and prompts that you have not answered yet.'
/** The prompt hook in `bin/lib/bridge.mjs` knows this text, and drops the prompt when nothing is queued any more. */
export const WAKE_PROMPT = 'Take the new irsim design canvas comments and prompts.'

export type WakeResult = { ok: true } | { ok: false; error: string }

type ScheduledWake = {
  targetMs: number
  gen: number
  timer: ReturnType<typeof setTimeout>
}

type WakeState = {
  scheduled: Map<string, ScheduledWake>
  generations: Map<string, number>
  reconciled: boolean
}

const holder = globalThis as typeof globalThis & { __canvasCodexWakeState?: WakeState }
const wakeState = (holder.__canvasCodexWakeState ??= {
  scheduled: new Map<string, ScheduledWake>(),
  generations: new Map<string, number>(),
  reconciled: false,
})

const scheduledWakes = wakeState.scheduled
const generations = wakeState.generations

const bumpGeneration = (session: string): number => {
  const next = (generations.get(session) ?? 0) + 1
  generations.set(session, next)
  return next
}

const isCurrentGeneration = (session: string, gen: number): boolean =>
  (generations.get(session) ?? 0) === gen

const resetTargetMs = (resetsAt: string): number | null => {
  const parsed = Date.parse(resetsAt)
  return Number.isFinite(parsed) ? parsed + RESET_GRACE_MS : null
}

const clearTimerOnly = (session: string): void => {
  const existing = scheduledWakes.get(session)
  if (!existing) return
  clearTimeout(existing.timer)
  scheduledWakes.delete(session)
}

/** Cancels any pending automatic wake timer for a Codex session and invalidates in-flight syncs. */
export const cancelResetWake = (session: string): void => {
  bumpGeneration(session)
  clearTimerOnly(session)
}

/** Cancels all pending automatic Codex wake timers (for clean shutdown and tests). */
export const clearAllResetWakes = (): void => {
  for (const session of scheduledWakes.keys()) bumpGeneration(session)
  for (const { timer } of scheduledWakes.values()) clearTimeout(timer)
  scheduledWakes.clear()
  generations.clear()
}

/** Resets the one-time reconciliation guard (for tests only). */
export const resetReconcileFlagForTests = (): void => {
  wakeState.reconciled = false
}

/**
 * Starts a turn in an open, idle Codex session and returns structured failure details when it
 * fails (for example when `codex` is missing, times out, or does not know the session).
 */
export const runWakeCodex = (session: string, prompt = RETRY_PROMPT): Promise<WakeResult> => {
  if (!SESSION_ID.test(session)) return Promise.resolve({ ok: false, error: 'Invalid Codex session id' })
  return new Promise((resolve) => {
    execFile(
      'codex',
      ['queue', '--thread', session, '--message', prompt],
      { timeout: TIMEOUT_MS },
      (error, _stdout, stderr) => {
        if (!error) return resolve({ ok: true })
        const detail = stderr.trim() || error.message || 'codex queue failed'
        resolve({ ok: false, error: detail.slice(0, 500) })
      },
    )
  })
}

/**
 * Starts a turn in an open, idle Codex session. The other harnesses poll for comments, and Codex
 * takes them only in its hooks. `codex queue` stores a prompt, and an idle session reads its queue
 * every 10 seconds. False when this machine has no `codex` with that command or it does not know
 * the session, for example because the session has another CODEX_HOME.
 */
export const wakeCodex = async (session: string, prompt = RETRY_PROMPT): Promise<boolean> =>
  (await runWakeCodex(session, prompt)).ok

const runAndRecordWake = async (session: string, prompt = WAKE_PROMPT): Promise<WakeResult> => {
  const result = await runWakeCodex(session, prompt)
  if (result.ok) await clearWakeError(session)
  else await forgetWake(session, { at: new Date(Date.now()).toISOString(), message: result.error })
  return result
}

const wakeOnce = async (session: string, now = Date.now()): Promise<boolean> => {
  cancelResetWake(session)
  if (!(await startWake(session, now))) return false
  return (await runAndRecordWake(session, WAKE_PROMPT)).ok
}

const scheduleResetTimer = (session: string, targetMs: number, expectedGen: number): void => {
  if (!isCurrentGeneration(session, expectedGen)) return
  const existing = scheduledWakes.get(session)
  if (existing && existing.targetMs === targetMs) {
    existing.gen = expectedGen
    return
  }
  clearTimerOnly(session)
  const delay = Math.max(targetMs - Date.now(), 0)
  const wait = Math.min(delay, MAX_TIMER_MS)
  const timer = setTimeout(() => {
    void onResetTimer(session, targetMs)
  }, wait)
  timer.unref?.()
  scheduledWakes.set(session, { targetMs, gen: expectedGen, timer })
}

const onResetTimer = async (session: string, targetMs: number): Promise<void> => {
  const current = scheduledWakes.get(session)
  if (!current || current.targetMs !== targetMs) return
  const gen = current.gen
  scheduledWakes.delete(session)
  if (!isCurrentGeneration(session, gen)) return
  try {
    const now = Date.now()
    if (now < targetMs) {
      // Far-future reset times (> MAX_TIMER_MS) are waited out in safe chunks.
      scheduleResetTimer(session, targetMs, gen)
      return
    }
    const known = await getSessionForWake(session, now)
    if (!isCurrentGeneration(session, gen)) return
    if (!known || known.agent !== 'codex') return
    if (isLimitActive(known.limit, now)) {
      const nextTarget = known.limit.resetsAt ? resetTargetMs(known.limit.resetsAt) : null
      if (nextTarget !== null) scheduleResetTimer(session, nextTarget, gen)
      return
    }
    if (known.wokenAt !== undefined && now - Date.parse(known.wokenAt) < WAKE_TTL_MS) return
    const queued = await hasQueuedWork(session)
    if (!isCurrentGeneration(session, gen) || !queued) return
    await wakeOnce(session, now)
  } catch {
    /* leave queued work for the next explicit prompt or retry */
  }
}

/**
 * Reconciles a session's automatic reset wake timer with its stored limit and queued work:
 * arms or reschedules when a limited Codex session has a reset time and queued work, cancels
 * when not needed, and attempts one wake if the reset window has already passed.
 */
export const syncResetWake = async (session: string): Promise<void> => {
  const gen = bumpGeneration(session)
  try {
    const now = Date.now()
    const known = await getSessionForWake(session, now)
    if (!isCurrentGeneration(session, gen)) return
    if (!known || known.agent !== 'codex') {
      clearTimerOnly(session)
      return
    }
    if (isLimitActive(known.limit, now)) {
      const targetMs = known.limit.resetsAt ? resetTargetMs(known.limit.resetsAt) : null
      if (targetMs === null) {
        clearTimerOnly(session)
        return
      }
      const queued = await hasQueuedWork(session)
      if (!isCurrentGeneration(session, gen)) return
      if (!queued) {
        clearTimerOnly(session)
        return
      }
      scheduleResetTimer(session, targetMs, gen)
      return
    }
    clearTimerOnly(session)
    if (known.wokenAt !== undefined && now - Date.parse(known.wokenAt) < WAKE_TTL_MS) return
    const queued = await hasQueuedWork(session)
    if (!isCurrentGeneration(session, gen) || !queued) return
    await wakeOnce(session, now)
  } catch {
    /* what was queued still goes with the next prompt */
  }
}

/**
 * One-time-per-process restart recovery: scans live Codex sessions with a stored `limit.resetsAt`
 * and re-arms their automatic wake timers (or triggers a single wake if already elapsed).
 */
export const reconcileResetWakes = async (): Promise<void> => {
  if (wakeState.reconciled) return
  wakeState.reconciled = true
  try {
    const sessions = await listSessions()
    const targets = sessions.filter((session) => session.agent === 'codex' && session.limit?.resetsAt)
    await Promise.all(targets.map((session) => syncResetWake(session.id)))
  } catch {
    /* retry on next process boot; manual retry and new queued work still arm timers */
  }
}

/** Call after something was queued for a session. Does nothing for the harnesses that poll. */
export const wakeForQueued = async (session: string | null): Promise<void> => {
  try {
    if (!session) return
    if (await startWake(session)) {
      cancelResetWake(session)
      await runAndRecordWake(session, WAKE_PROMPT)
      return
    }
    await syncResetWake(session)
  } catch {
    /* what was queued still goes with the next prompt */
  }
}
