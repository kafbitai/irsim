import { freemem } from 'node:os'
import { join } from 'node:path'
import { listSessions } from '../comments-store'
import { emit } from '../events'
import { sessionInfo } from '../session-info'
import { RESET_GRACE_MS } from '../session-limit'
import { reviewBrief } from './brief'
import { canLeaveRound, isDropped, isOut, isSkipped, judgingSeats, keptIndex, seatJob, tooFewSeats } from './climb-rule'
import { type Builder, captureVersion, type ClimbHost, climbWork, dropPrompt, finish, forgetSeat, goOn, newClimb, nextStep, pause, reasonOf, useRound, watchBuilder } from './climb-run'
import { evidenceDir, newCouncilId, readCouncil, saveCouncil, seatLogDir } from './council-store'
import type { Council, SeatRun, SeatSetup } from './council-types'
import { captureBoard } from './evidence'
import { judgeAgent } from './judge-agents'
import { startJudge } from './judge-run'
import type { SeatWork } from './seat-work'
import { readVerdict, verdictSchema } from './verdict'

const MAX_AT_ONCE = 3
/** With less free memory than this, one seat runs after another. */
const ROOM_BYTES = 3 * 1024 ** 3
/** `setTimeout` runs at once with a longer wait. */
const MAX_TIMER_MS = 2 ** 31 - 1

type Live = {
  council: Council
  /** The address of this server, for the pictures. */
  base: string
  /** Stops the judge of a seat that runs. */
  stops: Map<number, () => void>
  retries: Map<number, ReturnType<typeof setTimeout>>
  queue: number[]
  /** Set while a climb moves to its next step. Two seats can finish at the same moment. */
  moving?: boolean
  /** Writes go one after another, so an older state never lands on a newer one. */
  saving: Promise<void>
}

/** The councils this process works on. On globalThis, so a dev reload does not lose a running judge. */
const live = ((globalThis as { irsimCouncils?: Map<string, Live> }).irsimCouncils ??= new Map<string, Live>())

const save = (entry: Live): Promise<void> => {
  const { council } = entry
  const states = council.seats.map(({ run }) => run.state)
  if (council.climb) {
    const judges = !['capture', 'build'].includes(council.climb.step)
    if (judges && (council.state === 'running' || council.state === 'waiting')) {
      const active = judgingSeats(council, council.climb).map((seat) => states[seat])
      const held = active.some((state) => state === 'limit' || state === 'failed' || state === 'stopped')
      council.state = held && !active.some((state) => state === 'working' || state === 'waiting') ? 'waiting' : 'running'
    }
  } else if (council.state !== 'stopped' && council.state !== 'failed' && council.state !== 'capturing') {
    council.state = states.some((state) => state === 'working' || state === 'waiting')
      ? 'running'
      : states.every((state) => state === 'done' || state === 'skipped') && states.some((state) => state === 'done')
        ? 'done'
        : 'waiting'
  }
  const copy = structuredClone(council)
  entry.saving = entry.saving
    .then(() => saveCouncil(copy))
    .catch(() => {})
    .then(() => emit({ event: 'council', data: { id: copy.id } }))
  return entry.saving
}

const setRun = (entry: Live, seat: number, run: SeatRun): void => {
  const target = entry.council.seats[seat]
  if (target) target.run = run
}

const hostOf = (entry: Live): ClimbHost | null => {
  const { council, base } = entry
  if (!council.climb) return null
  const { climb } = council
  return {
    council,
    climb,
    base,
    save: () => save(entry),
    startSeats: () => council.seats.forEach((_, seat) => seatJob(climb, seat) && enqueue(entry, seat)),
  }
}

/** Runs one part of a climb. An error pauses it, so it never waits for something that will not come. */
const drive = async (host: ClimbHost, part: (host: ClimbHost) => Promise<void>): Promise<void> => {
  try {
    await part(host)
  } catch (error) {
    pause(host, 'The climb could not go on', reasonOf(error))
  }
}

const reviewWork = (council: Council, seat: number): SeatWork => {
  const criteria = council.criteria.map(({ name }) => name)
  return {
    brief: reviewBrief(council),
    images: council.images.map((name) => join(evidenceDir(council.id), name)),
    schema: verdictSchema(criteria),
    logDir: seatLogDir(council.id, seat, 'review'),
    parse: (value) => {
      const verdict = readVerdict(value, criteria)
      return () => verdict
    },
  }
}

