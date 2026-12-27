import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { boardFileName } from '../board-file.mjs'
import { readCanvasPages } from '../canvas-pages'
import { targetOf } from '../check-route'
import { listComments, createPrompt, updateComment } from '../comments-store'
import { designDir } from '../design-dir'
import { boardVersion, designNow } from '../design-versions'
import { AGENT_NAMES } from '../agents'
import { boardHash, createVariants, discardVariants, isFailure, replaceBoard } from '../variants'
import { wakeForQueued } from '../wake-codex'
import { buildPrompt, pickBrief, reviewBrief } from './brief'
import { isAtGoal, isDropped, isKept, jobName, judgingSeats, keptIndex, movement, seatJob, type SeatJob, tooFewSeats, whyLost } from './climb-rule'
import { evidenceDir, seatLogDir, versionDir } from './council-store'
import { type Climb, type ClimbVersion, type Council, LOST_ROUNDS } from './council-types'
import { captureBoard } from './evidence'
import type { SeatWork } from './seat-work'
import { choiceSchema, readChoice, readVerdict, verdictSchema } from './verdict'

const POLL_MS = 1_000
const COPY = { label: 'Climb', part: 'Climb', direction: '' }

/** What the climb needs from the council that runs it. */
export type ClimbHost = {
  council: Council
  climb: Climb
  base: string
  save: () => Promise<void>
  /** Starts every seat that has work in this step. */
  startSeats: () => void
}

export type Builder = Climb['builder']

const openVersion = (seats: number, result: ClimbVersion['result']): ClimbVersion => ({
  result,
  images: [],
  changes: [],
  verdicts: Array.from({ length: seats }, () => null),
  picks: Array.from({ length: seats }, () => null),
  newIsA: Array.from({ length: seats }, () => Math.random() < 0.5),
})

/** Copies the board as a variant. The climb changes this copy and nothing else. */
export const newClimb = async (page: string, board: string, seats: number, builder: Builder, budget: number): Promise<Climb | string> => {
  const made = await createVariants({ page, board, copy: COPY })
  if (isFailure(made)) return made.error
  const copy = made.boards[0]?.name
  if (!copy) return 'The board could not be copied.'
  return {
    copy,
    original: (await boardHash(board)) ?? '',
    builder,
    budget,
    step: 'capture',
    versions: [openVersion(seats, 'baseline')],
    again: Array.from({ length: seats }, () => null),
    noise: 1,
    lost: 0,
  }
}

export const pause = (host: ClimbHost, title: string, text: string, again: 'capture' | 'ask' = 'ask'): void => {
  if (host.council.state !== 'running') return
  host.council.state = 'paused'
  host.climb.problem = { title, text, again }
  void host.save()
}

export const reasonOf = (error: unknown): string => (error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error))

/** Keeps the files of the copy as they are now, so the climb can come back to them. */
const keepFiles = async (id: string, copy: string, version: number): Promise<void> => {
  const files = boardVersion(await designNow(), copy)
  if (!files) throw new Error(`The copy ${copy} is not in the design folder any more.`)
  await Promise.all(
    [...files].map(async ([path, content]) => {
      const file = join(versionDir(id, version), path)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, content)
    }),
  )
}

const sourceOf = async (id: string, copy: string, version: number): Promise<string> => {
  const dir = versionDir(id, version)
  const file = boardFileName(dir, copy)
  if (!file) throw new Error('The files of this round are gone.')
  return readFile(join(dir, file), 'utf8')
}

/** Takes the pictures of the version that is open, then starts the seats. */
export const captureVersion = async (host: ClimbHost): Promise<void> => {
  const { council, climb } = host
  const index = climb.versions.length - 1
  const version = climb.versions[index]
  if (!version) return
  climb.step = 'capture'
  void host.save()
  try {
    const placed = (await readCanvasPages()).find(({ id }) => id === council.page)?.boards.find(({ name }) => name === climb.copy)
    if (!placed) throw new Error(`The copy ${climb.copy} is not on the page any more.`)
    await keepFiles(council.id, climb.copy, index)
    const images = await captureBoard(host.base, targetOf(climb.copy, placed), evidenceDir(council.id, index), Date.parse(council.createdAt))
    if (council.state !== 'running') return
    version.images = images
    climb.step = index === 0 ? 'baseline' : 'score'
    host.startSeats()
  } catch (error) {
    pause(host, index === 0 ? 'The board gave no pictures' : `Round ${index} gave no pictures`, reasonOf(error), index === 0 ? 'capture' : 'ask')
  }
}

