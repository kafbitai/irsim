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

/**
 * The session error types of OpenCode for a plan, quota or budget that is used up, from
 * packages/core/src/session/to-session-error.ts. `provider.rate-limit` is a throttle, and
 * `provider.go-active` and `provider.go-access` ask for another model or a subscription.
 */
const OPENCODE_LIMIT_TYPES = new Set([
  'provider.chatgpt-limit',
  'provider.chatgpt-workspace-limit',
  'provider.free-limit',
  'provider.go-limit',
  'provider.budget-limit',
  'provider.model-budget-limit',
  'provider.quota',
])

/** A shorter wait is a default retry delay of the provider, not the reset of a plan. */
const MIN_RESET_MS = 5 * 60_000

/** Anthropic sends used-up credits as an invalid request, so no error type tells them. */
const ANTHROPIC_CREDIT_TEXT = /credit balance is too low to access the Anthropic API/i

/** The limit in the `error` of an OpenCode `session.execution.failed` event, or null. */
const openCodeLimit = (error, now) => {
  if (!OPENCODE_LIMIT_TYPES.has(error.type)) return ANTHROPIC_CREDIT_TEXT.test(error.message ?? '') ? {} : null
  const wait = error.retryAfterMs
  return Number.isFinite(wait) && wait >= MIN_RESET_MS ? { resetsAt: new Date(now + wait).toISOString() } : {}
}

/**
 * The plan limit texts of Pi, from the errors its retry.js never retries. Left out on purpose:
 * `quota exceeded` (Google also sends it for a limit per minute), `billing` and `available
 * balance` (too broad), and a model that the plan does not include.
 */
const PI_LIMIT_TEXTS = [
  ANTHROPIC_CREDIT_TEXT,
  /Insufficient credits/i,
  /BudgetLimitError/,
  /GoUsageLimitError/,
  /FreeUsageLimitError/,
  /Monthly usage limit reached/i,
  /insufficient_quota/,
  /out of budget/i,
  /subscription_sharing_(workplace_individual_)?usage_limit_exceeded/,
  /"code"\s*:\s*"?1308(?![0-9])/,
  /reached (your monthly|today's) .*?(allowance|limit)/i,
  /Monthly Google AI Ultra allowance reached/i,
  // Pi writes this text for every 429 of ChatGPT. Only a used-up plan has the reset time.
  /^You have hit your ChatGPT usage limit\b.* Try again in ~\d+ min\./,
]

const minutesOf = (error) => {
  const chatgpt = error.match(/Try again in ~(\d+) min\./)
  if (chatgpt) return Number(chatgpt[1])
  const [, days = 0, hours = 0, minutes = 0] =
    error.match(/\bresets in (?=\d)(?:(\d+)d ?)?(?:(\d+)h ?)?(?:(\d+)m)?/i) ?? []
  return Number(days) * 1440 + Number(hours) * 60 + Number(minutes)
}

/** The limit in the `errorMessage` of a Pi assistant message, or null. */
const piLimit = (error, now) => {
  if (typeof error !== 'string' || !PI_LIMIT_TEXTS.some((text) => text.test(error))) return null
  const minutes = minutesOf(error)
  return minutes > 0 ? { resetsAt: new Date(now + minutes * 60_000).toISOString() } : {}
}

/** The limit in a failure that an OpenCode (with a `type`) or Pi connector passes on, or null. */
export const failureLimit = (failure, now = Date.now()) =>
  typeof failure?.type === 'string' ? openCodeLimit(failure, now) : piLimit(failure?.message, now)

/**
 * The hard quota texts in the Antigravity CLI. A run of agy 1.6.2 against a fake API confirmed that
 * its Stop hook passes them.
 */
const ANTIGRAVITY_LIMIT_TEXTS = [
  /\b(individual|third-party) quota reached\b/i,
  /You have exhausted your quota on this model/i,
  /Your organization['’]s prepaid balance is insufficient/i,
  // The Gemini API sends the first sentence for a limit per minute too. Only the quota id tells them apart.
  /You exceeded your current quota[^]*PerDay/,
]

/** The limit an Antigravity Stop payload reports, or null. The payload has no reset time. */
export const antigravityLimit = (payload) =>
  payload?.terminationReason === 'ERROR' &&
  typeof payload.error === 'string' &&
  ANTIGRAVITY_LIMIT_TEXTS.some((text) => text.test(payload.error))
    ? {}
    : null