const allDone = (council: Council): boolean =>
  council.climb
    ? judgingSeats(council, council.climb).every((seat) => council.seats[seat]?.run.state === 'done')
    : council.seats.every(({ run }) => run.state === 'done' || run.state === 'skipped')

/** After a run: the next run of the same seat, or the next step when it was the last one. */
const afterRun = async (entry: Live, seat: number): Promise<void> => {
  const host = hostOf(entry)
  if (!host || entry.council.state === 'stopped' || entry.council.seats[seat]?.run.state !== 'done') return
  if (seatJob(host.climb, seat)) return enqueue(entry, seat)
  await moveOn(entry, host)
}

const moveOn = async (entry: Live, host: ClimbHost): Promise<void> => {
  const judged = host.climb.step !== 'capture' && host.climb.step !== 'build'
  if (entry.moving || !judged || entry.council.state !== 'running' || !allDone(entry.council)) return
  entry.moving = true
  await drive(host, nextStep)
  entry.moving = false
}

const runSeat = async (entry: Live, seat: number): Promise<void> => {
  const { council } = entry
  const setup = council.seats[seat]
  const agent = setup && judgeAgent(setup.agent)
  if (!setup || !agent) {
    setRun(entry, seat, { state: 'failed', message: 'irsim cannot run this agent as a judge.' })
    return void save(entry)
  }
  // The seat takes its place before the first wait, so no more than the allowed number start.
  let cancelled = false
  entry.stops.set(seat, () => (cancelled = true))
  const work = council.climb ? await climbWork(council, council.climb, seat).catch(reasonOf) : reviewWork(council, seat)
  if (cancelled || !work || typeof work === 'string') {
    entry.stops.delete(seat)
    const message = typeof work === 'string' ? work : 'This seat has nothing to do.'
    setRun(entry, seat, cancelled ? { state: 'stopped' } : { state: 'failed', message })
    return void save(entry)
  }
  const startedAt = new Date().toISOString()
  const working = (opened: number): SeatRun => ({ state: 'working', startedAt, ...(agent.reportsImages ? { opened } : {}) })
  const judge = startJudge({
    ...work,
    agent,
    model: setup.model,
    effort: setup.effort,
    onProgress: ({ opened }) => {
      setRun(entry, seat, working(opened))
      void save(entry)
    },
  })
  entry.stops.set(seat, judge.stop)
  council.runs += 1
  setRun(entry, seat, working(0))
  void save(entry)
  const result = await judge.done
  entry.stops.delete(seat)
  const facts = { startedAt, ...(result.tokens ? { tokens: result.tokens } : {}) }
  if (result.state === 'done') setRun(entry, seat, { state: 'done', verdict: result.answer(), ...facts })
  else if (result.state === 'failed') setRun(entry, seat, { state: 'failed', message: result.message, ...facts })
  else if (result.state === 'stopped') setRun(entry, seat, { state: 'stopped', ...facts })
  else setRun(entry, seat, { state: 'limit', ...(result.resetsAt ? retryLater(entry, seat, result.resetsAt) : {}), ...facts })
  await save(entry)
  await afterRun(entry, seat)
}

const pump = (entry: Live): void => {
  const room = freemem() < ROOM_BYTES ? 1 : MAX_AT_ONCE
  while (entry.stops.size < room) {
    const seat = entry.queue.shift()
    if (seat === undefined) return
    void runSeat(entry, seat).finally(() => pump(entry))
  }
}

const enqueue = (entry: Live, seat: number): void => {
  clearTimeout(entry.retries.get(seat))
  entry.retries.delete(seat)
  setRun(entry, seat, { state: 'waiting' })
  entry.queue.push(seat)
  entry.council.state = 'running'
  void save(entry)
  pump(entry)
}

const retryLater = (entry: Live, seat: number, resetsAt: string): { resetsAt: string; retryAt?: string } => {
  const at = Date.parse(resetsAt) + RESET_GRACE_MS
  const wait = at - Date.now()
  if (entry.council.state === 'stopped' || entry.council.state === 'done' || entry.council.climb?.end || wait > MAX_TIMER_MS) return { resetsAt }
  const timer = setTimeout(() => {
    if (entry.council.state === 'stopped' || entry.council.state === 'done' || entry.council.climb?.end) return
    enqueue(entry, seat)
  }, Math.max(wait, 0))
  timer.unref()
  entry.retries.set(seat, timer)
  return { resetsAt, retryAt: new Date(at).toISOString() }
}