/** Adds the next round and asks the agent session for its changes. */
export const askBuilder = async (host: ClimbHost): Promise<void> => {
  const { council, climb } = host
  const kept = keptIndex(climb)
  const problem = climb.problem && !climb.problem.title.endsWith('is not connected') ? climb.problem.text : undefined
  delete climb.problem
  delete climb.thread
  if (climb.versions.at(-1)?.result !== 'open') {
    climb.versions.push(openVersion(council.seats.length, 'open'))
    council.seats.forEach((seat, index) => {
      if (!isDropped(climb, index)) seat.run = { state: 'waiting' }
    })
  }
  climb.step = 'build'
  const file = boardFileName(designDir(), climb.copy)
  if (!file) return pause(host, 'The copy is gone', `${climb.copy} is not in the design folder any more.`)
  const lost = climb.versions.slice(kept + 1).flatMap(({ changes, why }) => (why ? [{ changes, why }] : []))
  const verdicts = judgingSeats(council, climb, kept)
    .map((seat) => climb.versions[kept]?.verdicts[seat] ?? null)
    .filter((verdict) => verdict !== null)
  const thread = await createPrompt({
    page: council.page,
    body: buildPrompt(council, { file, verdicts, lost, problem }),
    sessionId: climb.builder.sessionId,
    prompt: { scope: 'board', boards: [climb.copy] },
  })
  if (thread === 'no_session') {
    return pause(host, `${AGENT_NAMES[climb.builder.agent]} is not connected`, `The session "${climb.builder.title}" is closed. Open it again, then ask again.`)
  }
  climb.thread = thread.id
  if (council.state !== 'running') return dropPrompt(climb)
  await host.save()
  watchBuilder(host)
  void wakeForQueued(climb.builder.sessionId)
}

/** Takes back a prompt that no agent has yet. One that an agent works on ends in its session. */
export const dropPrompt = async (climb: Climb): Promise<void> => {
  const waiting = climb.thread && (await listComments({ status: 'queued' })).some(({ id }) => id === climb.thread)
  if (climb.thread && waiting) await updateComment(climb.thread, { status: 'resolved' })
}

const linesOf = (reply: string): string[] =>
  reply
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean)

/** Waits for the answer of the agent. The answer says that the copy is ready. */
export const watchBuilder = (host: ClimbHost): void => {
  const { council, climb } = host
  const thread = climb.thread
  const look = async (): Promise<void> => {
    if (council.state !== 'running' || climb.step !== 'build' || climb.thread !== thread) return
    const comment = (await listComments()).find(({ id }) => id === thread)
    const reply = comment?.replies.findLast(({ author }) => author === 'claude')
    if (!comment) return pause(host, 'The prompt is gone', 'Someone deleted it before the agent answered.')
    if (!reply && comment.status !== 'resolved') return again()
    await takeAnswer(host, reply?.body ?? '')
  }
  const again = () => void setTimeout(() => void look().catch(again), POLL_MS).unref()
  again()
}

const takeAnswer = async (host: ClimbHost, reply: string): Promise<void> => {
  const { council, climb } = host
  const version = climb.versions.at(-1)
  const file = boardFileName(designDir(), climb.copy)
  const now = file && (await readFile(join(designDir(), file), 'utf8'))
  if (council.state !== 'running' || !version) return
  if (now === (await sourceOf(council.id, climb.copy, keptIndex(climb)))) {
    const said = reply ? `It answered: "${reply}"` : 'It closed the prompt without an answer.'
    return pause(host, `${AGENT_NAMES[climb.builder.agent]} changed nothing`, said)
  }
  version.changes = linesOf(reply)
  await captureVersion(host)
}

/** Every seat is done with the step, so the next one starts. */
export const nextStep = async (host: ClimbHost): Promise<void> => {
  const { council, climb } = host
  const version = climb.versions.at(-1)
  if (!version) return
  if (climb.step === 'score') {
    climb.step = 'pick'
    return host.startSeats()
  }
  if (climb.step === 'pick') {
    const kept = isKept(climb)
    if (kept === null) return
    if (kept) climb.lost = 0
    else {
      const back = await sourceOf(council.id, climb.copy, keptIndex(climb))
      await writeFile(join(designDir(), boardFileName(designDir(), climb.copy) ?? `${climb.copy}.html`), back)
      climb.lost += 1
      version.why = whyLost(council, climb, climb.versions.length - 1)
    }
    version.result = kept ? 'kept' : 'reverted'
  }
  const last = climb.versions[keptIndex(climb)]
  const active = judgingSeats(council, climb)
  if (last && isAtGoal(last, active)) return finish(host, 'goal')
  if (climb.versions.length > climb.budget) return finish(host, 'budget')
  if (climb.lost >= LOST_ROUNDS) {
    council.state = 'paused'
    return host.save()
  }
  return askBuilder(host)
}

