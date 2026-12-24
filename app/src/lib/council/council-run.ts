import { freemem } from 'node:os'
import { join } from 'node:path'
import { emit } from '../events'
import { RESET_GRACE_MS } from '../session-limit'
import { reviewBrief } from './brief'
import { evidenceDir, newCouncilId, readCouncil, saveCouncil, seatLogDir } from './council-store'
import type { Council, SeatRun, SeatSetup } from './council-types'
import { captureBoard } from './evidence'
import { judgeAgent } from './judge-agents'
import { startJudge } from './judge-run'
import { readVerdict, verdictSchema } from './verdict'

const MAX_AT_ONCE = 3
/** With less free memory than this, one seat runs after another. */
const ROOM_BYTES = 3 * 1024 ** 3
/** `setTimeout` runs at once with a longer wait. */
const MAX_TIMER_MS = 2 ** 31 - 1

type Live = {
  council: Council
  /** Stops the judge of a seat that runs. */
  stops: Map<number, () => void>
  retries: Map<number, ReturnType<typeof setTimeout>>
  queue: number[]
  /** Writes go one after another, so an older state never lands on a newer one. */
  saving: Promise<void>
}

/** The councils this process works on. On globalThis, so a dev reload does not lose a running judge. */
const live = ((globalThis as { irsimCouncils?: Map<string, Live> }).irsimCouncils ??= new Map<string, Live>())

const save = (entry: Live): Promise<void> => {
  const { council } = entry
  const states = council.seats.map(({ run }) => run.state)
  if (council.state !== 'stopped' && council.state !== 'failed' && council.state !== 'capturing') {
    council.state = states.some((state) => state === 'working' || state === 'waiting')
      ? 'running'
      : states.every((state) => state === 'done')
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

const runSeat = async (entry: Live, seat: number): Promise<void> => {
  const { council } = entry
  const setup = council.seats[seat]
  const agent = setup && judgeAgent(setup.agent)
  if (!setup || !agent) {
    setRun(entry, seat, { state: 'failed', message: 'irsim cannot run this agent as a judge.' })
    return void save(entry)
  }
  const startedAt = new Date().toISOString()
  const working = (opened: number): SeatRun => ({ state: 'working', startedAt, ...(agent.reportsImages ? { opened } : {}) })
  const criteria = council.criteria.map(({ name }) => name)
  const judge = startJudge({
    agent,
    brief: reviewBrief(council),
    images: council.images.map((name) => join(evidenceDir(council.id), name)),
    schema: verdictSchema(criteria),
    parse: (value) => readVerdict(value, criteria),
    logDir: seatLogDir(council.id, seat),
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
  if (result.state === 'done') setRun(entry, seat, { state: 'done', verdict: result.answer, ...facts })
  else if (result.state === 'failed') setRun(entry, seat, { state: 'failed', message: result.message, ...facts })
  else if (result.state === 'stopped') setRun(entry, seat, { state: 'stopped', ...facts })
  else setRun(entry, seat, { state: 'limit', ...(result.resetsAt ? retryLater(entry, seat, result.resetsAt) : {}), ...facts })
  await save(entry)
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
  if (entry.council.state === 'stopped' || wait > MAX_TIMER_MS) return { resetsAt }
  const timer = setTimeout(() => enqueue(entry, seat), Math.max(wait, 0))
  timer.unref()
  entry.retries.set(seat, timer)
  return { resetsAt, retryAt: new Date(at).toISOString() }
}

/** Loads a council. A run that another process started is over, so its seat has no verdict and waits for a person. */
const open = async (id: string): Promise<Live | null> => {
  const known = live.get(id)
  if (known) return known
  const council = await readCouncil(id)
  if (!council) return null
  // Another request can have opened it while the file was read.
  const now = live.get(id)
  if (now) return now
  return { council: afterRestart(council), stops: new Map(), retries: new Map(), queue: [], saving: Promise.resolve() }
}

const afterRestart = (council: Council): Council => {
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
export const councilNow = async (id: string): Promise<Council | null> => (await open(id))?.council ?? null

export type NewCouncil = Pick<Council, 'page' | 'board' | 'title' | 'criteria' | 'decided'> & {
  seats: SeatSetup[]
  size: { width: number; height: number }
}

/** Starts a council review. It returns at once, and the pictures and the judges follow. */
export const startCouncil = async (base: string, { seats, size, ...input }: NewCouncil): Promise<Council> => {
  const council: Council = {
    ...input,
    id: newCouncilId(),
    createdAt: new Date().toISOString(),
    images: [],
    seats: seats.map((seat) => ({ ...seat, run: { state: 'waiting' } })),
    runs: 0,
    state: 'capturing',
  }
  const entry: Live = { council, stops: new Map(), retries: new Map(), queue: [], saving: Promise.resolve() }
  live.set(council.id, entry)
  await save(entry)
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
  await save(entry)
  return entry.council
}

/** Runs one seat again, with another agent or model when `setup` is given. A seat with a verdict or a running judge stays. */
export const runSeatAgain = async (id: string, seat: number, setup?: SeatSetup): Promise<Council | 'busy' | null> => {
  const entry = await open(id)
  const target = entry?.council.seats[seat]
  if (!entry || !target || entry.council.images.length === 0) return null
  if (target.run.state === 'done' || target.run.state === 'working' || target.run.state === 'waiting') return 'busy'
  live.set(id, entry)
  if (setup) entry.council.seats[seat] = { ...setup, run: target.run }
  enqueue(entry, seat)
  await entry.saving
  return entry.council
}