/** Loads a council. A run that another process started is over, so its seat has no verdict and waits for a person. */
const open = async (id: string, base = ''): Promise<Live | null> => {
  const known = live.get(id)
  if (known) {
    if (!known.base && base) known.base = base
    return known
  }
  const council = await readCouncil(id)
  if (!council) return null
  // Another request can have opened it while the file was read.
  const now = live.get(id)
  if (now) {
    if (!now.base && base) now.base = base
    return now
  }
  const entry = newEntry(afterRestart(council), base)
  resume(entry)
  return entry
}

const newEntry = (council: Council, base: string): Live => ({ council, base, stops: new Map(), retries: new Map(), queue: [], saving: Promise.resolve() })

/** Goes on with a climb that a restart left between two judge runs. */
const resume = (entry: Live): void => {
  const host = hostOf(entry)
  if (!host || entry.council.state !== 'running' || !entry.base) return
  live.set(entry.council.id, entry)
  if (host.climb.step === 'build') watchBuilder(host)
  else void moveOn(entry, host)
}

const afterRestart = (council: Council): Council => {
  const { climb } = council
  if (climb?.step === 'capture' && council.state === 'running') {
    const problem = { title: 'The pictures are not ready', text: 'irsim restarted before the pictures were ready.', again: 'capture' as const }
    return { ...council, state: 'paused', climb: { ...climb, problem } }
  }
  if (climb?.step === 'build') return council
  const cut = council.seats.some(({ run }) => run.state === 'working' || run.state === 'waiting')
  return {
    ...council,
    state: council.state === 'capturing' ? 'failed' : cut && council.state === 'running' ? 'waiting' : council.state,
    ...(council.state === 'capturing' ? { problem: 'irsim restarted before the pictures were ready.' } : {}),
    seats: council.seats.map((seat) => {
      if (seat.run.state === 'working' || seat.run.state === 'waiting')
        return { ...seat, run: { state: 'failed', message: 'irsim restarted during this run.' } }
      if (seat.run.state !== 'limit') return seat
      const { retryAt: _, ...run } = seat.run
      return { ...seat, run }
    }),
  }
}

/** The council as it is now: the live state of this process, or the file corrected for a restart. */
export const councilNow = async (id: string, base?: string): Promise<Council | null> => (await open(id, base))?.council ?? null

export type NewCouncil = Pick<Council, 'page' | 'board' | 'title' | 'criteria' | 'decided' | 'projectRules'> & {
  seats: SeatSetup[]
  size: { width: number; height: number }
  /** Set for a full climb: who makes the changes, and the most rounds to try. */
  climb?: { builder: Builder; rounds: number }
}

/** Starts a review or a climb. It returns at once, and the pictures and the judges follow. A text says why it cannot start. */
export const startCouncil = async (base: string, { seats, size, climb: wanted, ...input }: NewCouncil): Promise<Council | string> => {
  const climb = wanted && (await newClimb(input.page, input.board, seats.length, wanted.builder, wanted.rounds))
  if (typeof climb === 'string') return climb
  const council: Council = {
    ...input,
    id: newCouncilId(),
    createdAt: new Date().toISOString(),
    images: [],
    seats: seats.map((seat) => ({ ...seat, run: { state: 'waiting' } })),
    runs: 0,
    state: climb ? 'running' : 'capturing',
    ...(climb ? { climb } : {}),
  }
  const entry = newEntry(council, base)
  live.set(council.id, entry)
  await save(entry)
  const host = hostOf(entry)
  if (host) {
    void drive(host, captureVersion)
    return council
  }
  void captureBoard(base, { name: council.board, ...size }, evidenceDir(council.id), Date.parse(council.createdAt)).then(
    (images) => {
      if (council.state === 'stopped') return
      council.images = images
      council.state = 'running'
      seats.forEach((_, seat) => enqueue(entry, seat))
    },
    (error: unknown) => {
      if (council.state === 'stopped') return
      council.state = 'failed'
      council.problem = error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error)
      void save(entry)
    },
  )
  return council
}

