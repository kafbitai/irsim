import fs from 'node:fs'
import path from 'node:path'
import { BOARD_NAME } from './board-name'
import { projectRoot } from './design-dir'
import { emit } from './events'

/** Prune recorded turn activity after 24 hours. */
export const ACTIVITY_TTL_MS = 24 * 60 * 60_000
/** Maximum steps kept for a single turn. */
export const MAX_STEPS_PER_TURN = 40
/** Maximum serialized JSON byte size for a single turn. */
export const MAX_TURN_BYTES = 16 * 1024
/** Maximum turns retained for a single session. */
export const MAX_TURNS_PER_SESSION = 50
/** Maximum length of a sanitized step label. */
export const MAX_LABEL_LENGTH = 64

export const ACTIVITY_KINDS = ['edit', 'read', 'check', 'tool'] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

export type ActivityStep = {
  kind: ActivityKind
  label: string
  board?: string
  durationMs: number
  added?: number
  removed?: number
  at: string
}

export type ActivityTurn = {
  turnId: string
  sessionId: string
  startedAt: string
  updatedAt: string
  steps: ActivityStep[]
}

export type ActivitySnapshot = Record<string, ActivityTurn[]>

type State = {
  bySession: Map<string, ActivityTurn[]>
  loaded: boolean
}

const holder = globalThis as typeof globalThis & { __canvasActivity?: State }
const state = (holder.__canvasActivity ??= { bySession: new Map(), loaded: false })

const UNSAFE_LABEL_PATTERN =
  /[\r\n\t]|(?:^|\s)\/|^[A-Za-z]:\\|\.\.|(?:bearer\s+|api[_-]?key|secret|token\s*=|password\s*=)/i

const isActivityKind = (value: unknown): value is ActivityKind =>
  typeof value === 'string' && (ACTIVITY_KINDS as readonly string[]).includes(value)

const toNonNegInt = (value: unknown, max = 24 * 60 * 60_000): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined
  return Math.min(max, Math.round(value))
}

const sanitizeLabel = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().slice(0, MAX_LABEL_LENGTH)
  if (!trimmed) return null
  if (UNSAFE_LABEL_PATTERN.test(trimmed)) return null
  return trimmed
}

const validIso = (value: unknown, fallback: string): string => {
  if (typeof value !== 'string') return fallback
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback
}

/**
 * Validates and strips a raw activity step down to the approved fields only.
 * Rejects file contents, command text, secrets, and paths outside the project root.
 */
export function sanitizeActivityStep(raw: unknown, now = Date.now()): ActivityStep | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const input = raw as Record<string, unknown>
  if (!isActivityKind(input.kind)) return null
  const label = sanitizeLabel(input.label)
  if (!label) return null
  const durationMs = toNonNegInt(input.durationMs)
  if (durationMs === undefined) return null
  const step: ActivityStep = {
    kind: input.kind,
    label,
    durationMs,
    at: validIso(input.at, new Date(now).toISOString()),
  }
  if (typeof input.board === 'string' && BOARD_NAME.test(input.board)) {
    step.board = input.board
  }
  const added = toNonNegInt(input.added, 1_000_000)
  if (added !== undefined) step.added = added
  const removed = toNonNegInt(input.removed, 1_000_000)
  if (removed !== undefined) step.removed = removed
  return step
}

const turnByteSize = (turn: ActivityTurn): number => Buffer.byteLength(JSON.stringify(turn), 'utf8')

const capTurn = (turn: ActivityTurn): ActivityTurn => {
  if (turn.steps.length > MAX_STEPS_PER_TURN) {
    turn.steps = turn.steps.slice(-MAX_STEPS_PER_TURN)
  }
  while (turn.steps.length > 1 && turnByteSize(turn) > MAX_TURN_BYTES) {
    turn.steps.shift()
  }
  return turn
}

const pruneExpired = (now: number): boolean => {
  let changed = false
  const cutoff = now - ACTIVITY_TTL_MS
  for (const [sessionId, turns] of state.bySession) {
    const kept = turns.filter((turn) => Date.parse(turn.updatedAt) >= cutoff)
    if (kept.length !== turns.length) changed = true
    if (kept.length === 0) state.bySession.delete(sessionId)
    else state.bySession.set(sessionId, kept.slice(-MAX_TURNS_PER_SESSION))
  }
  return changed
}

