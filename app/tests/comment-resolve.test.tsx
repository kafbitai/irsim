import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReplySplit } from '../src/canvas/comments/comment-actions'
import { isReadyToResolve } from '../src/canvas/comments/model'
import type { Reply } from '../src/canvas/comments/types'

const reply = (author: Reply['author'], seen = true): Reply => ({
  author,
  body: 'text',
  at: '2026-01-01T00:00:00.000Z',
  seen,
})

describe('isReadyToResolve', () => {
  it('is false while a comment is queued or delivered without an agent reply', () => {
    expect(isReadyToResolve({ status: 'draft', replies: [] })).toBe(false)
    expect(isReadyToResolve({ status: 'queued', replies: [] })).toBe(false)
    expect(isReadyToResolve({ status: 'delivered', replies: [] })).toBe(false)
    expect(isReadyToResolve({ status: 'resolved', replies: [reply('claude')] })).toBe(false)
  })

  it('is false when the user replied last and the agent is still working', () => {
    expect(
      isReadyToResolve({
        status: 'delivered',
        replies: [reply('claude'), reply('user', false)],
      }),
    ).toBe(false)
    expect(
      isReadyToResolve({
        status: 'delivered',
        replies: [reply('claude'), reply('user', true)],
      }),
    ).toBe(false)
  })

  it('is true when the thread is delivered and the agent replied last', () => {
    expect(
      isReadyToResolve({
        status: 'delivered',
        replies: [reply('claude')],
      }),
    ).toBe(true)
    expect(
      isReadyToResolve({
        status: 'delivered',
        replies: [reply('claude'), reply('user'), reply('claude')],
      }),
    ).toBe(true)
  })
})

describe('ReplySplit', () => {
  const baseProps = {
    replyDisabled: false,
    busy: false,
    onReply: () => {},
    canBuild: true,
    onApproveAndBuild: () => {},
    onResolve: () => {},
  }

  it('shows the inline Resolve button when ready to resolve', () => {
    const html = renderToStaticMarkup(<ReplySplit {...baseProps} showResolve />)
    expect(html).toContain('aria-label="Resolve"')
    expect(html).toContain('aria-label="More actions"')
  })

  it('hides the inline Resolve button when not ready to resolve while keeping the dropdown trigger', () => {
    const html = renderToStaticMarkup(<ReplySplit {...baseProps} showResolve={false} />)
    expect(html).not.toContain('aria-label="Resolve"')
    expect(html).toContain('aria-label="More actions"')
  })
})