export const finish = async ({ council, climb, save }: ClimbHost, end: NonNullable<Climb['end']>): Promise<void> => {
  delete climb.problem
  // A round that never got its verdicts is neither kept nor lost. When too few seats remained after pictures, keep it as undecided.
  const open = climb.versions.at(-1)
  if (open?.result === 'open') {
    if (tooFewSeats(council, climb) && open.images.length > 0 && climb.versions.length > 1) {
      open.result = 'undecided'
      open.why = 'only 1 seat was left'
    } else {
      climb.versions.pop()
    }
  }
  climb.end = end
  council.state = 'done'
  await save()
}

/** Goes on after a pause: takes the pictures again, or asks the agent for the same or the next round. */
export const goOn = async (host: ClimbHost): Promise<void> => {
  const { council, climb } = host
  council.state = 'running'
  climb.lost = 0
  if (climb.problem?.again === 'capture') {
    delete climb.problem
    return captureVersion(host)
  }
  return askBuilder(host)
}

/** Puts a kept round on the board, or leaves the board as it is with 0. The copy goes away in both cases. */
export const useRound = async ({ council, climb, save }: ClimbHost, round: number): Promise<string | null> => {
  if (round !== 0) {
    if ((await boardHash(council.board)) !== climb.original)
      return `${council.title} changed after the climb started, so irsim did not replace it. Compare it with the copy ${climb.copy} on the canvas.`
    await replaceBoard(council.board, await sourceOf(council.id, climb.copy, round))
  }
  const failure = await discardVariants({ page: council.page, base: council.board, names: [climb.copy] })
  // A copy that someone already deleted is gone, as it should be.
  if (failure && failure.status !== 404) return failure.error
  climb.used = round
  await save()
  return null
}

const pickImages = async (council: Council, climb: Climb, seat: number, of: number, dir: string): Promise<string[]> => {
  const newIsA = climb.versions[of]?.newIsA[seat] ?? false
  await mkdir(dir, { recursive: true })
  const sides = [
    { letter: newIsA ? 'a' : 'b', index: of },
    { letter: newIsA ? 'b' : 'a', index: keptIndex(climb) },
  ].sort((one, two) => one.letter.localeCompare(two.letter))
  const paths: string[] = []
  for (const { letter, index } of sides) {
    for (const name of climb.versions[index]?.images ?? []) {
      const path = join(dir, `${letter}-${name}`)
      await copyFile(join(evidenceDir(council.id, index), name), path)
      paths.push(path)
    }
  }
  return paths
}

const pickWork = async (council: Council, climb: Climb, seat: number, job: SeatJob): Promise<SeatWork> => {
  const logDir = seatLogDir(council.id, seat, jobName(job))
  const images = await pickImages(council, climb, seat, job.of, join(logDir, 'images'))
  return {
    brief: pickBrief(council, images.map((path) => path.split(/[\\/]/).at(-1) ?? path)),
    images,
    schema: choiceSchema,
    logDir,
    parse: (value) => {
      const { better, reason } = readChoice(value)
      const version = climb.versions[job.of]
      if (!version) throw new Error('The round is gone.')
      const isNew = (better === 'A') === version.newIsA[seat]
      const seen = version.verdicts[seat]
      if (!seen) throw new Error('The scores of this seat are gone.')
      return () => {
        version.picks[seat] = { choice: better === 'same' ? 'same' : isNew ? 'new' : 'kept', reason }
        return seen
      }
    },
  }
}

/** The next run of a seat, or null when it has none in this step. */
export const climbWork = async (council: Council, climb: Climb, seat: number): Promise<SeatWork | null> => {
  const job = seatJob(climb, seat)
  if (!job) return null
  if (job.kind === 'pick') return pickWork(council, climb, seat, job)
  const version = climb.versions[job.of]
  if (!version) return null
  const criteria = council.criteria.map(({ name }) => name)
  return {
    brief: reviewBrief({ ...council, images: version.images }),
    images: version.images.map((name) => join(evidenceDir(council.id, job.of), name)),
    schema: verdictSchema(criteria),
    logDir: seatLogDir(council.id, seat, jobName(job)),
    parse: (value) => {
      const verdict = readVerdict(value, criteria)
      return () => {
        const first = version.verdicts[seat]
        if (!job.again || !first) return (version.verdicts[seat] = verdict)
        climb.again[seat] = verdict
        climb.noise = Math.max(climb.noise, movement(first, verdict))
        return first
      }
    },
  }
}

/** Another agent scores in its own way, so the seat starts over with the last kept version. */
export const forgetSeat = (climb: Climb, seat: number): void => {
  climb.again[seat] = null
  for (const version of climb.versions) {
    version.verdicts[seat] = null
    version.picks[seat] = null
  }
}
