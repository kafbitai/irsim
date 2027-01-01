import { describe, expect, it } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { CommentCard } from '../src/canvas/comments/comment-card'
import type { Comment } from '../src/canvas/comments/types'
import { MetaText, StatusText } from '../src/ui'

const comment = (extra: Partial<Comment>): Comment => ({
  id: 'c1',
  page: 'home',
  board: 'Checkout',
  file: 'design/Checkout.html',
  line: 10,
  element: { tag: 'button', path: 'div > button', text: 'Pay' },
  rect: { x: 0, y: 0, width: 100, height: 40 },
  body: 'Tighten the spacing',
  images: [],
  status: 'delivered',
  sessionId: 's1',
  batch: null,
  replies: [],
  createdAt: '2026-01-01T10:00:00.000Z',
  ...extra,
})

const card = (one: Comment, props: Partial<Parameters<typeof CommentCard>[0]> = {}) =>
  renderToStaticMarkup(
    <CommentCard
      comment={one}
      number={1}
      active={false}
      onOpen={() => {}}
      onLocate={() => {}}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onResolve={async () => {}}
      onReply={async () => {}}
      {...props}
    />,
  )

const slotClasses = (html: string) =>
  [...html.matchAll(/data-slot="(?:status|meta)-text"[^>]*class="([^"]*)"/g)].map((match) => match[1] ?? '')

describe('status and meta text', () => {
  it('draws the status and the size of a comment without a pill', () => {
    const view = { preset: 'fit', width: 1590, height: 914 } as NonNullable<Comment['view']>
    const html = card(comment({ view }), { viewing: true })
    const classes = slotClasses(html)
    expect(html).toContain('Delivered')
    expect(html).toContain('Viewing at')
    expect(classes).toHaveLength(2)
    for (const one of classes) expect(one).not.toMatch(/\bbg-|\brounded|\bborder/)
  })

  it('uses dim text at full opacity for a resolved thread instead of fading it', () => {
    const resolved = comment({ status: 'resolved' })
    for (const variant of ['row', 'card'] as const) {
      const html = card(resolved, { variant })
      expect(html).not.toContain('opacity-70')
      expect(html).toContain('text-muted-foreground')
      expect(html).not.toMatch(/(?<!hover:)text-foreground/)
      expect(card(comment({}), { variant })).toMatch(/(?<!hover:)text-foreground/)
    }
  })

  it('keeps a failed send in the danger tone', () => {
    const html = renderToStaticMarkup(<StatusText tone="danger">Could not send</StatusText>)
    expect(html).toContain('text-destructive')
  })

  it('hides the icon from a screen reader and keeps the words', () => {
    const html = renderToStaticMarkup(<MetaText icon={<svg />}>2 Queued</MetaText>)
    expect(html).toMatch(/<span aria-hidden="true"[^>]*><svg><\/svg><\/span>2 Queued/)
  })
})