const buildSnapshot = (): ActivitySnapshot => {
  const snapshot: ActivitySnapshot = {}
  for (const [sessionId, turns] of state.bySession) {
    if (turns.length > 0) snapshot[sessionId] = turns.map((t) => ({ ...t, steps: [...t.steps] }))
  }
  return snapshot
}

const activityFile = (): string | null => {
  try {
    return path.join(projectRoot(), '.irsim', 'activity.json')
  } catch {
    return null
  }
}

const loadFromDisk = (now: number): void => {
  if (state.loaded) return
  state.loaded = true
  const file = activityFile()
  if (!file || !fs.existsSync(file)) return
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return
    for (const [sessionId, list] of Object.entries(raw as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      const turns: ActivityTurn[] = []
      for (const item of list) {
        if (typeof item !== 'object' || item === null) continue
        const obj = item as Record<string, unknown>
        if (typeof obj.turnId !== 'string' || !Array.isArray(obj.steps)) continue
        const steps = obj.steps
          .map((s) => sanitizeActivityStep(s, now))
          .filter((s): s is ActivityStep => s !== null)
        if (steps.length === 0) continue
        const updatedAt = validIso(obj.updatedAt, steps[steps.length - 1]!.at)
        const startedAt = validIso(obj.startedAt, steps[0]!.at)
        turns.push(capTurn({ turnId: obj.turnId.slice(0, 64), sessionId, startedAt, updatedAt, steps }))
      }
      if (turns.length > 0) state.bySession.set(sessionId, turns.slice(-MAX_TURNS_PER_SESSION))
    }
    pruneExpired(now)
  } catch {
    // Ignore corrupt cache files and continue in memory.
  }
}

const persistToDisk = (): void => {
  const file = activityFile()
  if (!file) return
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(buildSnapshot()))
    fs.renameSync(tmp, file)
  } catch {
    // Optional persistence: ignore filesystem errors.
  }
}

/** Returns all unexpired turn activity across sessions. */
export function listActivity(now = Date.now(), persist = false): ActivitySnapshot {
  if (persist) loadFromDisk(now)
  const changed = pruneExpired(now)
  if (changed && persist) persistToDisk()
  return buildSnapshot()
}

/** Records one or more sanitized activity steps for a session turn and emits an SSE update. */
export function recordActivity({
  sessionId,
  turnId,
  steps,
  now = Date.now(),
  persist = true,
}: {
  sessionId: string
  turnId: string
  steps: readonly unknown[]
  now?: number
  persist?: boolean
}): { accepted: number; dropped: number; snapshot: ActivitySnapshot } {
  if (persist) loadFromDisk(now)
  pruneExpired(now)
  const cleanTurnId = turnId.trim().slice(0, 64) || 'default'
  const validSteps: ActivityStep[] = []
  let dropped = 0
  for (const raw of steps) {
    const clean = sanitizeActivityStep(raw, now)
    if (clean) validSteps.push(clean)
    else dropped += 1
  }
  if (validSteps.length > 0) {
    let turns = state.bySession.get(sessionId)
    if (!turns) {
      turns = []
      state.bySession.set(sessionId, turns)
    }
    let turn = turns.find((item) => item.turnId === cleanTurnId)
    const nowIso = new Date(now).toISOString()
    if (!turn) {
      turn = {
        turnId: cleanTurnId,
        sessionId,
        startedAt: validSteps[0]!.at,
        updatedAt: nowIso,
        steps: [],
      }
      turns.push(turn)
    }
    turn.steps.push(...validSteps)
    turn.updatedAt = nowIso
    capTurn(turn)
    if (turns.length > MAX_TURNS_PER_SESSION) {
      state.bySession.set(sessionId, turns.slice(-MAX_TURNS_PER_SESSION))
    }
    if (persist) persistToDisk()
    emit({ event: 'activity', data: { sessions: buildSnapshot() } })
  }
  return { accepted: validSteps.length, dropped, snapshot: buildSnapshot() }
}

/** Clears all recorded activity (for tests only). */
export function clearAllActivityForTests(): void {
  state.bySession.clear()
  state.loaded = false
}
