import { describe, expect, test } from 'bun:test'
import type { Comment } from '../src/lib/comments-types'
import {
  askScope,
  canGenerate,
  canSend,
  composerScopeFor,
  isAlreadyDeliveredError,
  isQueuedPrompt,
  promptNames,
  queuedPromptsOf,
  recentPromptsOf,
  scopeNames,
} from '../src/canvas/composer-model'

describe('composer scope', () => {
  test('the chip names what the prompt is about', () => {
    expect(scopeNames({ kind: 'page', title: 'Checkout' })).toEqual({ kind: 'page', names: ['Checkout'] })
    expect(
      scopeNames({ kind: 'boards', names: ['a', 'b'], titles: ['المخزون', 'الشركة'] }),
    ).toEqual({ kind: 'board', names: ['المخزون', 'الشركة'] })
  })

  test('a sent prompt shows current titles and keeps the name of a board or section that is gone', () => {
    const titles = {
      page: 'Checkout',
      board: (name: string) => ({ Cart: 'Shopping cart' })[name],
      section: () => undefined,
    }
    expect(promptNames({ scope: 'page' }, titles)).toEqual({ kind: 'page', names: ['Checkout'] })
    expect(promptNames({ scope: 'boards', boards: ['Cart', 'Gone'] }, titles)).toEqual({
      kind: 'board',
      names: ['Shopping cart', 'Gone'],
    })
    expect(promptNames({ scope: 'section', section: 'pay' }, titles)).toEqual({
      kind: 'section',
      names: ['pay'],
    })
  })

  test('maps to the ask scope', () => {
    expect(askScope({ kind: 'none' })).toEqual({ scope: 'page' })
    expect(askScope({ kind: 'page', title: 'T' })).toEqual({ scope: 'page' })
    expect(askScope({ kind: 'board', name: 'dialog', title: 'D' })).toEqual({
      scope: 'board',
      board: 'dialog',
    })
    expect(askScope({ kind: 'boards', names: ['a', 'b'], titles: ['A', 'B'] })).toEqual({
      scope: 'boards',
      boards: ['a', 'b'],
    })
    expect(askScope({ kind: 'section', id: 's1', title: 'F' })).toEqual({
      scope: 'section',
      section: 's1',
    })
  })

  test('picks section scope over boards or board when a whole section is selected', () => {
    expect(
      composerScopeFor({
        pageTitle: 'Components',
        titleOf: (name) => `T ${name}`,
        selectedNames: ['Badge', 'Tabs'],
        section: { id: 'reports', title: 'Reports' },
      }),
    ).toEqual({ kind: 'section', id: 'reports', title: 'Reports' })
    expect(
      composerScopeFor({
        pageTitle: 'Components',
        titleOf: (name) => `T ${name}`,
        selectedNames: ['Card'],
        board: { name: 'Card', title: 'Profile card' },
        section: { id: 'details', title: 'Details' },
      }),
    ).toEqual({ kind: 'section', id: 'details', title: 'Details' })
    expect(
      composerScopeFor({
        pageTitle: 'Components',
        titleOf: (name) => `T ${name}`,
        selectedNames: ['Badge', 'Tabs'],
      }),
    ).toEqual({ kind: 'boards', names: ['Badge', 'Tabs'], titles: ['T Badge', 'T Tabs'] })
    expect(
      composerScopeFor({
        pageTitle: 'Components',
        titleOf: (name) => `T ${name}`,
        selectedNames: ['Card'],
        board: { name: 'Card', title: 'Profile card' },
      }),
    ).toEqual({ kind: 'board', name: 'Card', title: 'Profile card' })
    expect(
      composerScopeFor({
        pageTitle: 'Components',
        titleOf: (name) => `T ${name}`,
        selectedNames: [],
      }),
    ).toEqual({ kind: 'page', title: 'Components' })
  })
})

describe('composer send state', () => {
  const ready = { text: 'hi', sessionId: 's', uploading: 0, pending: false }

  test('sends with text and a session', () => {
    expect(canSend(ready)).toBe(true)
  })

  test('blocks on empty text, no session, uploads or a pending send', () => {
    expect(canSend({ ...ready, text: '  ' })).toBe(false)
    expect(canSend({ ...ready, sessionId: null })).toBe(false)
    expect(canSend({ ...ready, uploading: 1 })).toBe(false)
    expect(canSend({ ...ready, pending: true })).toBe(false)
  })

  test('generate needs a session and a preset', () => {
    expect(canGenerate({ sessionId: 's', presets: 2, pending: false })).toBe(true)
    expect(canGenerate({ sessionId: null, presets: 2, pending: false })).toBe(false)
    expect(canGenerate({ sessionId: 's', presets: 0, pending: false })).toBe(false)
  })
})

describe('queued and recent prompts', () => {
  const makeComment = (overrides: Partial<Comment> & Pick<Comment, 'id' | 'body' | 'createdAt'>): Comment => ({
    page: 'p1',
    board: '',
    file: '',
    line: 0,
    element: { tag: 'page', path: '', text: '' },
    rect: { x: 0, y: 0, width: 0, height: 0 },
    images: [],
    status: 'delivered',
    sessionId: 's1',
    batch: null,
    replies: [],
    prompt: { scope: 'page' },
    ...overrides,
  })

  test('selects queued prompts for the active page in creation order', () => {
    const comments = [
      makeComment({ id: 'p2', body: 'Second', status: 'queued', createdAt: '2026-12-31T10:02:00Z' }),
      makeComment({ id: 'p1', body: 'First', status: 'queued', createdAt: '2026-12-31T10:01:00Z' }),
      makeComment({ id: 'other', page: 'p2', body: 'Other page', status: 'queued', createdAt: '2026-12-31T10:00:00Z' }),
      makeComment({ id: 'replied', body: 'Replied', status: 'queued', createdAt: '2026-12-31T10:03:00Z', replies: [{ author: 'claude', body: 'Working', at: '2026-12-31T10:03:10Z', seen: true }] }),
      makeComment({ id: 'pin', body: 'Pin comment', status: 'queued', prompt: undefined, createdAt: '2026-12-31T10:00:30Z' }),
    ]
    expect(isQueuedPrompt(comments[0]!)).toBe(true)
    expect(isQueuedPrompt(comments[3]!)).toBe(false)
    expect(isQueuedPrompt(comments[4]!)).toBe(false)
    expect(queuedPromptsOf(comments, 'p1').map((one) => one.id)).toEqual(['p1', 'p2'])
  })

  test('returns recent sent prompts newest first and deduplicated', () => {
    const comments = [
      makeComment({ id: 'old', body: 'Alpha', status: 'delivered', createdAt: '2026-12-31T10:00:00Z' }),
      makeComment({ id: 'mid', body: 'Beta', status: 'resolved', createdAt: '2026-12-31T10:01:00Z' }),
      makeComment({ id: 'dup', body: ' Alpha ', status: 'delivered', createdAt: '2026-12-31T10:02:00Z' }),
      makeComment({ id: 'queued', body: 'Queued item', status: 'queued', createdAt: '2026-12-31T10:03:00Z' }),
      makeComment({ id: 'pin', body: 'Pin note', status: 'delivered', prompt: undefined, createdAt: '2026-12-31T10:04:00Z' }),
    ]
    expect(recentPromptsOf(comments, 5).map((one) => one.id)).toEqual(['dup', 'mid'])
  })

  test('detects already delivered error text', () => {
    expect(isAlreadyDeliveredError('This prompt was already delivered to the agent.')).toBe(true)
    expect(isAlreadyDeliveredError('Network error')).toBe(false)
  })
})
