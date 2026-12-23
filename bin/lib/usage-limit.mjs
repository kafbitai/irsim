/**
 * The plan limit texts of Codex, from UsageLimitReachedError, QuotaExceeded and
 * APISpendLimitExceeded in codex-rs/protocol/src/error.rs. No real PostModelRequest payload has
 * confirmed that the hook passes them unchanged.
 */
const CODEX_LIMIT_TEXTS = [
  /^You[’']ve hit your usage limit\b/,
  /^Your workspace is out of credits\./,
  /^You hit your spend cap set\b/,
  /^Quota exceeded\. Check your plan and billing details\./,
  /^Your API (key|project|organization) has reached its spend limit\./,
]

/** `3:45 PM` on the same day, `Dec 25th, 2026 3:45 PM` on another, in local time. */
const RESET = /try again at (?:([A-Z][a-z]{2}) (\d{1,2})(?:st|nd|rd|th), (\d{4}) )?(\d{1,2}:\d{2} [AP]M)\.$/i

const resetOf = (error, now) => {
  const match = error.match(RESET)
  if (!match) return undefined
  const [, month, day, year, time] = match
  const date = month
    ? `${month} ${day}, ${year}`
    : new Date(now).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const at = Date.parse(`${date} ${time}`)
  // The text has no seconds, so the current minute still counts as ahead.
  return Number.isNaN(at) || at + 60_000 <= now ? undefined : new Date(at).toISOString()
}

/** The limit a Codex PostModelRequest payload reports, or null for every other outcome. */
export const codexLimit = (payload, now = Date.now()) => {
  if (payload?.status !== 'failed' || typeof payload.error !== 'string') return null
  const error = payload.error.trim()
  if (!CODEX_LIMIT_TEXTS.some((text) => text.test(error))) return null
  const resetsAt = resetOf(error, now)
  return resetsAt ? { resetsAt } : {}
}
