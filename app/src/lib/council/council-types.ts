import type { AgentId } from '../agents'
import type { Effort } from './judge-agent'
import type { Verdict } from './verdict'

export type Criterion = { name: string; text: string }
export type SeatSetup = { agent: AgentId; model?: string; effort?: Effort }

export type SeatRun = { startedAt?: string; tokens?: { input: number; output: number } } & (
  | { state: 'waiting' }
  /** `opened` is missing when the agent does not report its steps. */
  | { state: 'working'; opened?: number }
  | { state: 'done'; verdict: Verdict }
  /** `retryAt` is set while irsim will run the seat again by itself. */
  | { state: 'limit'; resetsAt?: string; retryAt?: string }
  | { state: 'failed'; message: string }
  | { state: 'stopped' }
)

export type CouncilState = 'capturing' | 'running' | 'waiting' | 'done' | 'failed' | 'stopped'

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
}

export const MIN_CRITERIA = 3
export const MAX_CRITERIA = 5
export const MAX_SEATS = 5

export const CRITERIA: readonly Criterion[] = [
  { name: 'Clarity', text: 'The purpose is clear and each control says what it does.' },
  { name: 'Layout', text: 'Spacing and alignment are even, and nothing is cut off.' },
  { name: 'Trust', text: 'A person can see what a control will change and what happened after.' },
]
