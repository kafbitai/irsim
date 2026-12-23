import { mock } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { codexLimit } from '../../bin/lib/usage-limit.mjs'
import { CommentCard } from '../src/canvas/comments/comment-card'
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
      card(comment({ replies: [{ author: 'claude', body: 'Done', at: '', seen: true }] }), [session({ limit })]),
    ]) {
      expect(html).toContain('Delivered')
      expect(html).not.toContain('usage limit')
    }
  })

  it('shows the limit on the session row only when it is set', () => {
    expect(row(session({ limit }))).toContain('Usage limit, reset time unknown')
    expect(row(session({ limit }), true)).toContain('Usage limit')
    expect(row(session())).not.toContain('Usage limit')
    expect(row(session(), true)).not.toContain('Usage limit')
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
