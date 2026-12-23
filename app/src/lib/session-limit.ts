import type { SessionLimit, SessionTry } from './comments-types'

/** Harnesses print the reset time to the minute, so a claim waits until that minute is over. */
export const RESET_GRACE_MS = 60_000

/** How long a limited session that sends no heartbeat stays listed. */
export const LIMITED_TTL_MS = 24 * 60 * 60 * 1000

/** `tried` is set when the limit was lifted to try again, see `SessionTry`. */
export type StoredLimit = SessionLimit & { tried?: SessionTry['by'] | undefined }

/** With a reset time the limit ends there. Without one it lasts until a turn succeeds. */
export const isLimitKnown = (limit: StoredLimit | undefined, now: number): limit is StoredLimit =>
  limit !== undefined &&
  (limit.resetsAt === undefined || now < Date.parse(limit.resetsAt) + RESET_GRACE_MS)

/** Holds back every claim. A limit that was lifted to try again does not. */
export const isLimitActive = (limit: StoredLimit | undefined, now: number): limit is StoredLimit =>
  isLimitKnown(limit, now) && limit.tried === undefined