/** Ends every judge of the council and starts nothing new. Verdicts that are in stay. */
export const stopCouncil = async (id: string): Promise<Council | null> => {
  const entry = await open(id)
  if (!entry) return null
  if (entry.council.state === 'done' || entry.council.state === 'failed') return entry.council
  live.set(id, entry)
  entry.council.state = 'stopped'
  entry.queue = []
  entry.retries.forEach(clearTimeout)
  entry.retries.clear()
  entry.stops.forEach((stop) => stop())
  entry.council.seats.forEach(({ run }, seat) => {
    if (run.state === 'waiting') setRun(entry, seat, { state: 'stopped' })
    if (run.state === 'limit') setRun(entry, seat, { state: 'limit', ...(run.resetsAt ? { resetsAt: run.resetsAt } : {}) })
  })
  if (entry.council.climb) await dropPrompt(entry.council.climb)
  await save(entry)
  return entry.council
}

/** Runs one seat again, with another agent or model when `setup` is given. A seat that is skipped or dropped rejoins. */
export const runSeatAgain = async (id: string, seat: number, setup?: SeatSetup, base = ''): Promise<Council | 'busy' | null> => {
  const entry = await open(id, base)
  const target = entry?.council.seats[seat]
  const climb = entry?.council.climb
  if (!entry || !target || (climb ? climb.end || climb.used !== undefined : entry.council.images.length === 0)) return null
  const dropped = Boolean(climb && isDropped(climb, seat))
  const skipped = Boolean(climb && isSkipped(climb, seat))
  const judging = !climb || (climb.step !== 'capture' && climb.step !== 'build' && (climb.step === 'baseline' || climb.versions.at(-1)?.result === 'open'))
  const paused = entry.council.state === 'paused'
  if (climb && !dropped && (paused || !judging)) return 'busy'
  if (climb && !dropped && !skipped && !seatJob(climb, seat)) return 'busy'
  if (!dropped && !skipped && (target.run.state === 'done' || target.run.state === 'working' || target.run.state === 'waiting')) return 'busy'
  live.set(id, entry)
  if (climb && dropped) {
    const from = climb.dropped?.[seat]
    if (typeof from === 'number') {
      const last = climb.versions.length - 1
      for (let round = from; round <= last; round++) {
        const version = climb.versions[round]
        if (!version) continue
        if (round < last || (version.result !== 'open' && climb.step !== 'baseline')) {
          version.dropped ??= Array.from({ length: entry.council.seats.length }, () => false)
          version.dropped[seat] = true
        }
      }
    }
    if (climb.dropped) climb.dropped[seat] = null
    const kept = keptIndex(climb)
    const open = climb.versions.at(-1)
    climb.again[seat] = null
    if (climb.versions[kept]) climb.versions[kept].verdicts[seat] = null
    if (open && open.result === 'open') {
      open.verdicts[seat] = null
      open.picks[seat] = null
    }
  } else if (climb && skipped) {
    const version = climb.versions.at(-1)
    if (version?.skipped) version.skipped[seat] = false
  }
  if (setup) {
    const same = setup.agent === target.agent && setup.model === target.model && setup.effort === target.effort
    if (climb && !same) forgetSeat(climb, seat)
    entry.council.seats[seat] = { ...setup, run: target.run }
  }
  if (climb && dropped && (paused || !judging)) {
    setRun(entry, seat, { state: 'waiting' })
    await save(entry)
    return entry.council
  }
  enqueue(entry, seat)
  await entry.saving
  return entry.council
}

