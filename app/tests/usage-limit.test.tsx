import { mock } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { antigravityLimit, codexLimit, failureLimit } from '../../bin/lib/usage-limit.mjs'
import { CommentCard } from '../src/canvas/comments/comment-card'
import { commentTryText } from '../src/canvas/comments/limit'
import { endedLimits, recoveryText } from '../src/canvas/comments/recovery'
import { SessionRow } from '../src/canvas/comments/session-row'
import type { Comment, Session } from '../src/canvas/comments/types'

const now = new Date(2026, 0, 5, 12, 0).getTime()
const failed = (error: string) => codexLimit({ status: 'failed', error }, now)

describe('codexLimit', () => {
  it('reads the reset time of a plan limit', () => {
    expect(failed('You’ve hit your usage limit. Try again at 3:45 PM.')).toEqual({
      resetsAt: new Date(2026, 0, 5, 15, 45).toISOString(),
    })
    expect(
      failed('You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Jan 8th, 2026 9:05 AM.'),
    ).toEqual({ resetsAt: new Date(2026, 0, 8, 9, 5).toISOString() })
  })

  it('reports a limit without a reset time for spend limits and used-up credits', () => {
    for (const error of [
      'You’ve hit your usage limit. Try again later.',
      'Your workspace is out of credits. Add credits to continue.',
      'You hit your spend cap set in your workspace. Increase your spend cap to continue.',
      'Quota exceeded. Check your plan and billing details.',
      'Your API project has reached its spend limit.',
    ])
      expect(failed(error)).toEqual({})
  })

  it('reports nothing for a throttle, an overload, an unknown error or a request that worked', () => {
    for (const error of [
      'Selected model is at capacity. Please try a different model.',
      'We’re currently experiencing high demand, which may cause temporary errors.',
      'exceeded retry limit, last status: 429 Too Many Requests',
      'Rate limit reached. Please try again in 2s.',
      'stream disconnected before completion',
      '',
    ])
      expect(failed(error)).toBeNull()
    expect(codexLimit({ status: 'failed', error: null }, now)).toBeNull()
    expect(codexLimit({ status: 'completed', error: 'You’ve hit your usage limit.' }, now)).toBeNull()
  })
})

describe('failureLimit', () => {
  const inMinutes = (minutes: number) => ({ resetsAt: new Date(now + minutes * 60_000).toISOString() })

  it('reads the OpenCode error types of a used-up plan', () => {
    for (const type of ['chatgpt-limit', 'chatgpt-workspace-limit', 'free-limit', 'go-limit', 'budget-limit', 'quota'])
      expect(failureLimit({ type: `provider.${type}` }, now)).toEqual({})
    const credit = 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing.'
    expect(failureLimit({ type: 'provider.invalid-request', message: credit }, now)).toEqual({})
    expect(failureLimit({ type: 'provider.go-limit', retryAfterMs: 90 * 60_000 }, now)).toEqual(inMinutes(90))
    expect(failureLimit({ type: 'provider.go-limit', retryAfterMs: 30_000 }, now)).toEqual({})
  })

  it('reads the Pi texts of a used-up plan', () => {
    for (const [message, limit] of [
      ['You have hit your ChatGPT usage limit (plus). Try again in ~90 min.', inMinutes(90)],
      ["429 You've reached your monthly Google AI Ultra allowance in third-party apps. Resets in 3d 4h.", inMinutes(4560)],
      ['429 Monthly Google AI Ultra allowance reached (resets in 2h 5m). Use a Gemini API key until then.', inMinutes(125)],
      ['429 {"type":"error","error":{"type":"GoUsageLimitError"}}', {}],
      ['429 {"error":{"code":"1308","message":"Usage limit reached"}}', {}],
      ['429 {"error":{"code":"insufficient_quota"}}', {}],
      ['400 {"error":{"message":"Your credit balance is too low to access the Anthropic API."}}', {}],
      ['402 {"error":{"message":"Insufficient credits. Add more to continue.","code":402}}', {}],
      ['429 {"type":"error","error":{"type":"BudgetLimitError"}}', {}],
    ] as const)
      expect(failureLimit({ message }, now)).toEqual(limit)
  })

  it('reports nothing for a throttle, an overload or an unknown error', () => {
    for (const failure of [
      { type: 'provider.rate-limit', retryAfterMs: 60 * 60_000 },
      { type: 'provider.go-active' },
      { type: 'provider.go-access' },
      { type: 'unknown' },
      { type: 'provider.rate-limit', message: 'insufficient_quota' },
      {},
      { message: 'You have hit your ChatGPT usage limit (plus).' },
      { message: '429 Quota exceeded for metric generate_requests_per_minute' },
      { message: '429 {"error":{"code":"13080"}}' },
      { message: '529 overloaded_error' },
      { message: '' },
    ])
      expect(failureLimit(failure, now)).toBeNull()
  })
})

