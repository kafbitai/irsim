import { AGENT_NAMES } from '../../lib/agents'
import { canLeaveRound, comparedWith, dropsOf, isDropped, isSkipped, judgingSeats, keptIndex, majorityOf, newPicks, seatJob, tooFewSeats } from '../../lib/council/climb-rule'
import type { Climb, ClimbVersion, Council, Pick } from '../../lib/council/council-types'
import type { StatusTone } from '../../ui'
import { clock, limitText, openSeat, plural, problemSeats } from './model'

export const builderName = ({ builder }: Climb): string => AGENT_NAMES[builder.agent]

/** The number of the version on the table: a round, or 0 for the baseline. */
export const roundOf = ({ versions }: Climb): number => versions.length - 1

export const versionName = (round: number): string => (round === 0 ? 'the original' : `round ${round}`)

/** The most judge runs the climb can need without a retry: two scores for the baseline, and a score and a pick each round. */
export const mostRuns = (seats: number, rounds: number): number => seats * 2 * (1 + rounds)

/** With retries a climb can need more runs than planned. */
export const runsText = (runs: number, most: number): string => (runs > most ? `${runs} judge runs, ${most} planned` : `${runs} of ${most} judge runs`)

/** The picture on the table: the newest version that has one. */
export const climbPicture = ({ versions }: Climb): { version: number; images: string[] } => {
  const version = versions.findLastIndex(({ images }) => images.length > 0)
  return { version, images: versions[version]?.images ?? [] }
}

export const climbTone = (council: Council, climb: Climb): { label: string; tone: StatusTone } => {
  if (council.state === 'done') return { label: 'Finished', tone: 'success' }
  if (council.state === 'stopped') return { label: 'Stopped', tone: 'neutral' }
  if (council.state === 'paused') return { label: 'Paused', tone: 'warning' }
  if (council.state === 'waiting') {
    if (tooFewSeats(council, climb)) return { label: 'Too few seats', tone: 'danger' }
    const active = judgingSeats(council, climb)
    const failed = active.filter((seat) => council.seats[seat]?.run.state === 'failed').length
    const held = problemSeats(council).filter((seat) => active.includes(seat)).length
    if (failed > 0 && held >= 2) return { label: `${held} seats failed`, tone: 'danger' }
    return failed > 0 ? { label: 'A seat failed', tone: 'danger' } : { label: 'Waiting for a seat', tone: 'warning' }
  }
  return { label: roundOf(climb) === 0 ? 'Baseline' : `Round ${roundOf(climb)} of ${climb.budget}`, tone: 'info' }
}

const PICK_LABEL: Record<Pick['choice'], string> = { new: 'New', kept: 'Kept', same: 'Same' }
export const pickLabel = (pick: Pick): string => PICK_LABEL[pick.choice]

/** What a seat shows on the table. The number is the overall score of the version on the table. */
export const climbSeat = (council: Council, climb: Climb, seat: number): { text: string; score?: number; pick?: Pick; fill: number; turns: boolean; out?: boolean } => {
  const run = council.seats[seat]?.run
  const round = roundOf(climb)
  const version = climb.versions.at(-1)
  const verdict = version?.verdicts[seat]
  const pick = version?.picks[seat]
  const known = { ...(verdict ? { score: verdict.overall } : {}), ...(pick ? { pick } : {}) }
  if (isDropped(climb, seat)) {
    const from = climb.dropped?.[seat]
    return { ...known, text: from ? `Dropped in round ${from}` : 'Dropped', fill: 0, turns: false, out: true }
  }
  if (isSkipped(climb, seat)) {
    return { ...known, text: climb.end ? `Skipped in round ${round}` : 'Skipped this round', fill: 0, turns: false, out: true }
  }
  if (!run || !version || climb.step === 'build' || climb.step === 'capture') return { text: 'Waiting', fill: 0, turns: false }
  if (run.state === 'working') {
    const job = seatJob(climb, seat)
    if (job?.kind === 'pick') return { ...known, text: 'Comparing A and B', fill: 25, turns: true }
    const images = climb.versions[job?.of ?? 0]?.images.length ?? 0
    return run.opened && images > 0
      ? { text: `Opened ${run.opened} of ${images} images`, fill: (run.opened / images) * 100, turns: false }
      : { text: 'Working', fill: 25, turns: true }
  }
  if (run.state === 'limit') return { ...known, text: limitText(run), fill: 100, turns: false }
  if (run.state === 'failed') return { ...known, text: 'No verdict', fill: 100, turns: false }
  if (run.state === 'stopped') return { ...known, text: 'Stopped', fill: 0, turns: false }
  if (!verdict || isDropped(climb, seat, round)) return { text: 'Waiting', fill: 0, turns: false }
  const old = comparedWith(climb)?.version.verdicts[seat]
  return { ...known, text: old ? `Overall ${verdict.overall}, was ${old.overall}` : 'Verdict is in', fill: 100, turns: false }
}

