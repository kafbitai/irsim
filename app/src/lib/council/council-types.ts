import type { AgentId } from '../agents'
import type { CheckGroupId } from '../rule-groups'
import type { Effort } from './judge-agent'
import type { Verdict } from './verdict'

export type Criterion = { name: string; text: string }
export type SeatSetup = { agent: AgentId; model?: string; effort?: Effort }

/** Snapshot of project rules selected when a council starts, so they cannot drift mid-run. */
export type CouncilRuleCheck = {
  code: string
  level: string
  title: string
  description: string
  min?: number
}

export type CouncilRuleException = {
  check: string
  board?: string
  match?: string
  reason?: string
}

export type CouncilRules = {
  groups: CheckGroupId[]
  summary: string
  checks: CouncilRuleCheck[]
  exceptions: CouncilRuleException[]
}

/** What a seat chose between the last kept version and the new one, without knowing which is which. */
export type Pick = { choice: 'new' | 'kept' | 'same'; reason: string }

export type SeatRun = { startedAt?: string; tokens?: { input: number; output: number } } & (
  | { state: 'waiting' }
  /** `opened` is missing when the agent does not report its steps. */
  | { state: 'working'; opened?: number }
  | { state: 'done'; verdict: Verdict }
  /** `retryAt` is set while irsim will run the seat again by itself. */
  | { state: 'limit'; resetsAt?: string; retryAt?: string }
  | { state: 'failed'; message: string }
  | { state: 'stopped' }
  | { state: 'skipped' }
)

/** `waiting` waits for a seat, and `paused` waits for a person to decide how a climb goes on. */
export type CouncilState = 'capturing' | 'running' | 'waiting' | 'paused' | 'done' | 'failed' | 'stopped'

/** One version of the copy. The first one is the baseline. The lists have one entry for each seat. */
export type ClimbVersion = {
  result: 'baseline' | 'open' | 'kept' | 'reverted' | 'undecided'
  /** File names in the folder of this version. */
  images: string[]
  /** What the agent says it changed. */
  changes: string[]
  verdicts: (Verdict | null)[]
  picks: (Pick | null)[]
  /** Whether a seat gets the new version as A. */
  newIsA: boolean[]
  /** Seats skipped in this version only. Their scores stay readable and do not count. */
  skipped?: boolean[]
  /** Seats dropped in this version, kept so bringing a seat back does not rewrite past rounds. */
  dropped?: boolean[]
  /** Why a round was reverted or not decided. */
  why?: string
}

export type Climb = {
  /** The variant that the agent changes. */
  copy: string
  /** Hash of the file of the board at the start. irsim replaces no board that changed since. */
  original: string
  builder: { sessionId: string; title: string; agent: AgentId }
  /** The most rounds to try. */
  budget: number
  step: 'capture' | 'baseline' | 'build' | 'score' | 'pick'
  versions: ClimbVersion[]
  /** The second score of the last kept version, for the noise. */
  again: (Verdict | null)[]
  /** How far a score moves on its own, at least 1. */
  noise: number
  /** Rounds in a row that kept nothing. */
  lost: number
  /** The prompt the agent works on. */
  thread?: string
  /** For each seat, the round number where it was dropped, or null when active. */
  dropped?: (number | null)[]
  /** Why a paused climb waits, when it is not two lost rounds. */
  problem?: { title: string; text: string; again: 'capture' | 'ask' }
  end?: 'goal' | 'budget' | 'person'
  /** What the person chose at the end: a round, or 0 for the original. */
  used?: number
}

export const MAX_ROUNDS = 4
/** A climb pauses after this many rounds in a row that keep nothing. */
export const LOST_ROUNDS = 2
/** A round needs at least this many seats to decide. A council that starts with 1 seat still decides alone. */
export const MIN_DECIDING_SEATS = 2
/** Every seat gives this overall score or more, with no high finding: the climb is at its goal. */
export const GOAL = 9

export type Council = {
  id: string
  page: string
  board: string
  title: string
  createdAt: string
  criteria: Criterion[]
  /** What the judges take no points off for. */
  decided: string[]
  /** File names in the `evidence` folder. */
  images: string[]
  seats: (SeatSetup & { run: SeatRun })[]
  /** Every start of a judge, also one that gave no verdict. */
  runs: number
  state: CouncilState
  /** Why the board could not be captured. */
  problem?: string
  /** Set on a full climb. A review has none. */
  climb?: Climb
  /** Optional snapshot of active project rules and exceptions chosen at setup. */
  projectRules?: CouncilRules
}

export const MIN_CRITERIA = 3
export const MAX_CRITERIA = 5
export const MAX_SEATS = 5

export const CRITERIA: readonly Criterion[] = [
  { name: 'Clarity', text: 'The purpose is clear and each control says what it does.' },
  { name: 'Layout', text: 'Spacing and alignment are even, and nothing is cut off.' },
  { name: 'Trust', text: 'A person can see what a control will change and what happened after.' },
]
