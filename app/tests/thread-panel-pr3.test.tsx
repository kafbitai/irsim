import { describe, expect, it, mock } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { activityForComment, formatStepDuration } from '../src/canvas/agent-state'
import type { ActivitySnapshot } from '../src/lib/activity-store'
import type { Comment, Session } from '../src/canvas/comments/types'

mock.module('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}))

const { ThreadPanel } = await import('../src/canvas/comments/thread-panel')

const nowIso = '2026-01-01T10:00:24.000Z'

const claudeSession: Session = {
  id: 's1',
  label: 'Claude Code',
  cwd: '/home/me/project',
  lastSeen: nowIso,
  title: 'Claude Code',
  agent: 'claude-code',
}

const codexSession: Session = {
  id: 's2',
  label: 'Codex',
  cwd: '/home/me/project',
  lastSeen: nowIso,
  title: 'Codex',
  agent: 'codex',
}

const baseComment = (overrides: Partial<Comment> = {}): Comment => ({
  id: 'c1',
  page: 'canvas-app',
  board: 'Checkout',
  file: 'design/Checkout.html',
  line: 10,
  element: { tag: 'button', path: 'div > button', text: 'Pay' },
  rect: { x: 0, y: 0, width: 100, height: 40 },
  body: 'Align the Pay button with the total.',
  images: [],
  status: 'delivered',
  sessionId: 's1',
  batch: null,
  replies: [{ author: 'claude', body: 'Updated.', at: nowIso, seen: true, agent: 'claude-code' }],
  createdAt: '2026-01-01T09:59:00.000Z',
  ...overrides,
})

const activity: ActivitySnapshot = {
  s1: [
    {
      turnId: 't1',
      sessionId: 's1',
      startedAt: '2026-01-01T10:00:00.000Z',
      updatedAt: nowIso,
      steps: [
        { kind: 'edit', label: 'Checkout', board: 'Checkout', durationMs: 8000, added: 14, removed: 3, at: nowIso },
        { kind: 'check', label: 'Ran check', durationMs: 3000, at: nowIso },
      ],
    },
  ],
  s2: [
    {
      turnId: 't1',
      sessionId: 's2',
      startedAt: '2026-01-01T10:00:00.000Z',
      updatedAt: nowIso,
      steps: [{ kind: 'check', label: 'Ran check', durationMs: 2000, at: nowIso }],
    },
  ],
}

const noop = async () => {}

const baseProps = (comments: Comment[]) => ({
  comments,
  numbers: new Map(comments.map((comment, idx) => [comment.id, idx + 1])),
  activeId: comments[0]?.id ?? null,
  error: null,
  onClose: () => {},
  onLocate: () => {},
  onEdit: noop,
  onDelete: noop,
  onResolve: noop,
  onReply: noop,
  onSend: noop,
  onOpen: () => {},
  onBack: () => {},
  embedded: true,
})

describe('formatStepDuration', () => {
  it('formats milliseconds, seconds, and minutes cleanly', () => {
    expect(formatStepDuration(420)).toBe('420ms')
    expect(formatStepDuration(3200)).toBe('3s')
    expect(formatStepDuration(72_000)).toBe('1m 12s')
  })
})

describe('activityForComment', () => {
  it('returns steps and board diff counts for Claude Code', () => {
    const summary = activityForComment({
      comment: baseComment(),
      sessions: [claudeSession],
      activity,
    })
    expect(summary?.steps.length).toBe(2)
    expect(summary?.totalDurationMs).toBe(11_000)
    expect(summary?.boardDiffs.Checkout).toEqual({ added: 14, removed: 3 })
  })

  it('returns null for non-Claude-Code agents', () => {
    const summary = activityForComment({
      comment: baseComment({ sessionId: 's2' }),
      sessions: [codexSession],
      activity,
    })
    expect(summary).toBeNull()
  })
})

describe('ThreadPanel PR 3', () => {
  it('renders folded step summary and diff counts on Updated boards', () => {
    const html = renderToStaticMarkup(
      <ThreadPanel
        {...baseProps([baseComment()])}
        activity={activity}
        updatedBoards={new Set(['Checkout'])}
      />,
    )
    expect(html).toContain('aria-label="Agent steps"')
    expect(html).toContain('2 steps · 11s')
    expect(html).toContain('+14')
    expect(html).toContain('-3')
  })

  it('omits step rows when no activity exists', () => {
    const html = renderToStaticMarkup(
      <ThreadPanel {...baseProps([baseComment()])} updatedBoards={new Set(['Checkout'])} />,
    )
    expect(html).not.toContain('aria-label="Agent steps"')
  })
})
