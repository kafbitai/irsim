import { describe, expect, it } from 'vitest'
import { displayStatusOf, elementLabel } from '../src/canvas/comments/model'
import type { Reply } from '../src/canvas/comments/types'

const reply = (author: Reply['author']): Reply => ({
  author,
  body: 'ok',
  at: '2026-01-01T00:00:00Z',
  seen: true,
})

describe('displayStatusOf', () => {
  it('shows Answered when delivered and the last reply is from the agent', () => {
    expect(displayStatusOf({ status: 'delivered', replies: [reply('claude')] })).toBe('answered')
    expect(displayStatusOf({ status: 'delivered', replies: [reply('user'), reply('claude')] })).toBe('answered')
  })

  it('keeps Delivered when there are no replies or the user replied last', () => {
    expect(displayStatusOf({ status: 'delivered', replies: [] })).toBe('delivered')
    expect(displayStatusOf({ status: 'delivered', replies: [reply('claude'), reply('user')] })).toBe('delivered')
  })

  it('keeps other stored statuses unchanged', () => {
    expect(displayStatusOf({ status: 'draft', replies: [] })).toBe('draft')
    expect(displayStatusOf({ status: 'queued', replies: [] })).toBe('queued')
    expect(displayStatusOf({ status: 'resolved', replies: [reply('claude')] })).toBe('resolved')
  })
})

describe('elementLabel', () => {
  it('describes whole-board comments in plain words', () => {
    expect(elementLabel({ line: 0, element: { tag: 'board', path: '', text: 'Home' } })).toBe('The whole board')
  })

  it('combines plain element kind with label text', () => {
    expect(elementLabel({ line: 12, element: { tag: 'button', path: 'div > button', text: 'OK' } })).toBe('Button "OK"')
    expect(elementLabel({ line: 18, element: { tag: 'a', path: 'nav > a', text: 'Billing' } })).toBe('Link "Billing"')
    expect(elementLabel({ line: 20, element: { tag: 'p', path: 'main > p', text: '' } })).toBe('Text')
  })
})