describe('antigravityLimit', () => {
  const stopped = (error: unknown, terminationReason = 'ERROR') => antigravityLimit({ terminationReason, error })

  it('reads the hard quota texts only', () => {
    expect(stopped('Individual quota reached.')).toEqual({})
    expect(stopped('You have exhausted your quota on this model.')).toEqual({})
    const quota = 'You exceeded your current quota, please check your plan and billing details.'
    expect(stopped(`${quota} quotaId: GenerateRequestsPerDayPerProjectPerModel-FreeTier`)).toEqual({})
    for (const error of [
      quota,
      `${quota} quotaId: GenerateRequestsPerMinutePerProjectPerModel-FreeTier. Please retry in 38.3s.`,
    ])
      expect(stopped(error)).toBeNull()
    for (const error of ['MODEL_CAPACITY_EXHAUSTED', '429 RESOURCE_EXHAUSTED', '', undefined]) {
      expect(stopped(error)).toBeNull()
    }
    expect(stopped('Individual quota reached.', 'USER_CANCELED')).toBeNull()
  })
})

const limit = { at: new Date().toISOString(), comments: ['c_1'] }
const session = (extra: Partial<Session> = {}): Session => ({
  id: 's1',
  label: 'app',
  cwd: '/work',
  lastSeen: '',
  title: 'Checkout',
  branch: 'feat/checkout',
  ...extra,
})
const comment = (extra: Partial<Comment> = {}): Comment => ({
  id: 'c_1',
  page: 'sales',
  board: 'Leads',
  file: 'design/Leads.html',
  line: 1,
  element: { tag: 'p', path: 'p', text: '' },
  rect: { x: 0, y: 0, width: 1, height: 1 },
  body: 'Text',
  images: [],
  status: 'delivered',
  sessionId: 's1',
  batch: null,
  replies: [],
  createdAt: '',
  ...extra,
})

const nothing = async () => {}
const card = (one: Comment, sessions: Session[]) =>
  renderToStaticMarkup(
    <CommentCard
      comment={one}
      number={1}
      active={false}
      onLocate={() => {}}
      onEdit={nothing}
      onDelete={nothing}
      onResolve={nothing}
      onReply={nothing}
      sessions={sessions}
    />,
  )
const row = (one: Session, compact = false) =>
  renderToStaticMarkup(
    <SessionRow sessions={[one]} loaded sessionId="s1" onPick={() => {}} compact={compact} />,
  )

describe('the usage limit on the canvas', () => {
  it('shows a comment of the failed turn as queued, with the reason', () => {
    const html = card(comment(), [session({ limit })])
    expect(html).toContain('Queued')
    expect(html).toContain('It reached its usage limit.')
    expect(html).not.toContain('Delivered')
  })

  it('leaves a comment as it is without a limit, or when the agent dealt with it', () => {
    for (const html of [
      card(comment(), [session()]),
      card(comment({ id: 'c_2' }), [session({ limit })]),
    ]) {
      expect(html).toContain('Delivered')
      expect(html).not.toContain('usage limit')
    }
    const answered = card(comment({ replies: [{ author: 'claude', body: 'Done', at: '', seen: true }] }), [session({ limit })])
    expect(answered).toContain('Answered')
    expect(answered).not.toContain('usage limit')
  })

  it('shows the limit on the session row only when it is set', () => {
    expect(row(session({ limit }))).toContain('Usage limit, reset time unknown')
    expect(row(session({ limit }), true)).toContain('Usage limit')
    expect(row(session())).not.toContain('Usage limit')
    expect(row(session(), true)).not.toContain('Usage limit')
  })

  it('shows listening without a leading dot when no branch is set', () => {
    const withoutBranch = row(session({ branch: undefined }))
    expect(withoutBranch).toContain('>listening<')
    expect(withoutBranch).not.toContain('>· listening<')
    expect(row(session({ branch: 'main' }))).toContain('>· listening<')
  })

  it('shows the limit under the composer only when it is set', async () => {
    let live = session({ limit })
    mock.module('../src/canvas/comments/use-session', () => ({
      useSession: () => ({ sessions: [live], loaded: true, sessionId: 's1', pick: () => {} }),
    }))
    const { AgentComposer } = await import('../src/canvas/composer')
    const html = () => renderToStaticMarkup(<AgentComposer page="sales" scope={{ kind: 'none' }} />)
    expect(html()).toContain('Usage limit reached.')
    live = session()
    expect(html()).not.toContain('Usage limit reached.')
  })
})

