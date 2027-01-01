import { AGENT_NAMES, type AgentId } from '../../lib/agents'
import { judgingSeats } from '../../lib/council/climb-rule'
import type { Council, SeatRun, SeatSetup } from '../../lib/council/council-types'
import type { FoundAgent } from '../../lib/council/find-agents'
import type { Finding, Severity } from '../../lib/council/verdict'
import type { StatusTone } from '../../ui'

export const councilHref = (page: string, board: string): string =>
  `/p/${encodeURIComponent(page)}/council/${encodeURIComponent(board)}`

const CLOCK = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const DAY = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
/** `15:45`, or `Dec 26, 15:45` on another day. */
export const clock = (iso: string, now = new Date()): string => {
  const at = new Date(iso)
  return at.toDateString() === now.toDateString() ? CLOCK.format(at) : `${DAY.format(at)}, ${CLOCK.format(at)}`
}

export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`

export const modelText = ({ agent, model, effort }: SeatSetup): string =>
  `${model ?? `Model set in ${AGENT_NAMES[agent]}`}${effort ? `, ${effort} effort` : ''}`

export const limitText = (run: Extract<SeatRun, { state: 'limit' }>): string =>
  run.resetsAt ? `Usage limit until ${clock(run.resetsAt)}` : 'Usage limit, reset time unknown'

export const SEVERITY: Record<Severity, { label: string; tone: StatusTone }> = {
  high: { label: 'High', tone: 'danger' },
  medium: { label: 'Medium', tone: 'warning' },
  low: { label: 'Low', tone: 'neutral' },
}
const ORDER: Severity[] = ['high', 'medium', 'low']

export type SeatFinding = Finding & { id: string; by: string }

/** Every finding with the agent that gave it, most severe first. irsim does not join findings that look alike. */
export const allFindings = (council: Council): SeatFinding[] =>
  council.seats
    .flatMap(({ agent, run }, seat) =>
      run.state === 'done'
        ? run.verdict.findings.map((finding, index) => ({ ...finding, id: `${seat}-${index}`, by: AGENT_NAMES[agent] }))
        : [],
    )
    .sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity))

/** The prompt that carries the chosen findings to an agent session. */
export const findingsPrompt = (council: Council, findings: readonly SeatFinding[]): string =>
  [
    `A design council looked at pictures of "${council.title}". I agree with these findings. Fix them in the board.`,
    ...findings.map(({ severity, criterion, evidence, defect, fix }, index) =>
      `${index + 1}. ${SEVERITY[severity].label}, ${criterion} (${evidence}): ${defect} Suggested fix: ${fix}`,
    ),
  ].join('\n\n')

export const doneCount = (council: Council): number => council.seats.filter(({ run }) => run.state === 'done').length

export const skippedCount = (council: Council): number => council.seats.filter(({ run }) => run.state === 'skipped').length

export const problemSeats = (council: Council): number[] =>
  council.seats
    .map(({ run }, index) => (run.state === 'failed' || run.state === 'limit' || run.state === 'stopped' ? index : -1))
    .filter((index) => index >= 0)

/** The seat that holds the council up, with a limit after a failure, then stopped. */
export const openSeat = (council: Council): number => {
  const active = council.climb ? judgingSeats(council, council.climb) : council.seats.map((_, index) => index)
  const find = (state: SeatRun['state']) => active.find((seat) => council.seats[seat]?.run.state === state) ?? -1
  const failed = find('failed')
  if (failed >= 0) return failed
  const limited = find('limit')
  return limited >= 0 ? limited : find('stopped')
}

export const toneOf = (council: Council): { label: string; tone: StatusTone } => {
  if (council.state === 'capturing') return { label: 'Taking pictures', tone: 'info' }
  if (council.state === 'running') return { label: 'Reviewing', tone: 'info' }
  if (council.state === 'done') return { label: 'Review done', tone: 'success' }
  if (council.state === 'stopped') return { label: 'Stopped', tone: 'neutral' }
  if (council.state === 'failed') return { label: 'No pictures', tone: 'danger' }
  const failed = council.seats.filter(({ run }) => run.state === 'failed').length
  const held = problemSeats(council).length
  if (failed > 0 && held >= 2) return { label: `${held} seats failed`, tone: 'danger' }
  return failed > 0
    ? { label: 'A seat failed', tone: 'danger' }
    : { label: 'Waiting for a seat', tone: 'warning' }
}

export const centerOf = (council: Council): { title: string; text: string } => {
  const done = doneCount(council)
  const skipped = skippedCount(council)
  const of = council.seats.length
  const stay = done > 0 ? `${done} of ${of} verdicts ${done === 1 ? 'is in and stays' : 'are in and stay'}` : 'No verdict is in'
  if (council.state === 'capturing') return { title: 'Pictures', text: 'irsim takes the pictures for the seats' }
  if (council.state === 'running') return { title: 'Scoring', text: `${done} of ${of} seats ${done === 1 ? 'is' : 'are'} done` }
  if (council.state === 'stopped') return { title: 'Stopped', text: stay }
  if (council.state === 'failed') return { title: 'No pictures', text: 'No seat was started' }
  if (council.state === 'waiting') return { title: 'The review waits', text: stay }
  const findings = allFindings(council)
  const high = findings.filter(({ severity }) => severity === 'high').length
  return { title: skipped > 0 ? `${done} of ${of} verdicts` : plural(done, 'verdict'), text: `${plural(findings.length, 'finding')}, ${high} high` }
}

/** The angle of each seat, clockwise from the right. The table text needs its middle row free, so two seats sit below it. */
export const angles = (count: number): number[] => {
  if (count === 2) return [150, 30]
  const start = count % 2 === 0 ? -90 - 180 / count : -90
  return Array.from({ length: count }, (_, index) => start + (index * 360) / count)
}

/** How full the ring of a seat is, from 0 to 100, from what the agent reported and nothing else. */
export const ringOf = (run: SeatRun, images: number): { fill: number; turns: boolean } => {
  if (run.state === 'working') {
    return run.opened && images > 0 ? { fill: (run.opened / images) * 100, turns: false } : { fill: 25, turns: true }
  }
  return { fill: run.state === 'waiting' || run.state === 'stopped' || run.state === 'skipped' ? 0 : 100, turns: false }
}

export const seatText = (run: SeatRun, images: number): string => {
  switch (run.state) {
    case 'waiting':
      return 'Waiting'
    case 'working':
      return run.opened ? `Opened ${run.opened} of ${images} images` : 'Working'
    case 'done':
      return 'Verdict is in'
    case 'limit':
      return limitText(run)
    case 'failed':
      return 'No verdict'
    case 'skipped':
      return 'Skipped'
    default:
      return 'Stopped'
  }
}

const DEFAULT_SEATS = 3

/** One seat for each installed agent, up to three, so the judges come from different makers when they can. */
export const firstSeats = (agents: readonly FoundAgent[]): SeatSetup[] =>
  agents
    .filter(({ installed }) => installed)
    .slice(0, DEFAULT_SEATS)
    .map(({ id, hasEffort }) => ({ agent: id, ...(hasEffort ? { effort: 'high' as const } : {}) }))

export const agentNote = ({ installed, hasEffort }: FoundAgent): string =>
  installed ? (hasEffort ? 'Installed' : 'Installed. Effort is part of the model name') : 'Not installed'

export const agentNames = (ids: readonly AgentId[]): string =>
  new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(ids.map((id) => AGENT_NAMES[id]))