export const climbSteps = (council: Council, climb: Climb): { label: string; done: boolean; current: boolean }[] => {
  const undecided = climb.versions.at(-1)?.result === 'undecided'
  const over = (council.state === 'done' && !undecided) || (council.state === 'paused' && !climb.problem)
  const list =
    roundOf(climb) === 0
      ? [{ label: 'Capture', step: 'capture' }, { label: 'Baseline, twice', step: 'baseline' }]
      : [
          { label: 'Build', step: 'build' },
          { label: 'Capture', step: 'capture' },
          { label: 'Score', step: 'score' },
          { label: 'Blind pick', step: 'pick' },
          { label: 'Decide', step: 'decide' },
        ]
  // A seat that changed its agent scores the kept version first, and that is a part of the step it holds up.
  const at = list.findIndex(({ step }) => step === climb.step)
  return list.map(({ label }, index) => ({ label, done: over || index < at, current: !over && !undecided && council.state !== 'stopped' && index === at }))
}

const result = (climb: Climb): string =>
  roundOf(climb) === 0
    ? 'Baseline'
    : climb.versions.at(-1)?.result === 'undecided'
      ? `Round ${roundOf(climb)} not decided`
      : `Round ${roundOf(climb)} ${climb.versions.at(-1)?.result === 'kept' ? 'kept' : 'reverted'}`

const listNames = (names: readonly string[]): string => new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(names)

export const climbCenter = (council: Council, climb: Climb): { title: string; text: string } => {
  const round = roundOf(climb)
  const active = judgingSeats(council, climb)
  const of = active.length
  const name = round === 0 ? 'baseline' : `round ${round}`
  const Name = round === 0 ? 'The baseline' : `Round ${round}`
  const activeNames = active.map((seat) => (council.seats[seat] ? AGENT_NAMES[council.seats[seat].agent] : 'a seat'))
  if (climb.used !== undefined) return { title: climb.used === 0 ? 'Original kept' : `Round ${climb.used} used`, text: climb.used === 0 ? 'Your board did not change' : 'It is on your board now' }
  if (council.state === 'done') {
    if (climb.versions.at(-1)?.result === 'undecided') return { title: result(climb), text: `${versionName(keptIndex(climb))} is the last kept version`.replace(/^the/, 'The').replace(/^round/, 'Round') }
    const goalText = of === 2 ? 'Both seats give 9 or more' : 'Every seat gives 9 or more'
    return { title: result(climb), text: climb.end === 'goal' ? goalText : climb.end === 'budget' ? 'All rounds are done' : 'You finished here' }
  }
  if (council.state === 'paused') return climb.problem ? { title: `${Name} waits`, text: 'No seat was started for it' } : { title: result(climb), text: 'Two rounds in a row kept nothing' }
  const count =
    climb.step === 'pick'
      ? active.filter((seat) => Boolean(climb.versions.at(-1)?.picks[seat])).length
      : active.filter((seat) => Boolean(climb.versions.at(-1)?.verdicts[seat])).length
  const stay = count > 0 ? `${count} of ${council.seats.length} ${climb.step === 'pick' ? 'picks' : 'verdicts'} ${count === 1 ? 'is in and stays' : 'are in and stay'}` : 'No verdict is in'
  if (council.state === 'stopped') return { title: 'Stopped', text: stay }
  if (council.state === 'waiting') {
    const done = active.filter((seat) => council.seats[seat]?.run.state === 'done').length
    if (tooFewSeats(council, climb)) {
      return { title: `${Name} waits`, text: `${done} ${done === 1 ? 'verdict is' : 'verdicts are'} in, and a round needs 2 seats` }
    }
    if (round === 0) return { title: `${Name} waits`, text: `${done} of ${council.seats.length} seats ${done === 1 ? 'is' : 'are'} done` }
    return { title: `${Name} waits`, text: stay }
  }
  if (climb.step === 'capture') return { title: 'Pictures', text: 'irsim takes the pictures for the seats' }
  if (climb.step === 'baseline') return { title: 'Baseline', text: 'Each seat scores the board twice before round 1' }
  if (climb.step === 'build') return { title: `Building ${name}`, text: `${builderName(climb)} changes the copy` }
  if (climb.step === 'pick') {
    return {
      title: `Blind pick, ${name}`,
      text: of < council.seats.length ? `${listNames(activeNames)} decide this round` : 'Judges do not know which version is new',
    }
  }
  const doneActive = active.filter((seat) => council.seats[seat]?.run.state === 'done').length
  return { title: `Scoring ${name}`, text: `${doneActive} of ${of} seats ${doneActive === 1 ? 'is' : 'are'} done` }
}

