import type { SessionLimit } from './comments-types'

/** Harnesses print the reset time to the minute, so a claim waits until that minute is over. */
export const RESET_GRACE_MS = 60_000

/** How long a limited session that sends no heartbeat stays listed. */
export const LIMITED_TTL_MS = 24 * 60 * 60 * 1000

/** With a reset time the limit ends there. Without one it lasts until a turn succeeds. */
export const isLimitActive = (limit: SessionLimit | undefined, now: number): limit is SessionLimit =>
  limit !== undefined &&
  (limit.resetsAt === undefined || now < Date.parse(limit.resetsAt) + RESET_GRACE_MS)
