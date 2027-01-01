import type { ActivitySnapshot, ActivityStep } from '../lib/activity-store'
import { agentName, type AgentId } from '../lib/agents'
import type { BoardEditing, EditingSnapshot } from '../lib/editing-store'
import { commentLimit, resetTime } from './comments/limit'
import type { Comment, Session } from './comments/types'

export type BoardAgentState =
  | {
      kind: 'stopped'
      agent: AgentId
      sessionId: string
      label: string
      resetsAt?: string
    }
  | {
      kind: 'editing'
      agents: AgentId[]
      startedAt: string
      label: string
      elapsed: string
      /** The sessions that edit the board besides the first one. */
      extraCount: number
    }
  | {
      kind: 'updated'
      label: string
    }
  | {
      kind: 'offline'
      label: string
    }
  | {
      kind: 'sent'
      agent: AgentId
      label: string
      /** False when the session ended, finished its turn without an answer, or the server is down. */
      active: boolean
    }
  | {
      kind: 'queued'
      agent: AgentId
      label: string
      /** False when the session ended or the server is down. */
      active: boolean
    }

/** Formats elapsed milliseconds as `M:SS`, clamping negative values to `0:00`. */
export const formatElapsed = (ms: number): string => {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

/** True when a comment or composer prompt names `boardName`. */
export const commentNamesBoard = (comment: Comment, boardName: string): boolean => {
  if (comment.board === boardName) return true
  return Boolean(comment.prompt?.boards?.includes(boardName))
}

/** Boards explicitly named by a comment (its board or a composer prompt's boards). */
export const boardsNamedByComment = (comment: Comment): string[] => {
  const names: string[] = []
  if (comment.board) names.push(comment.board)
  for (const name of comment.prompt?.boards ?? []) {
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

export type ThreadEditingState = {
  board: string
  agent: AgentId
  extraCount: number
  elapsed: string
}

/**
 * Active editing state for a thread, derived strictly from explicit editing reports.
 * Never guesses editing from a delivered comment alone.
 */
export function resolveThreadEditing({
  comment,
  editing,
  serverDown = false,
  now = Date.now(),
}: {
  comment: Comment
  editing?: EditingSnapshot | undefined
  serverDown?: boolean | undefined
  now?: number | undefined
}): ThreadEditingState | null {
  if (serverDown || !editing || comment.status === 'resolved' || comment.status === 'draft') {
    return null
  }
  const activeEntries: BoardEditing[] = []
  for (const boardName of boardsNamedByComment(comment)) {
    for (const entry of editing[boardName] ?? []) {
      if (entry.expiresAt > now) activeEntries.push(entry)
    }
  }
  if (activeEntries.length === 0) return null
  activeEntries.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
  const first = activeEntries[0]!
  const sessionIds = new Set(activeEntries.map((entry) => entry.sessionId))
  return {
    board: first.board,
    agent: first.agent,
    extraCount: sessionIds.size - 1,
    elapsed: formatElapsed(now - Date.parse(first.startedAt)),
  }
}

/** Boards named by a comment that have been updated since the user last looked. */
export function updatedBoardsForComment(
  comment: Comment,
  updatedBoards?: ReadonlySet<string> | undefined,
): string[] {
  if (!updatedBoards || updatedBoards.size === 0) return []
  return boardsNamedByComment(comment).filter((name) => updatedBoards.has(name))
}

export type ThreadActivitySummary = {
  steps: ActivityStep[]
  totalDurationMs: number
  boardDiffs: Record<string, { added: number; removed: number }>
}

/** Formats milliseconds into a compact step duration such as `800ms`, `3s`, or `1m 12s`. */
export const formatStepDuration = (ms: number): string => {
  const safe = Math.max(0, Math.round(ms))
  if (safe < 1000) return `${safe}ms`
  const totalSeconds = Math.round(safe / 1000)
  if (totalSeconds < 60) return `${totalSeconds}s`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
}

/**
 * Returns the latest recorded turn activity for a comment's Claude Code session.
 * Returns null for non-Claude-Code sessions or when no steps were reported.
 */
export function activityForComment({
  comment,
  sessions,
  activity,
  serverDown = false,
}: {
  comment: Comment
  sessions: readonly Session[]
  activity?: ActivitySnapshot | undefined
  serverDown?: boolean | undefined
}): ThreadActivitySummary | null {
  if (serverDown || !activity || !comment.sessionId) return null
  const session = sessions.find((one) => one.id === comment.sessionId)
  if (session?.agent && session.agent !== 'claude-code') return null
  const turns = activity[comment.sessionId]
  if (!turns || turns.length === 0) return null
  const named = new Set(boardsNamedByComment(comment))
  const matching =
    named.size > 0
      ? [...turns].reverse().find((turn) => turn.steps.some((step) => step.board && named.has(step.board)))
      : undefined
  const picked = matching ?? turns[turns.length - 1]
  if (!picked || picked.steps.length === 0) return null
  let totalDurationMs = 0
  const boardDiffs: Record<string, { added: number; removed: number }> = {}
  for (const step of picked.steps) {
    totalDurationMs += step.durationMs
    if (step.board && (step.added !== undefined || step.removed !== undefined)) {
      const current = boardDiffs[step.board] ?? { added: 0, removed: 0 }
      current.added += step.added ?? 0
      current.removed += step.removed ?? 0
      boardDiffs[step.board] = current
    }
  }
  return { steps: picked.steps, totalDurationMs, boardDiffs }
}

/** The agent of a comment's session. The server names it on the comment when the session is no longer live. */
const agentForComment = (comment: Comment, sessions: readonly Session[]): AgentId =>
  sessions.find((session) => session.id === comment.sessionId)?.agent ?? comment.agent ?? 'other'

/**
 * Resolves the single highest-priority agent state to display on a board frame.
 * Priority: stopped > editing > updated/offline > sent > queued > null (idle).
 * A comment that an agent works on goes before one whose session ended or finished its turn.
 * Without an explicit editing report, this never guesses that an agent is editing.
 */
export function resolveBoardAgentState({
  boardName,
  editingEntries = [],
  updated = false,
  comments,
  sessions,
  serverDown = false,
  now = Date.now(),
}: {
  boardName: string
  editingEntries?: readonly BoardEditing[] | undefined
  updated?: boolean
  comments: readonly Comment[]
  sessions: readonly Session[]
  serverDown?: boolean | undefined
  now?: number | undefined
}): BoardAgentState | null {
  const boardComments = comments.filter(
    (comment) => comment.status !== 'resolved' && commentNamesBoard(comment, boardName),
  )

  for (const comment of boardComments) {
    const limit = commentLimit(comment, sessions)
    if (limit && comment.sessionId) {
      const agent = agentForComment(comment, sessions)
      const label = limit.resetsAt
        ? `Usage limit \u00b7 resets ${resetTime(limit.resetsAt, now)}`
        : 'Usage limit'
      return {
        kind: 'stopped',
        agent,
        sessionId: comment.sessionId,
        label,
        ...(limit.resetsAt ? { resetsAt: limit.resetsAt } : {}),
      }
    }
  }

  const activeEdits = serverDown
    ? []
    : editingEntries
        .filter((entry) => entry.expiresAt > now)
        .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))

  const first = activeEdits[0]
  if (first) {
    const distinctAgents: AgentId[] = []
    const sessionIds = new Set<string>()
    for (const entry of activeEdits) {
      sessionIds.add(entry.sessionId)
      if (!distinctAgents.includes(entry.agent)) distinctAgents.push(entry.agent)
    }
    const extraCount = sessionIds.size - 1
    const label =
      extraCount > 0
        ? `${agentName(first.agent)} +${extraCount} editing`
        : `${agentName(first.agent)} editing`
    const elapsed = formatElapsed(now - Date.parse(first.startedAt))
    return {
      kind: 'editing',
      agents: distinctAgents.slice(0, 2),
      startedAt: first.startedAt,
      label,
      elapsed,
      extraCount,
    }
  }

  if (updated) {
    return serverDown
      ? { kind: 'offline', label: 'Updated, server offline' }
      : { kind: 'updated', label: 'Updated just now' }
  }

  const pending = boardComments.flatMap((comment): Extract<BoardAgentState, { active: boolean }>[] => {
    const isSent = comment.status === 'delivered' && comment.replies.at(-1)?.author !== 'claude'
    if (!isSent && comment.status !== 'queued') return []
    const session = sessions.find((one) => one.id === comment.sessionId)
    const agent = agentForComment(comment, sessions)
    const name = agent === 'other' ? 'the agent' : agentName(agent)
    const active = !serverDown && session !== undefined
    return [
      isSent
        ? { kind: 'sent', agent, label: `Sent to ${name}`, active: active && (session.working?.includes(comment.id) ?? true) }
        : { kind: 'queued', agent, label: `Queued for ${name}`, active },
    ]
  })
  const rank = (state: (typeof pending)[number]) => (state.active ? 0 : 2) + (state.kind === 'sent' ? 0 : 1)
  return pending.toSorted((a, b) => rank(a) - rank(b))[0] ?? null
}