export type ClimbAction = { label: string; main?: boolean; does: 'run' | 'seat' | 'continue' | 'finish' | { use: number } | { runSeat: number } }

const useActions = (climb: Climb): ClimbAction[] => {
  const kept = keptIndex(climb)
  return [
    ...(kept > 0 ? [{ label: `Use round ${kept}`, main: true, does: { use: kept } }] : []),
    { label: 'Keep the original', main: kept === 0, does: { use: 0 } },
  ]
}

export const climbSummary = (council: Council, climb: Climb): { title: string; text: string; actions: ClimbAction[] } => {
  const round = roundOf(climb)
  const kept = keptIndex(climb)
  const builder = builderName(climb)
  const best = kept === 0 ? 'No round was better than the original.' : `${kept === 1 ? 'Round 1' : `Round ${kept}`} is the last version that was kept.`
  if (climb.used !== undefined) {
    return climb.used === 0
      ? { title: 'Your board stayed as it was', text: 'irsim removed the copy from the canvas.', actions: [] }
      : { title: `Round ${climb.used} is on your board`, text: `irsim replaced the board with round ${climb.used} and removed the copy from the canvas.`, actions: [] }
  }
  if (council.state === 'done') {
    const undecided = climb.versions.at(-1)?.result === 'undecided'
    const active = judgingSeats(council, climb)
    const activeNames = active.map((seat) => (council.seats[seat] ? AGENT_NAMES[council.seats[seat].agent] : 'a seat'))
    const dropped = council.seats.flatMap((seat, index) => (isDropped(climb, index) ? [{ name: AGENT_NAMES[seat.agent], from: climb.dropped?.[index] }] : []))
    const goalText =
      dropped.length > 0
        ? `${listNames(activeNames)} ${active.length === 2 ? 'both give' : 'give'} 9 or more, and no finding is high. ${dropped.map(({ name, from }) => `${name} was dropped${from ? ` in round ${from}` : ''}`).join(', ')} and did not judge this version.`
        : 'Every seat gives 9 or more, and no finding is high.'
    const why = undecided
      ? `Round ${round} was not decided, because only 1 seat was left. ${best}`
      : climb.end === 'goal'
        ? goalText
        : climb.end === 'budget'
          ? `All ${plural(climb.budget, 'round')} are done. ${best}`.replace('All 1 round are', 'The only round is')
          : best
    return { title: 'The climb is finished', text: `${why} The climb worked on a copy, so your board has not changed yet.`, actions: useActions(climb) }
  }
  if (council.state === 'stopped') return { title: 'The climb is stopped', text: `Nothing runs, and your board has not changed. ${best}`, actions: useActions(climb) }
  if (council.state === 'paused') {
    if (climb.problem) {
      const count = climb.problem.again === 'ask' ? ' No seat was started, and the round is not counted as lost.' : ''
      return {
        title: climb.problem.title,
        text: `${climb.problem.text}${/[.!?"]$/.test(climb.problem.text) ? '' : '.'}${count}`,
        actions: [{ label: climb.problem.again === 'ask' ? 'Ask again' : 'Try again', main: true, does: 'continue' }, { label: 'Finish here', does: 'finish' }],
      }
    }
    const left = climb.budget - round
    return {
      title: 'Two rounds kept nothing',
      text: `The copy is back at ${versionName(kept)}. Read why both rounds lost, then decide. ${plural(left, 'round')} ${left === 1 ? 'is' : 'are'} left.`,
      actions: [{ label: 'Try a different fix', main: true, does: 'continue' }, { label: 'Finish here', does: 'finish' }],
    }
  }
  if (council.state === 'waiting') {
    const active = judgingSeats(council, climb)
    const held = problemSeats(council).filter((seat) => active.includes(seat))
    const skippedHere = council.seats.map((_, seat) => seat).filter((seat) => isSkipped(climb, seat))
    if (tooFewSeats(council, climb)) {
      const failedIndex = held[0]
      const skippedIndex = skippedHere[0]
      const failedSeat = failedIndex === undefined ? undefined : council.seats[failedIndex]
      const failedName = failedSeat ? AGENT_NAMES[failedSeat.agent] : 'A seat'
      const skippedName = skippedIndex !== undefined && council.seats[skippedIndex] ? AGENT_NAMES[council.seats[skippedIndex].agent] : ''
      const cause = failedSeat?.run.state === 'failed' ? ` ${failedSeat.run.message}` : failedSeat?.run.state === 'limit' ? ` ${limitText(failedSeat.run)}.` : ''
      const actions: ClimbAction[] = [
        ...(failedIndex !== undefined ? [{ label: `Run ${failedName} again`, main: true, does: { runSeat: failedIndex } as const }] : []),
        ...(skippedIndex !== undefined ? [{ label: `Run ${skippedName} again`, does: { runSeat: skippedIndex } as const }] : []),
        { label: 'Finish here', does: 'finish' },
      ]
      const roundLabel = round === 0 ? 'the baseline' : `round ${round}`
      return {
        title: `Too few seats for ${roundLabel}`,
        text: `${skippedName ? `You skipped ${skippedName}, and ` : ''}${failedName} gave no verdict.${cause} A round needs at least 2 seats, so ${roundLabel} waits. ${skippedName ? `Run ${failedName} or ${skippedName} again` : `Run ${failedName} again`}, or finish with ${versionName(kept)}.`,
        actions,
      }
    }
    if (held.length >= 2) {
      const done = council.seats.filter((_, seat) => active.includes(seat) && council.seats[seat]?.run.state === 'done')
      const stayed =
        done.length === 1 && done[0]
          ? `the verdict of ${AGENT_NAMES[done[0].agent]} stays`
          : done.length > 1
            ? 'the verdicts that are in stay'
            : 'no verdict is in yet'
      return {
        title: `${held.length} seats have no verdict`,
        text: `${round === 0 ? 'The baseline' : 'The round'} waits. It is not counted as lost, and ${stayed}. Open a seat to change, skip or drop it.`,
        actions: [],
      }
    }
    const seat = council.seats[openSeat(council)]
    const name = seat ? AGENT_NAMES[seat.agent] : 'A seat'
    const wait =
      round === 0
        ? 'The baseline waits, and the scores that are in stay.'
        : 'The round waits. It is not counted as lost, and the verdicts that are in stay.'
    if (!seat) return { title: 'A seat was stopped', text: wait, actions: [] }
    const actions: ClimbAction[] = [{ label: 'Run again', main: true, does: 'run' }, { label: 'Change seat', does: 'seat' }]
    return seat.run.state === 'failed'
      ? { title: `${name} gave no verdict`, text: `${seat.run.message} ${wait}`, actions }
      : { title: `${name} reached its usage limit`, text: wait, actions }
  }
  if (round === 0) {
    return { title: 'Baseline', text: `Each seat scores the board twice, to see how much its scores move on their own. Then ${builder} changes a copy of the board, and the seats judge each round.`, actions: [] }
  }
  const title = `Round ${round}`
  if (climb.step === 'build') return { title, text: `${builder} has the findings and changes the copy of the board. The seats start when it answers that it is done.`, actions: [] }
  const active = judgingSeats(council, climb, round)
  const skipped = council.seats.flatMap((seat, index) => (isSkipped(climb, index, round) ? [AGENT_NAMES[seat.agent]] : []))
  const dropped = council.seats.flatMap((seat, index) => (isDropped(climb, index, round) ? [AGENT_NAMES[seat.agent]] : []))
  const leftNames = listNames(active.map((index) => (council.seats[index] ? AGENT_NAMES[council.seats[index].agent] : 'a seat')))
  if (skipped.length > 0) {
    const names = listNames(skipped)
    return {
      title: `Round ${round}, without ${names}`,
      text: `You skipped ${names} in this round, so ${skipped.length === 1 ? 'its answers do' : 'their answers do'} not count. ${leftNames} decide the round. ${names} ${skipped.length === 1 ? 'is' : 'are'} back in round ${round + 1}.`,
      actions: [],
    }
  }
  if (dropped.length > 0) {
    const names = listNames(dropped)
    return {
      title: `Round ${round}, without ${names}`,
      text: `You dropped ${names}, so ${leftNames} judge from here on. Open ${dropped.length === 1 ? 'its seat' : 'their seats'} to bring ${dropped.length === 1 ? 'it' : 'them'} back.`,
      actions: [],
    }
  }
  if (climb.step === 'pick') return { title, text: 'Each seat sees the last kept version and the new one as A and B, in random order.', actions: [] }
  const changes = climb.versions[round]?.changes.length ?? 0
  return { title, text: `${changes > 0 ? `${builder} made ${plural(changes, 'change')}. ` : ''}The seats score the new version now. No seat sees the scores of another.`, actions: [] }
}

