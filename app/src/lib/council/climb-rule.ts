import { AGENT_NAMES } from '../agents'
import { type Climb, type ClimbVersion, type Council, GOAL, MIN_DECIDING_SEATS } from './council-types'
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

/** Whether a seat was dropped in or before `round`, or is currently dropped when `round` is omitted. */
export const isDropped = (climb: Climb, seat: number, round?: number): boolean => {
  if (round !== undefined && climb.versions[round]?.dropped?.[seat]) return true
  const from = climb.dropped?.[seat]
  return typeof from === 'number' && (round === undefined || from <= round)
}

/** Whether a seat was skipped in `round`. */
export const isSkipped = (climb: Climb, seat: number, round = climb.versions.length - 1): boolean =>
  Boolean(climb.versions[round]?.skipped?.[seat])

/** Whether a seat does not judge `round` (skipped in this round or dropped). */
export const isOut = (climb: Climb, seat: number, round = climb.versions.length - 1): boolean =>
  isDropped(climb, seat, round) || isSkipped(climb, seat, round)

/** Seat indices that judge `round`. */
export const judgingSeats = ({ seats }: Pick<Council, 'seats'>, climb: Climb, round = climb.versions.length - 1): number[] =>
  seats.map((_, index) => index).filter((index) => !isOut(climb, index, round))

/** Whether one more seat can be skipped or dropped while leaving enough seats to decide. */
export const canLeaveRound = (council: Pick<Council, 'seats'>, climb: Climb, round = climb.versions.length - 1): boolean =>
  judgingSeats(council, climb, round).length > MIN_DECIDING_SEATS

/** Whether a climb waits because fewer than 2 judging seats remain able to decide. */
export const tooFewSeats = (council: Pick<Council, 'seats'>, climb: Climb): boolean => {
  if (council.seats.length < MIN_DECIDING_SEATS || climb.step === 'capture' || climb.step === 'build') return false
  const active = judgingSeats(council, climb)
  const held = (seat: number) => {
    const state = council.seats[seat]?.run.state
    return state === 'failed' || state === 'limit' || state === 'stopped'
  }
  return active.length <= MIN_DECIDING_SEATS && active.some(held)
}

/**
 * What a seat has to do next in this step, or null when it is done or out of this round. A seat that changed its agent
 * or was brought back has no scores left, so it first scores the last kept version twice, as every seat did at the start.
 */
export const seatJob = (climb: Climb, seat: number): SeatJob | null => {
  if (climb.step === 'capture' || climb.step === 'build' || isOut(climb, seat)) return null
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
export const dropsOf = (kept: ClimbVersion, next: ClimbVersion, noise: number, active?: readonly number[]): Drop[] =>
  next.verdicts.flatMap((verdict, seat) => {
    if (active && !active.includes(seat)) return []
    const old = kept.verdicts[seat]
    if (!verdict || !old) return []
    const falls = [
      { criterion: 'Overall', from: old.overall, to: verdict.overall },
      ...Object.keys(old.scores).map((criterion) => ({ criterion, from: old.scores[criterion] ?? 0, to: verdict.scores[criterion] ?? 0 })),
    ].filter(({ from, to }) => from - to > noise)
    const deepest = falls.sort((a, b) => b.from - b.to - (a.from - a.to))[0]
    return deepest ? [{ seat, ...deepest }] : []
  })

/** How many seats must pick the new version: more than half of the seats that judge the round, so a tie is not enough. */
export const majorityOf = (seats: number): number => Math.floor(seats / 2) + 1

export const newPicks = ({ picks }: ClimbVersion, active?: readonly number[]): number =>
  picks.filter((pick, seat) => (!active || active.includes(seat)) && pick?.choice === 'new').length

/** Whether a round is kept, or null while a verdict or a pick from a judging seat is missing. */
export const isKept = (climb: Climb): boolean | null => {
  const round = climb.versions.length - 1
  const next = climb.versions[round]
  const kept = climb.versions[keptIndex(climb)]
  if (!next || !kept || next.result !== 'open') return null
  const active = next.verdicts.map((_, seat) => seat).filter((seat) => !isOut(climb, seat, round))
  if (active.length === 0) return null
  if (active.some((seat) => next.verdicts[seat] === null || next.picks[seat] === null || kept.verdicts[seat] === null)) return null
  return newPicks(next, active) >= majorityOf(active.length) && dropsOf(kept, next, climb.noise, active).length === 0
}

export const isAtGoal = ({ verdicts }: ClimbVersion, active?: readonly number[]): boolean => {
  const list = active ? active.map((seat) => verdicts[seat] ?? null) : verdicts
  return list.length > 0 && list.every((verdict) => verdict !== null && verdict.overall >= GOAL && !verdict.findings.some(({ severity }) => severity === 'high'))
}

/** Why a round was reverted, such as "most seats did not pick it, and Pi fell by 2". */
export const whyLost = ({ seats }: Pick<Council, 'seats'>, climb: Climb, round: number): string => {
  const next = climb.versions[round]
  const kept = comparedWith(climb, round)?.version
  if (!next || !kept) return ''
  const active = judgingSeats({ seats }, climb, round)
  const drops = dropsOf(kept, next, climb.noise, active).map(({ seat, criterion, from, to }) => {
    const agent = seats[seat]?.agent
    return `${agent ? AGENT_NAMES[agent] : 'a seat'} fell by ${from - to}${criterion === 'Overall' ? '' : ` in ${criterion}`}`
  })
  return [...(newPicks(next, active) < majorityOf(active.length) ? ['most seats did not pick it'] : []), ...drops].join(', and ')
}