describe('the message when a limit ends', () => {
  const limited = (extra: Partial<Session> = {}, queued = 1) =>
    session({ agent: 'claude-code', limit: { ...limit, queued }, ...extra })
  /** The messages of a tab that reads these polls in order, `every` ms apart. */
  const messages = (polls: Session[][], every = 5000) => {
    let shown: Parameters<typeof endedLimits>[0] = new Map()
    return polls.map((sessions, index) => {
      const next = endedLimits(shown, sessions, now + index * every)
      shown = next.shown
      return recoveryText(next.ended)
    })
  }
  const free = session({ agent: 'claude-code' })

  it('shows once per recovery and names the agent', () => {
    const sending = 'Claude Code works again. Sending its queued comments.'
    expect(messages([[limited()], [free], [free], [free]])).toEqual([null, null, sending, null])
    expect(messages([[limited({}, 0)], [free], [free]]).at(-1)).toBe('Claude Code works again.')
  })

  it('shows again after a second limit', () => {
    const polls = [[limited()], [free], [free], [limited()], [free], [free]]
    expect(messages(polls).filter(Boolean)).toHaveLength(2)
  })

  it('stays silent on load, for a session that never had a limit, and when the try fails again', () => {
    expect(messages([[], [free], [free]])).toEqual([null, null, null])
    expect(messages([[limited()], [free], [limited()], [limited()]])).toEqual([null, null, null, null])
  })

  it('waits when a slow server answers several polls at once', () => {
    expect(messages([[limited()], [free], [free], [free]], 100)).toEqual([null, null, null, null])
  })

  it('stays silent when a limited session ends', () => {
    expect(messages([[limited()], [], [], [free], [free]])).toEqual([null, null, null, null, null])
  })

  it('waits after Try now until the agent has answered', () => {
    const tried = session({ agent: 'claude-code', tried: { by: 'agent', comments: [] } })
    expect(messages([[limited()], [tried], [tried], [tried]]).filter(Boolean)).toEqual([])
    expect(messages([[limited()], [tried], [tried], [free], [free]]).at(-1)).toContain('works again')
    expect(messages([[limited()], [tried], [limited()], [limited()]]).filter(Boolean)).toEqual([])
  })

  it('puts agents that recover together in one message', () => {
    const other = { id: 's2', agent: 'opencode' as const }
    expect(messages([[limited(), limited(other)], [free, session(other)], [free, session(other)]]).at(-1)).toBe(
      'Claude Code and OpenCode work again. Sending their queued comments.',
    )
  })

  it('says that an idle Codex needs a prompt after its reset time', () => {
    const codex = (resetsAt: number) =>
      limited({ agent: 'codex', limit: { ...limit, queued: 1, resetsAt: new Date(resetsAt).toISOString() } })
    expect(messages([[codex(now - 60_000)], [], []]).at(-1)).toBe(
      'The usage limit of Codex has reset. Your next prompt there delivers its queued comments.',
    )
    const idle = session({ agent: 'codex' })
    expect(messages([[codex(now - 60_000)], [idle], [idle]]).at(-1)).toContain('has reset')
    expect(messages([[codex(now + 60_000)], [], []])).toEqual([null, null, null])
  })
})

describe('the note after Try now', () => {
  const tried = (by: 'agent' | 'prompt', agent: Session['agent']) => [
    session({ agent, tried: { by, comments: ['c_1'] } }),
  ]
  const queued = comment({ id: 'c_2', status: 'queued' })
  const held = comment({ status: 'delivered', replies: [] })

  it('sends the user to Codex only when Codex was not woken', () => {
    expect(commentTryText(queued, tried('agent', 'codex'))).toBe('Trying the agent again.')
    expect(commentTryText(held, tried('agent', 'codex'))).toBe('Trying the agent again.')
    expect(commentTryText(queued, tried('prompt', 'codex'))).toBe('This comment goes with your next prompt in Codex.')
  })

  it('says that a comment the agent already has is not sent again', () => {
    expect(commentTryText(held, tried('agent', 'claude-code'))).toContain('already has this comment')
    expect(commentTryText(held, tried('prompt', 'codex'))).toContain('already has this comment')
    expect(commentTryText({ ...held, id: 'c_9' }, tried('agent', 'claude-code'))).toBeNull()
    expect(commentTryText(queued, [session()])).toBeNull()
  })

  it('calls a prompt from the composer a prompt', () => {
    const prompt = { scope: 'page' as const }
    expect(commentTryText({ ...queued, prompt }, tried('prompt', 'codex'))).toBe(
      'This prompt goes with your next message in Codex.',
    )
    expect(commentTryText({ ...held, prompt }, tried('agent', 'claude-code'))).toContain('already has this prompt')
  })
})
