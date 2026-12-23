import { api, listenKey } from './api'
import type { Engine } from './api'

/**
 * The plan limit texts of Claude Code, from https://code.claude.com/docs/en/errors.md and from the
 * program itself, which also says `5-hour limit`. `window` is the rate limit window that has the
 * reset time. Spend limits, model limits and used-up credits have none. The fast limit only pauses
 * fast mode, and a rate limit is a throttle, so neither counts.
 */
const LIMIT_TEXTS: { text: RegExp; window?: string }[] = [
  { text: /You['’]ve hit your (session|5-hour) limit/i, window: 'five_hour' },
  { text: /You['’]ve hit your weekly limit/i, window: 'seven_day' },
  { text: /You['’]ve (hit|reached) your (?!fast limit|rate limit)[^·\n]*(limit|shared budget)\b/i },
  { text: /(spend|usage) limit reached/i },
  { text: /This request exceeds your group['’]s budget/i },
  { text: /Credit balance (is )?too low/i },
  { text: /(You['’]re|Your org(anization)? is|The organization you['’]re using is) out of (extra )?usage/i },
]

type Failure = { error?: unknown; last_assistant_message?: unknown; agent_id?: unknown }

/** The plan limit a StopFailure names, or null for a throttle, an overload or any other error. */
export const planLimitOf = (failure: Failure): { window?: string } | null => {
  if (failure.error !== 'rate_limit' && failure.error !== 'billing_error') return null
  const message = failure.last_assistant_message
  if (typeof message !== 'string') return null
  const found = LIMIT_TEXTS.find(({ text }) => text.test(message))
  return found ? (found.window ? { window: found.window } : {}) : null
}

async function resetOf($: Engine, window: string | undefined): Promise<string | undefined> {
  if (!window) return undefined
  const usage = await $.session.usage().catch(() => null)
  const resetsAt = usage?.rateLimits.find((one) => one.kind === window)?.resetsAt
  return resetsAt && Date.parse(resetsAt) > Date.now() ? resetsAt : undefined
}

async function report($: Engine, body: Record<string, unknown>): Promise<void> {
  const sessionId = await $.session.id()
  if (!(await $.store.get(listenKey(sessionId)))) return
  await api($, `/api/sessions/${encodeURIComponent(sessionId)}/turn`, { method: 'POST', body })
}

export async function reportFailure($: Engine, failure: Failure): Promise<void> {
  if (failure.agent_id !== undefined) return
  const limit = planLimitOf(failure)
  if (!limit) return
  const resetsAt = await resetOf($, limit.window)
  await report($, { limited: resetsAt ? { resetsAt } : {} }).catch(() => undefined)
}

export async function reportAnswer($: Engine): Promise<void> {
  await report($, { replied: true, finished: true }).catch(() => undefined)
}
