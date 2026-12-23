import { execFile } from 'node:child_process'

const TIMEOUT_MS = 15_000
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const PROMPT = 'Continue with the irsim design canvas comments and prompts that you have not answered yet.'

/**
 * Starts a turn in an open, idle Codex session. The other harnesses poll for comments, and Codex
 * takes them only in its hooks. `codex queue` stores a prompt, and an idle session reads its queue
 * every 10 seconds. False when this machine has no `codex` with that command or it does not know
 * the session, for example because the session has another CODEX_HOME.
 */
export const wakeCodex = (session: string): Promise<boolean> => {
  if (!SESSION_ID.test(session)) return Promise.resolve(false)
  return new Promise((resolve) => {
    execFile('codex', ['queue', '--thread', session, '--message', PROMPT], { timeout: TIMEOUT_MS }, (error) =>
      resolve(!error),
    )
  })
}
