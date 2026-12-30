import { execFile } from 'node:child_process'
import {
  clearWakeError,
  forgetWake,
  getSessionForWake,
  hasQueuedWork,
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
  timer: ReturnType<typeof setTimeout>
}

const holder = globalThis as typeof globalThis & { __canvasCodexResetWakes?: Map<string, ScheduledWake> }
const scheduledWakes = (holder.__canvasCodexResetWakes ??= new Map<string, ScheduledWake>())

const resetTargetMs = (resetsAt: string): number | null => {
  const parsed = Date.parse(resetsAt)
  return Number.isFinite(parsed) ? parsed + RESET_GRACE_MS : null
}

/** Cancels any pending automatic wake timer for a Codex session. */
export const cancelResetWake = (session: string): void => {
  const existing = scheduledWakes.get(session)
  if (!existing) return
  clearTimeout(existing.timer)
  scheduledWakes.delete(session)
}

/** Cancels all pending automatic Codex wake timers (for clean shutdown and tests). */
export const clearAllResetWakes = (): void => {
  for (const { timer } of scheduledWakes.values()) clearTimeout(timer)
  scheduledWakes.clear()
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

const wakeOnce = async (session: string, now = Date.now()): Promise<boolean> => {
  if (!(await startWake(session, now))) return false
  const result = await runWakeCodex(session, WAKE_PROMPT)
  if (result.ok) {
    await clearWakeError(session)
    return true
  }
  await forgetWake(session, { at: new Date(Date.now()).toISOString(), message: result.error })
  return false
}

const scheduleResetTimer = (session: string, targetMs: number): void => {
  const existing = scheduledWakes.get(session)
  if (existing && existing.targetMs === targetMs) return
  cancelResetWake(session)
  const delay = Math.max(targetMs - Date.now(), 0)
  const wait = Math.min(delay, MAX_TIMER_MS)
  const timer = setTimeout(() => {
    void onResetTimer(session, targetMs)
  }, wait)
  timer.unref?.()
  scheduledWakes.set(session, { targetMs, timer })
}

const onResetTimer = async (session: string, targetMs: number): Promise<void> => {
  const current = scheduledWakes.get(session)
  if (current?.targetMs === targetMs) scheduledWakes.delete(session)
  try {
    const now = Date.now()
    if (now < targetMs) {
      // Far-future reset times (> MAX_TIMER_MS) are waited out in safe chunks.
      scheduleResetTimer(session, targetMs)
      return
    }
    const known = await getSessionForWake(session, now)
    if (!known || known.agent !== 'codex') return
    if (isLimitActive(known.limit, now)) {
      const nextTarget = known.limit.resetsAt ? resetTargetMs(known.limit.resetsAt) : null
      if (nextTarget !== null) scheduleResetTimer(session, nextTarget)
      return
    }
    if (!(await hasQueuedWork(session))) return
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
  try {
    const now = Date.now()
    const known = await getSessionForWake(session, now)
    if (!known || known.agent !== 'codex') {
      cancelResetWake(session)
      return
    }
    if (isLimitActive(known.limit, now)) {
      const targetMs = known.limit.resetsAt ? resetTargetMs(known.limit.resetsAt) : null
      if (targetMs === null || !(await hasQueuedWork(session))) {
        cancelResetWake(session)
        return
      }
      scheduleResetTimer(session, targetMs)
      return
    }
    cancelResetWake(session)
    if (!(await hasQueuedWork(session))) return
    await wakeOnce(session, now)
  } catch {
    /* what was queued still goes with the next prompt */
  }
}

/** Call after something was queued for a session. Does nothing for the harnesses that poll. */
export const wakeForQueued = async (session: string | null): Promise<void> => {
  try {
    if (!session) return
    if (await startWake(session)) {
      const result = await runWakeCodex(session, WAKE_PROMPT)
      if (result.ok) await clearWakeError(session)
      else await forgetWake(session, { at: new Date(Date.now()).toISOString(), message: result.error })
      return
    }
    await syncResetWake(session)
  } catch {
    /* what was queued still goes with the next prompt */
  }
}
