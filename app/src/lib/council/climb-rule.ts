import { AGENT_NAMES } from '../agents'
import { type Climb, type ClimbVersion, type Council, GOAL } from './council-types'
import type { Verdict } from './verdict'

/** The index of the last kept version. The copy goes back to it when a round is lost. */
export const keptIndex = ({ versions }: Climb): number =>
  versions.findLastIndex(({ result }) => result === 'baseline' || result === 'kept')

/** The kept version that a round was compared with. */
export const comparedWith = (climb: Climb, round = climb.versions.length - 1): { index: number; version: ClimbVersion } | null => {
  const index = climb.versions.slice(0, round).findLastIndex(({ result }) => result === 'baseline' || result === 'kept')
  const version = climb.versions[index]
  return version ? { index, version } : null
}

/** One run of one seat. A `score` run goes to the version `of`, and `again` is the second score of the kept version. */
export type SeatJob = { kind: 'score'; of: number; again?: true } | { kind: 'pick'; of: number }

/**
 * What a seat has to do next in this step, or null when it is done. A seat that changed its agent has no scores left,
 * so it first scores the last kept version twice, as every seat did at the start.
 */
export const seatJob = (climb: Climb, seat: number): SeatJob | null => {
  if (climb.step === 'capture' || climb.step === 'build') return null
  const kept = keptIndex(climb)
  const last = climb.versions.length - 1
  if (!climb.versions[kept]?.verdicts[seat]) return { kind: 'score', of: kept }
  if (!climb.again[seat]) return { kind: 'score', of: kept, again: true }
  if (climb.step === 'baseline') return null
  if (!climb.versions[last]?.verdicts[seat]) return { kind: 'score', of: last }
  return climb.step === 'pick' && !climb.versions[last]?.picks[seat] ? { kind: 'pick', of: last } : null
}

/** The name of the folder that holds the log of a run. */
export const jobName = (job: SeatJob): string =>
  job.kind === 'pick' ? `round-${job.of}-pick` : `${job.of === 0 ? 'baseline' : `round-${job.of}-score`}${job.again ? '-again' : ''}`

const scoresOf = (verdict: Verdict): number[] => [...Object.values(verdict.scores), verdict.overall]

/** The largest movement between two scores of the same version. */
export const movement = (first: Verdict, again: Verdict): number =>
  Math.max(...scoresOf(first).map((score, index) => Math.abs(score - (scoresOf(again)[index] ?? score))))

export type Drop = { seat: number; criterion: string; from: number; to: number }

/** The scores that fell by more than the noise, for each seat the deepest one. */
export const dropsOf = (kept: ClimbVersion, next: ClimbVersion, noise: number): Drop[] =>
  next.verdicts.flatMap((verdict, seat) => {
    const old = kept.verdicts[seat]
    if (!verdict || !old) return []
    const falls = [
      { criterion: 'Overall', from: old.overall, to: verdict.overall },
      ...Object.keys(old.scores).map((criterion) => ({ criterion, from: old.scores[criterion] ?? 0, to: verdict.scores[criterion] ?? 0 })),
    ].filter(({ from, to }) => from - to > noise)
    const deepest = falls.sort((a, b) => b.from - b.to - (a.from - a.to))[0]
    return deepest ? [{ seat, ...deepest }] : []
  })

/** How many seats must pick the new version: more than half of the full council, so a tie is not enough. */
export const majorityOf = (seats: number): number => Math.floor(seats / 2) + 1

export const newPicks = ({ picks }: ClimbVersion): number => picks.filter((pick) => pick?.choice === 'new').length

/** Whether a round is kept, or null while a verdict or a pick is missing. */
export const isKept = (climb: Climb): boolean | null => {
  const next = climb.versions.at(-1)
  const kept = climb.versions[keptIndex(climb)]
  if (!next || !kept || next.result !== 'open') return null
  if ([...next.verdicts, ...next.picks, ...kept.verdicts].includes(null)) return null
  return newPicks(next) >= majorityOf(next.verdicts.length) && dropsOf(kept, next, climb.noise).length === 0
}

export const isAtGoal = ({ verdicts }: ClimbVersion): boolean =>
  verdicts.every((verdict) => verdict !== null && verdict.overall >= GOAL && !verdict.findings.some(({ severity }) => severity === 'high'))

/** Why a round was reverted, such as "most seats did not pick it, and Pi fell by 2". */
export const whyLost = ({ seats }: Pick<Council, 'seats'>, climb: Climb, round: number): string => {
  const next = climb.versions[round]
  const kept = comparedWith(climb, round)?.version
  if (!next || !kept) return ''
  const drops = dropsOf(kept, next, climb.noise).map(({ seat, criterion, from, to }) => {
    const agent = seats[seat]?.agent
    return `${agent ? AGENT_NAMES[agent] : 'a seat'} fell by ${from - to}${criterion === 'Overall' ? '' : ` in ${criterion}`}`
  })
  return [...(newPicks(next) < majorityOf(next.verdicts.length) ? ['most seats did not pick it'] : []), ...drops].join(', and ')
}
