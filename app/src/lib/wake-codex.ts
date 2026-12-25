import { execFile } from 'node:child_process'
import { forgetWake, startWake } from './comments-store'

const TIMEOUT_MS = 15_000
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const RETRY_PROMPT = 'Continue with the irsim design canvas comments and prompts that you have not answered yet.'
/** The prompt hook in `bin/lib/bridge.mjs` knows this text, and drops the prompt when nothing is queued any more. */
export const WAKE_PROMPT = 'Take the new irsim design canvas comments and prompts.'

/**
 * Starts a turn in an open, idle Codex session. The other harnesses poll for comments, and Codex
 * takes them only in its hooks. `codex queue` stores a prompt, and an idle session reads its queue
 * every 10 seconds. False when this machine has no `codex` with that command or it does not know
 * the session, for example because the session has another CODEX_HOME.
 */
export const wakeCodex = (session: string, prompt = RETRY_PROMPT): Promise<boolean> => {
  if (!SESSION_ID.test(session)) return Promise.resolve(false)
  return new Promise((resolve) => {
    execFile('codex', ['queue', '--thread', session, '--message', prompt], { timeout: TIMEOUT_MS }, (error) =>
      resolve(!error),
    )
  })
}

/** Call after something was queued for a session. Does nothing for the harnesses that poll. */
export const wakeForQueued = async (session: string | null): Promise<void> => {
  try {
    if (!session || !(await startWake(session))) return
    if (!(await wakeCodex(session, WAKE_PROMPT))) await forgetWake(session)
  } catch {
    /* what was queued still goes with the next prompt */
  }
}