export type Rule = { state: 'Open' | 'Yes' | 'No'; text: string }

/** The two conditions of the round on the table, or none while the agent still builds. */
export const rulesOf = (council: Council, climb: Climb): Rule[] => {
  const round = roundOf(climb)
  const next = climb.versions.at(-1)
  const old = comparedWith(climb)?.version
  if (!next || !old || next.images.length === 0 || next.result === 'undecided') return []
  const active = judgingSeats(council, climb, round)
  const of = active.length
  const need = majorityOf(of)
  const picked = newPicks(next, active)
  const open = active.filter((seat) => next.picks[seat] === null).length
  const drops = dropsOf(old, next, climb.noise, active)
  const decided = next.result !== 'open'
  const count = picked === of ? (of === 2 ? ' Both did.' : ` All ${of} did.`) : decided ? ` ${picked} did.` : open < of ? ` ${picked} did so far.` : ''
  const fell = drops.map(({ seat, criterion, from, to }) => {
    const agent = council.seats[seat]?.agent
    return ` ${agent ? AGENT_NAMES[agent] : 'A seat'} went from ${from} to ${to}${criterion === 'Overall' ? '' : ` in ${criterion}`}.`
  })
  return [
    {
      state: picked >= need ? 'Yes' : picked + open < need ? 'No' : 'Open',
      text: of === 2 && need === 2 ? `Both seats pick the new version.${count}` : `At least ${need} of ${of} ${of === 1 ? 'seat picks' : 'seats pick'} the new version.${count}`,
    },
    {
      state: drops.length > 0 ? 'No' : active.some((seat) => next.verdicts[seat] === null) ? 'Open' : 'Yes',
      text: `No score drops by more than ${climb.noise}.${fell.join('')}`,
    },
  ]
}

