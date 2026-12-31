import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CommentCard } from '../src/canvas/comments/comment-card'
import type { Comment, Session } from '../src/canvas/comments/types'

const CODEX_ID = '01a2a31c-8d85-78f1-bb2b-373c13d6a9de'
const noop = async () => {}

const codexSession = (overrides: Partial<Session> = {}): Session => ({
  id: CODEX_ID,
  label: 'app',
  title: 'app',
  cwd: '/work',
  agent: 'codex',
  lastSeen: '2026-12-30T12:00:00.000Z',
  ...overrides,
})

const makeComment = (overrides: Partial<Comment> = {}): Comment => ({
  id: 'c1',
  page: 'canvas-app',
  board: 'Dialog.html',
  file: 'design/Dialog.html',
  line: 31,
  element: { tag: 'p', path: 'div.dialog > p.message', text: 'Delete this item?' },
  rect: { x: 0, y: 0, width: 100, height: 24 },
  body: 'Name the reservation that will be removed.',
  images: [],
  status: 'queued',
  sessionId: CODEX_ID,
  batch: null,
  createdAt: '2026-12-30T12:00:00.000Z',
  replies: [],
  ...overrides,
})

const renderCard = (comment: Comment, sessions: Session[]) =>
  renderToStaticMarkup(
    <CommentCard
      comment={comment}
      number={1}
      active={false}
      onOpen={() => {}}
      onLocate={() => {}}
      onEdit={noop}
      onDelete={noop}
      onResolve={noop}
      onReply={noop}
      sessions={sessions}
    />,
  )

describe('CommentCard failed wake note', () => {
  it('shows the amber wake-failed note on a queued Codex comment with wakeError', () => {
    const html = renderCard(makeComment(), [
      codexSession({ wakeError: { at: '2026-12-30T12:01:00.000Z', message: 'codex: thread not found' } }),
    ])
    expect(html).toContain('Could not wake Codex automatically')
    expect(html).toContain('Your comment is still queued. Send a prompt in Codex to pick it up, or try waking it again.')
    expect(html).toContain('codex: thread not found')
    expect(html).toContain('Try again')
  })

  it('escapes wakeError.message as plain text', () => {
    const html = renderCard(makeComment(), [
      codexSession({ wakeError: { at: '2026-12-30T12:01:00.000Z', message: '<script>alert(1)</script>' } }),
    ])
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('stays hidden when wakeError is absent or the comment is delivered or answered', () => {
    const withError = [codexSession({ wakeError: { at: '2026-12-30T12:01:00.000Z', message: 'codex: failed' } })]
    expect(renderCard(makeComment(), [codexSession()])).not.toContain('Could not wake Codex automatically')
    expect(renderCard(makeComment({ status: 'delivered' }), withError)).not.toContain(
      'Could not wake Codex automatically',
    )
    expect(
      renderCard(
        makeComment({
          status: 'delivered',
          replies: [{ author: 'claude', agent: 'codex', body: 'Done.', at: '2026-12-30T12:02:00.000Z', seen: true }],
        }),
        withError,
      ),
    ).not.toContain('Could not wake Codex automatically')
  })

  it('does not show the wake-failed note when the active usage-limit box is shown', () => {
    const html = renderCard(makeComment(), [
      codexSession({
        limit: { at: '2026-12-30T12:00:00.000Z', comments: [], queued: 1 },
        wakeError: { at: '2026-12-30T12:01:00.000Z', message: 'codex: old error' },
      }),
    ])
    expect(html).toContain('Try now')
    expect(html).not.toContain('Could not wake Codex automatically')
  })

  it('does not show the wake-failed note for non-codex sessions', () => {
    const html = renderCard(makeComment(), [
      codexSession({
        agent: 'claude-code',
        wakeError: { at: '2026-12-30T12:01:00.000Z', message: 'should not show' },
      }),
    ])
    expect(html).not.toContain('Could not wake Codex automatically')
    expect(html).not.toContain('should not show')
  })
})
