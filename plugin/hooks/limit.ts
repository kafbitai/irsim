import { api, listenKey } from './api'
import type { Engine } from './api'

/**
 * The plan limit texts of Claude Code, from https://code.claude.com/docs/en/errors.md and from the
 * program itself, which also says `5-hour limit`. `window` is the rate limit window that has the
 * reset time. Spend limits, model limits and used-up credits have none. The fast limit only pauses
 * fast mode, and a rate limit is a throttle, so neither counts.
 */
const LIMIT_TEXTS: { text: RegExp; window?: string; isForModel?: true }[] = [
  { text: /You['’]ve hit your (session|5-hour) limit/i, window: 'five_hour' },
  { text: /You['’]ve hit your weekly limit/i, window: 'seven_day' },
  { text: /You['’]ve (hit|reached) your (Opus|Sonnet|Fable) limit/i, isForModel: true },
  { text: /You['’]ve (hit|reached) your (?!fast limit|rate limit)[^·\n]*(limit|shared budget)\b/i },
  { text: /(spend|usage) limit reached/i },
  { text: /This request exceeds your group['’]s budget/i },
  { text: /Credit balance (is )?too low/i },
  { text: /(You['’]re|Your org(anization)? is|The organization you['’]re using is) out of (extra )?usage/i },
]

type Failure = { error?: unknown; last_assistant_message?: unknown; agent_id?: unknown }

/** The plan limit a StopFailure names, or null for a throttle, an overload or any other error. */
export const planLimitOf = (failure: Failure): { window?: string; isForModel?: true } | null => {
  if (failure.error !== 'rate_limit' && failure.error !== 'billing_error') return null
  const message = failure.last_assistant_message
  if (typeof message !== 'string') return null
  const found = LIMIT_TEXTS.find(({ text }) => text.test(message))
  if (!found) return null
  const { text: _text, ...limit } = found
  return limit
}

async function resetOf($: Engine, window: string | undefined): Promise<string | undefined> {
  if (!window) return undefined
  const usage = await $.session.usage().catch(() => null)
  const resetsAt = usage?.rateLimits.find((one) => one.kind === window)?.resetsAt
  return resetsAt && Date.parse(resetsAt) > Date.now() ? resetsAt : undefined
}

/** What the session looked like when it reached its limit. */
type Blocked = {
  window?: string | undefined
  accountId?: string | undefined
  model?: string | undefined
  /** The window was read at 100 % since the limit, so a lower value means that it was reset. */
  wasFull?: boolean
}

/** After a load the state of the session is not known, so its first answer reports too. */
let mayBeLimited = true
let blocked: Blocked | null = null

/** False when the session does not listen, so nothing was sent. */
async function report($: Engine, body: Record<string, unknown>): Promise<boolean> {
  const sessionId = await $.session.id()
  if (!(await $.store.get(listenKey(sessionId)))) return false
  await api($, `/api/sessions/${encodeURIComponent(sessionId)}/turn`, { method: 'POST', body })
  return true
}

async function accountOf($: Engine): Promise<string | undefined> {
  return (await $.session.identity().catch(() => null))?.accountId
}

export async function reportFailure($: Engine, failure: Failure): Promise<void> {
  if (failure.agent_id !== undefined) return
  const limit = planLimitOf(failure)
  if (!limit) return
  const resetsAt = await resetOf($, limit.window)
  mayBeLimited = true
  blocked = {
    window: limit.window,
    accountId: await accountOf($),
    model: limit.isForModel ? await $.session.model().catch(() => undefined) : undefined,
  }
  await report($, { limited: resetsAt ? { resetsAt } : {} }).catch(() => undefined)
}

export async function reportAnswer($: Engine): Promise<void> {
  await reportWorking($, { finished: true })
}

/** The agent did something that needs its model, so it is not at its limit. */
export async function reportWorking($: Engine, body: { finished?: true } = {}): Promise<void> {
  if (!mayBeLimited && !body.finished) return
  const isSent = await report($, { replied: true, ...body }).catch(() => false)
  if (!isSent) return
  mayBeLimited = false
  blocked = null
}

/**
 * Lifts the limit of an idle session that may work again before the reset time: another account
 * signed in, another model after a limit of one model, or a window that was full and is not now.
 * Every read is local and free.
 */
export async function checkRecovery($: Engine): Promise<void> {
  if (blocked === null) return
  const { window, accountId, model } = blocked
  const account = accountId && (await accountOf($))
  const current = model && (await $.session.model().catch(() => undefined))
  if ((account && account !== accountId) || (current && current !== model) || (await isWindowOpen($, window))) {
    if (await report($, { tried: true }).catch(() => false)) blocked = null
  }
}

async function isWindowOpen($: Engine, window: string | undefined): Promise<boolean> {
  const limit = blocked
  if (!window || limit === null) return false
  const usage = await $.session.usage().catch(() => null)
  const percent = usage?.rateLimits.find((one) => one.kind === window)?.percentUsed
  if (percent === undefined) return false
  if (percent >= 100) limit.wasFull = true
  return limit.wasFull === true && percent < 100
}