export const signed = (value: number): string => (value > 0 ? `+${value}` : value < 0 ? String(value) : '=')

export const limitUntil = ({ resetsAt }: { resetsAt?: string }): string => (resetsAt ? ` until ${clock(resetsAt)}` : '')

export type ClimbCard = { round: number; name: string; label: string; tone: StatusTone; result: ClimbVersion['result']; images: string[]; x: number; y: number }
export type ClimbLink = { path: string; result: Exclude<ClimbVersion['result'], 'baseline'> }

const CARD = { width: 156, height: 150 }
/** The height of one step up, and how far a reverted round drops. */
const STEP = 62
const DROP = 1.15

const RESULT: Record<ClimbVersion['result'], { label: string; tone: StatusTone }> = {
  baseline: { label: 'Start', tone: 'neutral' },
  kept: { label: 'Kept', tone: 'success' },
  reverted: { label: 'Reverted', tone: 'danger' },
  open: { label: 'Judging', tone: 'info' },
  undecided: { label: 'Not decided', tone: 'neutral' },
}

/** Places the versions from left to right, `step` px apart. Each round has a line from the version it was compared with. */
export const climbGraph = (climb: Climb, step: number): { width: number; height: number; cards: ClimbCard[]; links: ClimbLink[] } => {
  let level = 0
  const lifts = climb.versions.map(({ result }) => {
    if (result === 'reverted') return level - DROP
    if (result === 'open' || result === 'undecided') return level + 1
    if (result === 'kept') level += 1
    return level
  })
  const top = Math.max(...lifts)
  const cards = climb.versions.map(({ result, images }, round): ClimbCard => ({
    round,
    name: round === 0 ? 'Baseline' : `Round ${round}`,
    ...RESULT[result],
    ...(result === 'open' && images.length === 0 ? { label: 'Building' } : {}),
    result,
    images,
    x: round * step + 2,
    y: 2 + (top - (lifts[round] ?? 0)) * STEP,
  }))
  const links = cards.flatMap(({ round, result, x, y }): ClimbLink[] => {
    const from = cards[comparedWith(climb, round)?.index ?? -1]
    if (!from || result === 'baseline') return []
    return [{ path: `M${from.x + CARD.width} ${from.y + (result === 'reverted' ? 100 : 60)} H${x - 14} V${y + 70} H${x}`, result }]
  })
  return { width: (cards.length - 1) * step + CARD.width + 4, height: Math.ceil((top - Math.min(...lifts)) * STEP + CARD.height + 2), cards, links }
}

