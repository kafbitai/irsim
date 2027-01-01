import { describe, expect, it } from 'vitest'
import { formatElapsed, resolveBoardAgentState } from '../src/canvas/agent-state'
import type { Comment, Session } from '../src/canvas/comments/types'

const baseComment = (overrides: Partial<Comment> = {}): Comment => ({
  id: 'c1',
  page: 'home',
  board: 'Checkout',
  file: 'Checkout.html',
  line: 10,
  element: { tag: 'div', path: 'div', text: '' },
  rect: { x: 0, y: 0, width: 10, height: 10 },
  body: 'Tighten spacing',
  images: [],
  status: 'delivered',
  sessionId: 's1',
  batch: null,
  replies: [],
  createdAt: '2026-12-31T20:00:00.000Z',
  ...overrides,
})

const baseSession = (overrides: Partial<Session> = {}): Session =>
  ({
    id: 's1',
    label: 'repo s1',
    cwd: '/tmp/repo',
    lastSeen: '2026-12-31T20:00:00.000Z',
    agent: 'claude-code',
    ...overrides,
  }) as Session

describe('formatElapsed', () => {
  it('formats durations as M:SS and clamps negatives', () => {
    expect(formatElapsed(-5000)).toBe('0:00')
    expect(formatElapsed(0)).toBe('0:00')
    expect(formatElapsed(42_000)).toBe('0:42')
    expect(formatElapsed(65_000)).toBe('1:05')
  })
})

