import { describe, expect, it, mock } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { resolveThreadEditing, updatedBoardsForComment } from '../src/canvas/agent-state'
import type { EditingSnapshot } from '../src/lib/editing-store'
import type { Comment } from '../src/canvas/comments/types'

mock.module('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}))

const { ThreadPanel } = await import('../src/canvas/comments/thread-panel')

const now = Date.parse('2026-01-01T10:00:24.000Z')
const startedAt = '2026-01-01T10:00:00.000Z'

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
  replies: [],
  createdAt: '2026-01-01T09:59:00.000Z',
  ...overrides,
})

const editingSnapshot = (overrides: Partial<EditingSnapshot> = {}): EditingSnapshot => ({
  Checkout: [
    {
      sessionId: 's1',
      agent: 'claude-code',
      board: 'Checkout',
      startedAt,
      expiresAt: now + 60_000,
    },
  ],
  ...overrides,
})

const noop = async () => {}

const baseProps = (comments: Comment[]) => ({
  comments,
  numbers: new Map(comments.map((comment, idx) => [comment.id, idx + 1])),
  activeId: null as string | null,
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

describe('resolveThreadEditing', () => {
  it('never guesses editing from a delivered comment alone', () => {
    expect(resolveThreadEditing({ comment: baseComment(), now })).toBeNull()
    expect(resolveThreadEditing({ comment: baseComment(), editing: {}, now })).toBeNull()
  })

  it('returns elapsed editing state when an unexpired report matches the board', () => {
    const state = resolveThreadEditing({
      comment: baseComment(),
      editing: editingSnapshot(),
      now,
    })
    expect(state).toEqual({
      board: 'Checkout',
      agent: 'claude-code',
      extraCount: 0,
      elapsed: '0:24',
    })
  })

  it('ignores expired reports and suppresses editing while server is down', () => {
    expect(
      resolveThreadEditing({
        comment: baseComment(),
        editing: {
          Checkout: [
            {
              sessionId: 's1',
              agent: 'claude-code',
              board: 'Checkout',
              startedAt,
              expiresAt: now - 1,
            },
          ],
        },
        now,
      }),
    ).toBeNull()
    expect(
      resolveThreadEditing({
        comment: baseComment(),
        editing: editingSnapshot(),
        serverDown: true,
        now,
      }),
    ).toBeNull()
  })

  it('combines multiple editing sessions on one board', () => {
    const state = resolveThreadEditing({
      comment: baseComment(),
      editing: {
        Checkout: [
          {
            sessionId: 's1',
            agent: 'claude-code',
            board: 'Checkout',
            startedAt,
            expiresAt: now + 60_000,
          },
          {
            sessionId: 's2',
            agent: 'claude-code',
            board: 'Checkout',
            startedAt: '2026-01-01T10:00:10.000Z',
            expiresAt: now + 60_000,
          },
        ],
      },
      now,
    })
    expect(state?.extraCount).toBe(1)
    expect(state?.elapsed).toBe('0:24')
  })
})

describe('updatedBoardsForComment', () => {
  it('returns only boards named by the comment that are marked updated', () => {
    const comment = baseComment({ prompt: { scope: 'boards', boards: ['Checkout', 'Header'] } })
    const updated = updatedBoardsForComment(comment, new Set(['Header', 'Footer']))
    expect(updated).toEqual(['Header'])
  })
})

describe('ThreadPanel PR 2', () => {
  it('renders editing badge on list row and status line in open thread', () => {
    const comment = baseComment()
    const listHtml = renderToStaticMarkup(
      <ThreadPanel {...baseProps([comment])} editing={editingSnapshot()} now={now} />,
    )
    expect(listHtml).toContain('Editing · 0:24')

    const openHtml = renderToStaticMarkup(
      <ThreadPanel
        {...baseProps([comment])}
        activeId={comment.id}
        editing={editingSnapshot()}
        now={now}
      />,
    )
    expect(openHtml).toContain('Claude Code editing Checkout')
    expect(openHtml).toContain('0:24')
  })

  it('renders Updated boards card in open thread without diff counts', () => {
    const comment = baseComment({
      replies: [{ author: 'claude', body: 'Updated.', at: startedAt, seen: true, agent: 'claude-code' }],
    })
    const html = renderToStaticMarkup(
      <ThreadPanel
        {...baseProps([comment])}
        activeId={comment.id}
        updatedBoards={new Set(['Checkout'])}
        now={now}
      />,
    )
    expect(html).toContain('Updated boards')
    expect(html).toContain('Checkout')
    expect(html).toContain('>Open<')
  })

  it('applies 44px touch target classes on tablet and phone', () => {
    const comment = baseComment()
    const tabletHtml = renderToStaticMarkup(
      <ThreadPanel
        {...baseProps([comment])}
        layoutMode="tablet"
        activeId={comment.id}
        updatedBoards={new Set(['Checkout'])}
        now={now}
      />,
    )
    expect(tabletHtml).toContain('min-h-11')
    expect(tabletHtml).toContain('size-11')
  })
})