export type ClimbRow = { name: string; scores: { now: string; delta: string }[]; pick: string; why: string }

export const climbRows = (council: Council, climb: Climb): ClimbRow[] =>
  climb.versions.map((version, round) => {
    const old = comparedWith(climb, round)?.version
    const open = version.result === 'open' || (round === 0 && climb.step === 'baseline' && roundOf(climb) === 0)
    const over = council.state === 'done' || council.state === 'stopped'
    const active = judgingSeats(council, climb, round)
    const picked = active.filter((seat) => Boolean(version.picks[seat])).length
    const outSkipped = council.seats.flatMap((seat, index) => (isSkipped(climb, index, round) ? [AGENT_NAMES[seat.agent]] : []))
    const outDropped = council.seats.flatMap((seat, index) => (isDropped(climb, index, round) ? [AGENT_NAMES[seat.agent]] : []))
    const outNote = [
      ...(outSkipped.length > 0 ? [`${listNames(outSkipped)} ${outSkipped.length === 1 ? 'was' : 'were'} skipped`] : []),
      ...(outDropped.length > 0 ? [`${listNames(outDropped)} ${outDropped.length === 1 ? 'was' : 'were'} dropped`] : []),
    ].join(', ')
    const why = {
      baseline: open ? 'The seats are scoring' : climb.step === 'capture' && roundOf(climb) === 0 ? 'irsim takes the pictures' : 'Scored twice',
      kept: outNote ? `Kept. ${outNote}` : 'Kept',
      reverted: `Reverted${version.why ? `: ${version.why}` : ''}`,
      undecided: `Not decided${version.why ? `: ${version.why}` : ''}`,
      open: { build: `${builderName(climb)} changes the copy`, capture: 'irsim takes the pictures', baseline: '', score: 'The seats are scoring', pick: 'The seats compare both versions' }[climb.step],
    }[version.result]
    const stopped = council.state === 'stopped' ? 'Stopped' : council.state === 'done' ? 'Not decided' : council.state === 'paused' ? 'Paused' : council.state === 'waiting' ? 'Waiting for a seat' : why
    return {
      name: round === 0 ? 'Baseline' : `Round ${round}`,
      scores: version.verdicts.map((verdict, seat) => {
        const dropped = isDropped(climb, seat, round)
        const skipped = isSkipped(climb, seat, round)
        if (verdict) {
          const was = old?.verdicts[seat]
          const delta = skipped ? 'Skipped' : dropped ? 'Dropped' : was ? signed(verdict.overall - was.overall) : ''
          return { now: String(verdict.overall), delta }
        }
        if (dropped) return { now: '', delta: 'Dropped' }
        if (skipped) return { now: '', delta: 'Skipped' }
        const failed = council.seats[seat]?.run.state === 'failed' || council.seats[seat]?.run.state === 'limit'
        if (round === roundOf(climb) && failed) return { now: '', delta: 'No verdict' }
        return { now: open && !over && version.images.length > 0 ? '...' : '', delta: '' }
      }),
      pick: round > 0 && picked > 0 ? `${newPicks(version, active)} of ${active.length} new` : '',
      why: open || (round === 0 && roundOf(climb) === 0) ? stopped : why,
    }
  })

