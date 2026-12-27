import type { AgentId } from '../agents'

export const EFFORTS = ['low', 'medium', 'high'] as const
export type Effort = (typeof EFFORTS)[number]

/** What the agent needs to know for one run. `dir` holds the images, and nothing else of the project. */
export type JudgeStart = {
  dir: string
  brief: string
  /** File names in `dir`. */
  images: readonly string[]
  schemaFile: string
  schema: unknown
  /** Undefined runs the model the user set in the agent. */
  model?: string | undefined
  effort?: Effort | undefined
}

export type JudgeCommand = {
  args: string[]
  stdin?: string
  /** Extra files in `dir`, such as the settings of a read-only agent. */
  files?: Record<string, string>
}

export type JudgeEvent =
  | { type: 'opened'; path: string }
  /** The last one is the answer. */
  | { type: 'answer'; value: unknown }
  | { type: 'tokens'; input: number; output: number }
  | { type: 'limit'; resetsAt?: string }
  | { type: 'failed'; message: string }

export type JudgeAgent = {
  id: AgentId
  command: string
  /** Whether a run reports the images it opens. Without it the seat only shows that it works. */
  reportsImages: boolean
  /** Whether effort is an option of the command. OpenCode has it in the model name. */
  hasEffort: boolean
  start: (run: JudgeStart) => JudgeCommand
  /** Optional fallback command when a run ends without an answer (for example, an older CLI missing a flag). */
  fallback?: (run: JudgeStart, exit: { code: number | null; stderr: string }) => JudgeCommand | null
  /** Reads one line of the JSON output. */
  read: (line: Record<string, unknown>) => JudgeEvent[]
  /** Variables of the irsim process that would change the run. */
  dropEnv?: RegExp
  exitText?: Record<number, JudgeEvent>
}

export const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
export const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
export const option = (name: string, value: string | undefined): string[] => (value === undefined ? [] : [name, value])

/** For an agent that takes no schema: the brief says what the answer looks like. */
export const withSchema = ({ brief, schema }: JudgeStart): string =>
  `${brief}\n\nAnswer with one JSON object and no other text. It must match this JSON Schema:\n${JSON.stringify(schema)}`