describe('resolveBoardAgentState', () => {
  const now = Date.parse('2026-12-31T20:01:00.000Z')

  it.each(['delivered', 'queued'] as const)('names the OpenCode session of a %s comment', (status) => {
    const state = (comment: Partial<Comment>, sessions: Session[]) =>
      resolveBoardAgentState({
        boardName: 'Checkout',
        comments: [baseComment({ status, sessionId: 'ses_1', ...comment })],
        sessions,
        now,
      })
    const label = status === 'queued' ? 'Queued for OpenCode' : 'Sent to OpenCode'
    const claude = baseSession()
    expect(state({}, [claude, baseSession({ id: 'ses_1', agent: 'opencode' })])).toMatchObject({ agent: 'opencode', label })
    expect(state({ agent: 'opencode' }, [claude])).toMatchObject({ agent: 'opencode', label })
    expect(state({}, [claude])).toMatchObject({ agent: 'other' })
  })

  it('is active only while the live session still works on the comment', () => {
    const active = (session: Partial<Session> | null, overrides: { serverDown?: boolean; status?: Comment['status'] } = {}) => {
      const state = resolveBoardAgentState({
        boardName: 'Checkout',
        comments: [baseComment({ status: overrides.status ?? 'delivered' })],
        sessions: session ? [baseSession(session)] : [],
        serverDown: overrides.serverDown,
        now,
      })
      return state?.kind === 'sent' || state?.kind === 'queued' ? state.active : undefined
    }
    expect(active({ working: ['c1'] })).toBe(true)
    expect(active({ working: [] })).toBe(false)
    expect(active(null)).toBe(false)
    expect(active({ working: ['c1'] }, { serverDown: true })).toBe(false)
    expect(active({ working: [] }, { status: 'queued' })).toBe(true)
    expect(active(null, { status: 'queued' })).toBe(false)
  })

  it('shows the comment that an agent works on before one of an ended session', () => {
    const state = (older: Comment['status']) =>
      resolveBoardAgentState({
        boardName: 'Checkout',
        comments: [
          baseComment({ id: 'c2', sessionId: 'gone', agent: 'codex' }),
          baseComment({ id: 'c1', sessionId: 'ses_1', status: older }),
        ],
        sessions: [baseSession({ id: 'ses_1', agent: 'opencode', working: ['c1'] })],
        now,
      })
    expect(state('delivered')).toEqual({ kind: 'sent', agent: 'opencode', label: 'Sent to OpenCode', active: true })
    expect(state('queued')).toEqual({ kind: 'queued', agent: 'opencode', label: 'Queued for OpenCode', active: true })
  })

  it('never guesses editing from a delivered comment alone', () => {
    const state = resolveBoardAgentState({
      boardName: 'Checkout',
      comments: [baseComment()],
      sessions: [baseSession()],
      now,
    })
    expect(state).toEqual({
      kind: 'sent',
      agent: 'claude-code',
      label: 'Sent to Claude Code',
      active: true,
    })
  })

  it('shows editing with elapsed time from the first edit when reported', () => {
    const state = resolveBoardAgentState({
      boardName: 'Checkout',
      editingEntries: [
        {
          sessionId: 's1',
          agent: 'claude-code',
          board: 'Checkout',
          startedAt: new Date(now - 42_000).toISOString(),
          expiresAt: now + 60_000,
        },
      ],
      comments: [baseComment()],
      sessions: [baseSession()],
      now,
    })
    expect(state?.kind).toBe('editing')
    if (state?.kind === 'editing') {
      expect(state.label).toBe('Claude Code editing')
      expect(state.elapsed).toBe('0:42')
      expect(state.agents).toEqual(['claude-code'])
    }
  })

  it('combines two agents editing one board and keeps earliest elapsed time', () => {
    const state = resolveBoardAgentState({
      boardName: 'Checkout',
      editingEntries: [
        {
          sessionId: 's2',
          agent: 'codex',
          board: 'Checkout',
          startedAt: new Date(now - 10_000).toISOString(),
          expiresAt: now + 60_000,
        },
        {
          sessionId: 's1',
          agent: 'claude-code',
          board: 'Checkout',
          startedAt: new Date(now - 75_000).toISOString(),
          expiresAt: now + 60_000,
        },
      ],
      comments: [],
      sessions: [],
      now,
    })
    expect(state?.kind).toBe('editing')
    if (state?.kind === 'editing') {
      expect(state.label).toBe('Claude Code +1 editing')
      expect(state.elapsed).toBe('1:15')
      expect(state.agents).toEqual(['claude-code', 'codex'])
    }
  })

  it('ignores expired editing entries and suppresses editing while offline', () => {
    const expired = resolveBoardAgentState({
      boardName: 'Checkout',
      editingEntries: [
        {
          sessionId: 's1',
          agent: 'claude-code',
          board: 'Checkout',
          startedAt: new Date(now - 130_000).toISOString(),
          expiresAt: now - 1,
        },
      ],
      comments: [baseComment()],
      sessions: [baseSession()],
      now,
    })
    expect(expired?.kind).toBe('sent')

    const offline = resolveBoardAgentState({
      boardName: 'Checkout',
      editingEntries: [
        {
          sessionId: 's1',
          agent: 'claude-code',
          board: 'Checkout',
          startedAt: new Date(now - 10_000).toISOString(),
          expiresAt: now + 60_000,
        },
      ],
      updated: true,
      comments: [],
      sessions: [],
      serverDown: true,
      now,
    })
    expect(offline).toEqual({ kind: 'offline', label: 'Updated, server offline' })
  })

  it('orders stopped > editing > updated > sent > queued', () => {
    const limitedSession = baseSession({
      limit: { at: new Date(now - 1000).toISOString(), resetsAt: '2026-12-31T21:00:00.000Z', comments: ['c1'] },
    })
    const stopped = resolveBoardAgentState({
      boardName: 'Checkout',
      editingEntries: [
        {
          sessionId: 's1',
          agent: 'claude-code',
          board: 'Checkout',
          startedAt: new Date(now - 10_000).toISOString(),
          expiresAt: now + 60_000,
        },
      ],
      updated: true,
      comments: [baseComment({ status: 'queued' })],
      sessions: [limitedSession],
      now,
    })
    expect(stopped?.kind).toBe('stopped')

    const updated = resolveBoardAgentState({
      boardName: 'Checkout',
      updated: true,
      comments: [baseComment()],
      sessions: [baseSession()],
      now,
    })
    expect(updated).toEqual({ kind: 'updated', label: 'Updated just now' })

    const queued = resolveBoardAgentState({
      boardName: 'Checkout',
      comments: [baseComment({ status: 'queued' })],
      sessions: [baseSession()],
      now,
    })
    expect(queued).toEqual({ kind: 'queued', agent: 'claude-code', label: 'Queued for Claude Code', active: true })
  })

  it('matches composer prompts that name the board', () => {
    const state = resolveBoardAgentState({
      boardName: 'Cart',
      comments: [baseComment({ board: '', file: '', status: 'delivered', prompt: { scope: 'boards', boards: ['Cart'] } })],
      sessions: [baseSession({ agent: 'codex' })],
      now,
    })
    expect(state).toEqual({ kind: 'sent', agent: 'codex', label: 'Sent to Codex', active: true })
  })
})