/** Options to go on without a seat that waits for a verdict. */
export type WayOut = { label: string; text: string; disabled: boolean; does: 'skip' | 'drop' }
export type WaysOut = { title: string; list: WayOut[]; blocked: string }

export const waysOutFor = (council: Council, seat: number): WaysOut | null => {
  const target = council.seats[seat]
  if (!target) return null
  const name = AGENT_NAMES[target.agent]
  const title = `Go on without ${name}`
  const { climb } = council
  if (!climb) {
    const hasDone = council.seats.some(({ run }, index) => index !== seat && run.state === 'done')
    const others = council.seats.length - 1
    return {
      title,
      list: [
        {
          label: 'Skip seat',
          disabled: !hasDone,
          does: 'skip',
          text: hasDone
            ? `The review ends with the other ${plural(others, 'verdict')}. You can still run ${name} again later.`
            : 'Not possible yet. No verdict is in, and a review needs at least 1.',
        },
      ],
      blocked: '',
    }
  }
  const round = roundOf(climb)
  const active = judgingSeats(council, climb, round)
  const canLeave = canLeaveRound(council, climb, round)
  const others = active.filter((index) => index !== seat).map((index) => (council.seats[index] ? AGENT_NAMES[council.seats[index].agent] : 'a seat'))
  const leftText = others.length === 1 ? `Only ${others[0]} would be left, and a round needs at least 2 seats.` : `A round needs at least 2 seats.`
  const drop: WayOut = {
    label: 'Drop seat',
    disabled: !canLeave,
    does: 'drop',
    text: canLeave ? `${name} judges no more rounds. You can bring it back later.` : 'Not possible now, for the same reason.',
  }
  if (climb.step === 'baseline') {
    return {
      title,
      list: [
        {
          ...drop,
          text: canLeave ? `The other ${others.length} seats judge every round. You can bring ${name} back later.` : `Not possible now. ${leftText}`,
        },
      ],
      blocked: '',
    }
  }
  const skip: WayOut = {
    label: 'Skip this round',
    disabled: !canLeave,
    does: 'skip',
    text: canLeave
      ? others.length === 2
        ? `The other 2 seats decide round ${round}, and both must pick the new version. ${name} is back in round ${round + 1}.`
        : `${name} does not count in round ${round} and is back in round ${round + 1}.`
      : `Not possible now. ${leftText}`,
  }
  const failed = active.filter((index) => {
    const state = council.seats[index]?.run.state
    return state === 'failed' || state === 'limit' || state === 'stopped'
  }).length
  const extra = active.length - 2
  const blocked = canLeave && failed >= 2 && extra > 0 ? `A round needs at least 2 seats, so you can skip or drop only ${extra} of the ${active.length}.` : ''
  return { title, list: [skip, drop], blocked }
}

export const noiseText = (climb: Climb): string =>
  climb.again.includes(null) && roundOf(climb) === 0
    ? 'The baseline is scored twice, to see how much scores move on their own.'
    : `The baseline was scored twice, and scores moved by at most ${climb.noise}. A smaller or equal drop does not count.`
