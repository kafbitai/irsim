import { describe, expect, it, mock, vi } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

mock.module('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}))

const { ThreadPanel } = await import('../src/canvas/comments/thread-panel')
const { SendFooter } = await import('../src/canvas/comments/send-footer')
import type { Comment } from '../src/canvas/comments/types'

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
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
})

const noop = async () => {}

const basePanelProps = (comments: Comment[]) => ({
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
  onBack: vi.fn(),
  embedded: true,
})

describe('ThreadPanel PR 1', () => {
  it('renders open-thread back navigation and collapsible pinned request', () => {
    const comment = baseComment()
    const html = renderToStaticMarkup(
      <ThreadPanel {...basePanelProps([comment])} activeId={comment.id} />,
    )
    expect(html).toContain('>Threads<')
    expect(html).toContain('Pin #1')
    expect(html).toContain('aria-label="Collapse request"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('Align the Pay button with the total.')
  })

  it('shows waiting badge on list rows with waiting questions', () => {
    const comment = baseComment({
      replies: [
        {
          author: 'claude',
          body: '2 questions',
          at: '2026-01-01T00:01:00.000Z',
          seen: true,
          questions: {
            status: 'waiting',
            questions: [{ id: 'q1', prompt: 'Style?', options: [] }],
          },
        },
      ],
    })
    const html = renderToStaticMarkup(<ThreadPanel {...basePanelProps([comment])} />)
    expect(html).toContain('>Waiting<')
    expect(html).toContain('Checkout')
  })

  it('places Resolved before the footer on phone and after the footer on desktop', () => {
    const resolved = baseComment({ id: 'r1', status: 'resolved' })
    const phoneHtml = renderToStaticMarkup(
      <ThreadPanel
        {...basePanelProps([resolved])}
        layoutMode="phone"
        composer={<div>composer</div>}
      />,
    )
    expect(phoneHtml.indexOf('aria-label="Resolved"')).toBeLessThan(phoneHtml.indexOf('<footer'))
    expect(phoneHtml).not.toContain('Sends to')

    const desktopHtml = renderToStaticMarkup(
      <ThreadPanel
        {...basePanelProps([resolved])}
        layoutMode="desktop"
        composer={<div>composer</div>}
      />,
    )
    expect(desktopHtml.indexOf('aria-label="Resolved"')).toBeGreaterThan(desktopHtml.indexOf('<footer'))
    expect(desktopHtml).toContain('Sends to')
  })

  it('shows the calm empty state when there are no threads', () => {
    const html = renderToStaticMarkup(<ThreadPanel {...basePanelProps([])} />)
    expect(html).toContain('No threads yet')
    expect(html).toContain('Press C and click an element on a board to comment')
  })
})

describe('SendFooter', () => {
  it('hides the separate Sends to row when hideSession is true', () => {
    const html = renderToStaticMarkup(
      <SendFooter
        sessions={[]}
        loaded
        sessionId={null}
        hideSession
        composer={<div>box</div>}
        onPick={() => {}}
      />,
    )
    expect(html).not.toContain('Sends to')
    expect(html).toContain('box')
  })

  it('stacks the Sends to label above a full-width SessionRow for disconnected and connected states', () => {
    const disconnectedHtml = renderToStaticMarkup(
      <SendFooter
        sessions={[]}
        loaded
        sessionId={null}
        composer={<div>box</div>}
        onPick={() => {}}
      />,
    )
    expect(disconnectedHtml).toContain('flex-col gap-1')
    expect(disconnectedHtml).toContain('Sends to')
    expect(disconnectedHtml).toContain('No agent session listening')
    expect(disconnectedHtml).toContain('text-foreground')
    expect(disconnectedHtml).toContain('py-2')

    const connectedHtml = renderToStaticMarkup(
      <SendFooter
        sessions={[
          { id: 's1', agent: 'claude-code', title: 'Main session', branch: 'main', limit: undefined },
          { id: 's2', agent: 'codex', title: 'Other session', branch: 'feat', limit: undefined },
        ]}
        loaded
        sessionId="s1"
        composer={<div>box</div>}
        onPick={() => {}}
      />,
    )
    expect(connectedHtml).toContain('flex-col gap-1')
    expect(connectedHtml).toContain('Main session')
    expect(connectedHtml).toContain('>2<')
  })
})