/** Skips a seat for the current round of a climb, or skips it in a review. Scores already given stay readable. */
export const skipSeat = async (id: string, seat: number, base = ''): Promise<Council | string | null> => {
  const entry = await open(id, base)
  const target = entry?.council.seats[seat]
  if (!entry || !target) return null
  const { council } = entry
  const { climb } = council
  if (climb) {
    if (
      climb.end ||
      climb.used !== undefined ||
      council.state === 'stopped' ||
      council.state === 'paused' ||
      climb.step === 'capture' ||
      climb.step === 'build'
    )
      return 'This round is not waiting for seats.'
    if (climb.step === 'baseline') return 'There is no round to skip in the baseline. Drop the seat instead.'
    if (isOut(climb, seat)) return 'This seat is already out of this round.'
    if (target.run.state === 'done' || target.run.state === 'working' || target.run.state === 'waiting')
      return 'This seat has a verdict or is working.'
    if (!canLeaveRound(council, climb)) return 'A round needs at least 2 seats.'
    const version = climb.versions.at(-1)
    if (!version) return null
    live.set(id, entry)
    clearTimeout(entry.retries.get(seat))
    entry.retries.delete(seat)
    version.skipped ??= Array.from({ length: council.seats.length }, () => false)
    version.skipped[seat] = true
    await save(entry)
    const host = hostOf(entry)
    if (host) await moveOn(entry, host)
    return council
  }
  if (council.images.length === 0 || council.state === 'done' || council.state === 'stopped' || council.state === 'failed')
    return 'This review cannot skip a seat now.'
  if (target.run.state === 'done' || target.run.state === 'working' || target.run.state === 'waiting' || target.run.state === 'skipped')
    return 'This seat has a verdict, is working, or is already skipped.'
  if (!council.seats.some(({ run }, index) => index !== seat && run.state === 'done'))
    return 'No verdict is in yet, and a review needs at least 1.'
  live.set(id, entry)
  clearTimeout(entry.retries.get(seat))
  entry.retries.delete(seat)
  setRun(entry, seat, { state: 'skipped' })
  await save(entry)
  return council
}

/** Drops a seat from a climb so it judges no more rounds. It can be brought back later. */
export const dropSeat = async (id: string, seat: number, base = ''): Promise<Council | string | null> => {
  const entry = await open(id, base)
  const target = entry?.council.seats[seat]
  const climb = entry?.council.climb
  if (!entry || !target || !climb) return null
  const { council } = entry
  if (
    climb.end ||
    climb.used !== undefined ||
    council.state === 'stopped' ||
    council.state === 'paused' ||
    climb.step === 'capture' ||
    climb.step === 'build'
  )
    return 'This round is not waiting for seats.'
  if (isDropped(climb, seat)) return 'This seat is already dropped.'
  if (target.run.state === 'done' || target.run.state === 'working' || target.run.state === 'waiting')
    return 'This seat has a verdict or is working.'
  if (!canLeaveRound(council, climb)) return 'A round needs at least 2 seats.'
  live.set(id, entry)
  clearTimeout(entry.retries.get(seat))
  entry.retries.delete(seat)
  climb.dropped ??= Array.from({ length: council.seats.length }, () => null)
  climb.dropped[seat] = climb.versions.length - 1
  await save(entry)
  const host = hostOf(entry)
  if (host) await moveOn(entry, host)
  return council
}

/** What a person decides about a climb: go on after a pause, finish it, or use a round. A text says why it cannot be done. */
export const decideClimb = async (
  id: string,
  base: string,
  choice: 'continue' | 'finish' | { use: number },
  sessionId?: string,
): Promise<Council | string | null> => {
  const entry = await open(id, base)
  const host = entry && hostOf(entry)
  if (!entry || !host) return null
  const { council, climb } = host
  live.set(id, entry)
  if (choice === 'continue' || choice === 'finish') {
    const canFinishWaiting = choice === 'finish' && council.state === 'waiting' && tooFewSeats(council, climb)
    if (council.state !== 'paused' && !canFinishWaiting) return 'This climb does not wait for a decision.'
    if (choice === 'finish') {
      entry.retries.forEach(clearTimeout)
      entry.retries.clear()
      await finish(host, 'person')
    } else {
      if (sessionId) {
        const picked = (await listSessions()).find((session) => session.id === sessionId)
        if (!picked) return 'That agent session is not connected.'
        const title = (await sessionInfo(picked)).title ?? picked.title ?? picked.label
        climb.builder = { sessionId: picked.id, title, agent: picked.agent ?? 'claude-code' }
      }
      council.state = 'running'
      void drive(host, goOn)
    }
    return council
  }
  if ((council.state !== 'done' && council.state !== 'stopped') || climb.used !== undefined) return 'This climb has no round to use now.'
  if (choice.use !== 0 && choice.use !== keptIndex(climb)) return 'Only the last kept round can be used.'
  return (await useRound(host, choice.use)) ?? council
}
