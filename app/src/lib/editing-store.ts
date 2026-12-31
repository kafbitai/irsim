import type { AgentId } from './agents'
import { emit } from './events'

/** Clear an editing mark after 2 minutes with no tool activity from that session. */
export const EDITING_TTL_MS = 2 * 60_000

export type BoardEditing = {
  sessionId: string
  agent: AgentId
  board: string
  startedAt: string
  expiresAt: number
}

export type EditingSnapshot = Record<string, BoardEditing[]>

type State = {
  bySession: Map<string, Map<string, BoardEditing>>
  timer: ReturnType<typeof setTimeout> | null
}

const holder = globalThis as typeof globalThis & { __canvasEditing?: State }
const state = (holder.__canvasEditing ??= { bySession: new Map(), timer: null })

const buildSnapshot = (now: number): EditingSnapshot => {
  const grouped = new Map<string, BoardEditing[]>()
  for (const entries of state.bySession.values()) {
    for (const entry of entries.values()) {
      if (entry.expiresAt <= now) continue
      const list = grouped.get(entry.board)
      if (list) list.push(entry)
      else grouped.set(entry.board, [entry])
    }
  }
  const snapshot: EditingSnapshot = {}
  for (const [board, list] of grouped) {
    list.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
    snapshot[board] = list
  }
  return snapshot
}

const pruneExpired = (now: number): boolean => {
  let changed = false
  for (const [sessionId, entries] of state.bySession) {
    for (const [board, entry] of entries) {
      if (entry.expiresAt <= now) {
        entries.delete(board)
        changed = true
      }
    }
    if (entries.size === 0) state.bySession.delete(sessionId)
  }
  return changed
}

const scheduleNext = (now: number): void => {
  if (state.timer !== null) {
    clearTimeout(state.timer)
    state.timer = null
  }
  let soonest = Number.POSITIVE_INFINITY
  for (const entries of state.bySession.values()) {
    for (const entry of entries.values()) {
      if (entry.expiresAt < soonest) soonest = entry.expiresAt
    }
  }
  if (!Number.isFinite(soonest)) return
  const delay = Math.max(0, soonest - now)
  state.timer = setTimeout(() => {
    state.timer = null
    const tick = Date.now()
    const changed = pruneExpired(tick)
    scheduleNext(tick)
    if (changed) emit({ event: 'editing', data: { boards: buildSnapshot(tick) } })
  }, delay)
  state.timer.unref?.()
}

export const listEditing = (now = Date.now()): EditingSnapshot => {
  const changed = pruneExpired(now)
  if (changed) scheduleNext(now)
  return buildSnapshot(now)
}

/**
 * Marks boards as currently edited by `sessionId`. Keeps the existing `startedAt` when the
 * session is already editing a board so elapsed time counts from the first edit.
 */
export const startEditing = (
  sessionId: string,
  agent: AgentId,
  boards: readonly string[],
  now = Date.now(),
): EditingSnapshot => {
  pruneExpired(now)
  let entries = state.bySession.get(sessionId)
  if (!entries) {
    entries = new Map()
    state.bySession.set(sessionId, entries)
  }
  const expiresAt = now + EDITING_TTL_MS
  const startedIso = new Date(now).toISOString()
  for (const board of boards) {
    const existing = entries.get(board)
    entries.set(board, {
      sessionId,
      agent,
      board,
      startedAt: existing ? existing.startedAt : startedIso,
      expiresAt,
    })
  }
  scheduleNext(now)
  const snapshot = buildSnapshot(now)
  emit({ event: 'editing', data: { boards: snapshot } })
  return snapshot
}

/** Refreshes expiry for every board currently edited by `sessionId` without resetting `startedAt`. */
export const refreshEditing = (sessionId: string, now = Date.now()): boolean => {
  const expired = pruneExpired(now)
  const entries = state.bySession.get(sessionId)
  if (!entries || entries.size === 0) {
    if (expired) {
      scheduleNext(now)
      emit({ event: 'editing', data: { boards: buildSnapshot(now) } })
    }
    return false
  }
  const expiresAt = now + EDITING_TTL_MS
  for (const [board, entry] of entries) {
    entries.set(board, { ...entry, expiresAt })
  }
  scheduleNext(now)
  emit({ event: 'editing', data: { boards: buildSnapshot(now) } })
  return true
}

/** Clears specified boards (or all boards when omitted) for `sessionId`. */
export const endEditing = (sessionId: string, boards?: readonly string[]): boolean => {
  const now = Date.now()
  let changed = pruneExpired(now)
  const entries = state.bySession.get(sessionId)
  if (entries) {
    if (!boards || boards.length === 0) {
      if (entries.size > 0) changed = true
      state.bySession.delete(sessionId)
    } else {
      for (const board of boards) {
        if (entries.delete(board)) changed = true
      }
      if (entries.size === 0) state.bySession.delete(sessionId)
    }
  }
  if (changed) {
    scheduleNext(now)
    emit({ event: 'editing', data: { boards: buildSnapshot(now) } })
  }
  return changed
}

/** Resets all editing state (for tests only). */
export const clearAllEditingForTests = (): void => {
  if (state.timer !== null) {
    clearTimeout(state.timer)
    state.timer = null
  }
  state.bySession.clear()
}
