import { mock } from 'bun:test'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Council } from '../src/lib/council/council-types'

let fails = false
mock.module('../src/lib/council/evidence', () => ({
  captureBoard: async (_base: string, _board: unknown, dir: string) => {
    if (fails) throw new Error('the board was not ready')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'light-1440.png'), 'png')
    return ['light-1440.png']
  },
}))
const { councilNow, decideClimb, dropSeat, runSeatAgain, skipSeat, startCouncil, stopCouncil } = await import('../src/lib/council/council-run')
const { latestCouncil, saveCouncil } = await import('../src/lib/council/council-store')
const { listComments, upsertSession } = await import('../src/lib/comments-store')
const { isAtGoal, isDropped, isKept, judgingSeats, tooFewSeats, whyLost } = await import('../src/lib/council/climb-rule')
const { climbRows, climbSeat } = await import('../src/canvas/council/climb-model')
const { codex } = await import('../src/lib/council/agents/codex')
const { POST } = await import('../src/app/api/council/route')

const criteria = ['Clarity', 'Layout', 'Trust'].map((name) => ({ name, text: `${name} is good.` }))
const VERDICT = { sentence: 'Good.', scores: { Clarity: 7, Layout: 7, Trust: 7 }, overall: 7, findings: [], strengths: [] }
const DONE = `out({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: ${JSON.stringify(JSON.stringify(VERDICT))} }] } })`
const LIMIT = `out({ type: 'turn.failed', error: { message: "You've hit your usage limit." } })\nprocess.exitCode = 1`

let root: string
const before = { PATH: process.env.PATH, IRSIM_DATA_DIR: process.env.IRSIM_DATA_DIR }

/** Puts a stand-in for an agent command on the PATH. No real agent runs in these tests. */
const standIn = (command: string, script: string) => {
  const file = join(root, 'bin', command)
  writeFileSync(file, `#!${process.execPath}\nconst out = (line) => console.log(JSON.stringify(line))\n${script}`)
  chmodSync(file, 0o755)
}

const start = () =>
  startCouncil('http://localhost:1', {
    page: 'app',
    board: 'Team',
    title: 'Team',
    criteria,
    decided: [],
    seats: [{ agent: 'pi' }, { agent: 'codex' }],
    size: { width: 1440, height: 900 },
  })

const until = async (id: string, check: (council: Council) => boolean): Promise<Council> => {
  for (let i = 0; i < 100; i++) {
    const council = await councilNow(id)
    if (council && check(council)) return council
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`not reached: ${JSON.stringify(await councilNow(id))}`)
}

beforeEach(() => {
  fails = false
  root = mkdtempSync(join(tmpdir(), 'irsim-council-test-'))
  mkdirSync(join(root, 'bin'))
  process.env.PATH = `${join(root, 'bin')}:${before.PATH}`
  process.env.IRSIM_DATA_DIR = join(root, 'data')
  standIn('pi', DONE)
})
afterEach(() => {
  process.env.PATH = before.PATH
  if (before.IRSIM_DATA_DIR === undefined) delete process.env.IRSIM_DATA_DIR
  else process.env.IRSIM_DATA_DIR = before.IRSIM_DATA_DIR
  rmSync(root, { recursive: true, force: true })
})

describe('a council review', () => {
  it('keeps the verdict that is in while another seat waits, and counts each start', async () => {
    standIn('codex', LIMIT)
    const { id } = await start()
    const waiting = await until(id, ({ state }) => state === 'waiting')
    expect(waiting.seats.map(({ run }) => run.state)).toEqual(['done', 'limit'])
    expect(await runSeatAgain(id, 0)).toBe('busy')
    await runSeatAgain(id, 1, { agent: 'pi', effort: 'high' })
    const done = await until(id, ({ state }) => state === 'done')
    expect(done.runs).toBe(3)
    expect(done.seats[1]).toMatchObject({ agent: 'pi', effort: 'high', run: { state: 'done' } })
    expect((await latestCouncil('app', 'Team'))?.id).toBe(id)
  })

  it('stops the judges that run and keeps the verdicts', async () => {
    standIn('codex', 'setInterval(() => {}, 1000)')
    const { id } = await start()
    await until(id, ({ seats }) => seats[0]?.run.state === 'done' && seats[1]?.run.state === 'working')
    await stopCouncil(id)
    const stopped = await until(id, ({ seats }) => seats[1]?.run.state === 'stopped')
    expect(stopped.state).toBe('stopped')
    expect(stopped.seats[0]?.run.state).toBe('done')
    expect(JSON.parse(readFileSync(join(root, 'data/council', id, 'council.json'), 'utf8')).state).toBe('stopped')
  })

  it('starts no judge when the board does not render', async () => {
    fails = true
    const { id } = await start()
    expect(await until(id, ({ state }) => state === 'failed')).toMatchObject({ runs: 0, problem: 'the board was not ready' })
  })

  it('gives a seat that worked during a restart no verdict', async () => {
    const council: Council = {
      id: 'k_old1',
      page: 'app',
      board: 'Team',
      title: 'Team',
      createdAt: '',
      criteria,
      decided: [],
      images: ['light-1440.png'],
      seats: [{ agent: 'pi', run: { state: 'done', verdict: { ...VERDICT, findings: [] } } }, { agent: 'codex', run: { state: 'working' } }],
      runs: 2,
      state: 'running',
    }
    await saveCouncil(council)
    const now = await councilNow('k_old1')
    expect(now?.state).toBe('waiting')
    expect(now?.seats.map(({ run }) => run.state)).toEqual(['done', 'failed'])
  })

  it('refuses a start from another machine or another site', async () => {
    const from = (headers: Record<string, string>) =>
      POST(new Request('http://localhost/api/council', { method: 'POST', headers, body: '{}' }))
    expect((await from({ host: 'box.example.com:3000' })).status).toBe(403)
    expect((await from({ host: 'localhost:3000', origin: 'https://example.com' })).status).toBe(403)
    expect((await from({ host: 'localhost:3000' })).status).toBe(400)
  })

  it('skips a failed seat in a review only when another verdict is in, and can run it again', async () => {
    standIn('codex', LIMIT)
    const { id } = await start()
    const waiting = await until(id, ({ state }) => state === 'waiting')
    expect(waiting.seats.map(({ run }) => run.state)).toEqual(['done', 'limit'])
    const done = await skipSeat(id, 1)
    expect(typeof done).toBe('object')
    expect((done as Council).state).toBe('done')
    expect((done as Council).seats[1]?.run.state).toBe('skipped')

    const rerun = await runSeatAgain(id, 1, { agent: 'pi', effort: 'high' })
    expect(rerun).not.toBe('busy')
    const finished = await until(id, ({ state, seats }) => state === 'done' && seats[1]?.run.state === 'done')
    expect(finished.seats[1]?.run.state).toBe('done')
  })

  it('refuses to skip the only failing seat in a review when no verdict is in', async () => {
    const council: Council = {
      id: 'k_none1',
      page: 'app',
      board: 'Team',
      title: 'Team',
      createdAt: '',
      criteria,
      decided: [],
      images: ['light-1440.png'],
      seats: [
        { agent: 'pi', run: { state: 'failed', message: 'boom' } },
        { agent: 'codex', run: { state: 'limit' } },
      ],
      runs: 2,
      state: 'waiting',
    }
    await saveCouncil(council)
    const refusal = await skipSeat('k_none1', 0)
    expect(typeof refusal).toBe('string')
  })
})

describe('climb seats, rules, and codex effort flag', () => {
  const verdict = (overall: number, scores = { Clarity: overall, Layout: overall, Trust: overall }) => ({
    sentence: 'ok',
    scores,
    overall,
    findings: [],
    strengths: [],
  })

  const makeClimbCouncil = (id: string, seats = 3): Council => ({
    id,
    page: 'app',
    board: 'Team',
    title: 'Team',
    createdAt: '2026-12-26T12:00:00.000Z',
    criteria,
    decided: [],
    images: [],
    seats: Array.from({ length: seats }, (_, i) => ({
      agent: (['codex', 'opencode', 'pi'] as const)[i] ?? 'pi',
      run: { state: 'done' as const, verdict: verdict(8) },
    })),
    runs: 6,
    state: 'waiting',
    climb: {
      copy: 'TeamClimb',
      original: 'abc',
      builder: { sessionId: 's_old', title: 'Old session', agent: 'claude-code' },
      budget: 4,
      step: 'pick',
      again: Array.from({ length: seats }, () => verdict(7)),
      noise: 1,
      lost: 0,
      versions: [
        {
          result: 'baseline',
          images: ['light-1440.png'],
          changes: [],
          verdicts: Array.from({ length: seats }, () => verdict(7)),
          picks: Array.from({ length: seats }, () => null),
          newIsA: Array.from({ length: seats }, () => true),
        },
        {
          result: 'open',
          images: ['light-1440.png'],
          changes: ['Fix button'],
          verdicts: Array.from({ length: seats }, () => verdict(8)),
          picks: Array.from({ length: seats }, () => ({ choice: 'new' as const, reason: 'better' })),
          newIsA: Array.from({ length: seats }, () => true),
        },
      ],
    },
  })

  it('keeps scores readable after skipping a seat and counts only judging seats', async () => {
    const council = makeClimbCouncil('k_skip1', 3)
    council.seats[1]!.run = { state: 'failed', message: 'pick failed' }
    const round = council.climb!.versions[1]!
    round.picks[1] = null
    round.verdicts[1] = verdict(4) // would be a drop if it counted
    await saveCouncil(council)

    const after = await skipSeat('k_skip1', 1)
    expect(typeof after).toBe('object')
    const updated = (await councilNow('k_skip1'))!
    const climb = updated.climb!
    expect(climb.versions[1]?.skipped?.[1]).toBe(true)
    // Score stays readable!
    expect(climb.versions[1]?.verdicts[1]?.overall).toBe(4)
    // Only the 2 judging seats count, and both picked new, with no drop among them.
    expect(judgingSeats(updated, climb, 1)).toEqual([0, 2])
    expect(isKept({ ...climb, versions: [climb.versions[0]!, { ...climb.versions[1]!, result: 'open' }] })).toBe(true)
    expect(whyLost(updated, climb, 1)).toBe('')
    expect(isAtGoal({ ...climb.versions[1]!, verdicts: [verdict(9), verdict(4), verdict(9)] }, [0, 2])).toBe(true)
  })

  it('requires 2 seats to decide, and disables skip or drop with 2 seats left', async () => {
    const council = makeClimbCouncil('k_two1', 2)
    council.seats[1]!.run = { state: 'failed', message: 'boom' }
    await saveCouncil(council)
    expect(tooFewSeats(council, council.climb!)).toBe(true)
    expect(typeof (await skipSeat('k_two1', 1))).toBe('string')
    expect(typeof (await dropSeat('k_two1', 1))).toBe('string')

    // Finish here on too few seats leaves the open round as undecided.
    const finished = await decideClimb('k_two1', 'http://localhost:1', 'finish')
    expect(typeof finished).toBe('object')
    expect((finished as Council).state).toBe('done')
    expect((finished as Council).climb?.versions[1]?.result).toBe('undecided')
  })

  it('allows dropping a seat from a 3-seat climb and bringing it back resets its scores', async () => {
    const council = makeClimbCouncil('k_drop1', 3)
    council.seats[1]!.run = { state: 'failed', message: 'boom' }
    council.climb!.versions[1]!.verdicts[1] = null
    council.climb!.versions[1]!.picks[1] = null
    await saveCouncil(council)

    const dropped = await dropSeat('k_drop1', 1)
    expect(typeof dropped).toBe('object')
    const now = (await councilNow('k_drop1'))!
    expect(now.climb?.dropped?.[1]).toBe(1)

    standIn('opencode', DONE)
    const back = await runSeatAgain('k_drop1', 1)
    expect(back).not.toBe('busy')
    const brought = (await councilNow('k_drop1'))!
    const climb = brought.climb!
    expect(climb.dropped?.[1]).toBeNull()
    expect(climb.again[1]).toBeNull()
    // Past round 1 keeps its dropped state and judging count, while round 2 is active again.
    expect(isDropped(climb, 1, 1)).toBe(true)
    expect(isDropped(climb, 1, 2)).toBe(false)
    expect(judgingSeats(brought, climb, 1)).toEqual([0, 2])
    expect(judgingSeats(brought, climb, 2)).toEqual([0, 1, 2])
    const rows = climbRows(brought, climb)
    expect(rows[0]?.scores[1]).toEqual({ now: '7', delta: '' })
    expect(rows[1]?.scores[1]).toEqual({ now: '', delta: 'Dropped' })
    expect(rows[1]?.pick).toBe('2 of 2 new')
    expect(rows[1]?.why).toBe('Kept. OpenCode was dropped')
  })

  it('passes --effort to codex exec instead of deprecated -c model_reasoning_effort', () => {
    const cmd = codex.start({
      dir: '/tmp/x',
      brief: 'hi',
      images: ['a.png'],
      schemaFile: '/tmp/x/answer.schema.json',
      schema: {},
      model: 'gpt-5',
      effort: 'high',
    })
    expect(cmd.args).toContain('--effort')
    expect(cmd.args).toContain('high')
    expect(cmd.args.join(' ')).not.toContain('model_reasoning_effort')
  })

  it('cancels pending usage-limit retry timers when skipping a seat', async () => {
    const at = new Date(Date.now() + 3 * 60 * 60_000)
    const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    const date = at.toLocaleDateString('en-US', { month: 'short' })
    const text = `You've hit your usage limit. Try again at ${date} ${at.getDate()}th, ${at.getFullYear()} ${time}.`
    standIn('codex', `out({ type: 'turn.failed', error: { message: ${JSON.stringify(text)} } })\nprocess.exitCode = 1`)
    const { id } = await start()
    await until(id, ({ state }) => state === 'waiting')
    const live = (globalThis as unknown as { irsimCouncils: Map<string, { retries: Map<number, ReturnType<typeof setTimeout>> }> }).irsimCouncils
    expect(live.get(id)?.retries.has(1)).toBe(true)
    await skipSeat(id, 1)
    expect(live.get(id)?.retries.has(1)).toBe(false)
  })

  it('brings back a dropped seat safely during build or pause and refuses skip or drop when stopped or paused', async () => {
    const paused = makeClimbCouncil('k_pauseguard', 3)
    paused.state = 'paused'
    paused.seats[1]!.run = { state: 'failed', message: 'old' }
    paused.climb!.dropped = [null, 1, null]
    paused.climb!.versions[1]!.result = 'reverted'
    paused.climb!.lost = 2
    await saveCouncil(paused)
    const backPaused = await runSeatAgain('k_pauseguard', 1)
    expect(typeof backPaused).toBe('object')
    expect((backPaused as Council).state).toBe('paused')
    expect((backPaused as Council).climb?.dropped?.[1]).toBeNull()
    expect(isDropped((backPaused as Council).climb!, 1)).toBe(false)
    expect(isDropped((backPaused as Council).climb!, 1, 1)).toBe(true)
    expect(climbSeat(backPaused as Council, (backPaused as Council).climb!, 1).text).toBe('Waiting')
    expect((backPaused as Council).seats[1]?.run.state).toBe('waiting')
    expect(await runSeatAgain('k_pauseguard', 1)).toBe('busy')
    expect(await runSeatAgain('k_pauseguard', 0)).toBe('busy')
    expect(typeof (await skipSeat('k_pauseguard', 1))).toBe('string')
    expect(typeof (await dropSeat('k_pauseguard', 1))).toBe('string')

    const stopped = makeClimbCouncil('k_stopguard', 3)
    stopped.state = 'stopped'
    stopped.seats[1]!.run = { state: 'stopped' }
    await saveCouncil(stopped)
    expect(typeof (await skipSeat('k_stopguard', 1))).toBe('string')
    expect(typeof (await dropSeat('k_stopguard', 1))).toBe('string')

    const building = makeClimbCouncil('k_buildguard', 3)
    building.state = 'running'
    building.climb!.step = 'build'
    building.climb!.dropped = [null, 1, null]
    await saveCouncil(building)
    const backBuilding = await runSeatAgain('k_buildguard', 1)
    expect(typeof backBuilding).toBe('object')
    expect((backBuilding as Council).state).toBe('running')
    expect((backBuilding as Council).seats[1]?.run.state).toBe('waiting')
    expect(await runSeatAgain('k_buildguard', 0)).toBe('busy')
  })

  it('resumes a paused climb with a new session without forwarding closed-session text and resets non-dropped seats', async () => {
    const design = join(root, 'design')
    mkdirSync(design, { recursive: true })
    writeFileSync(join(design, 'TeamClimb.html'), '<board>hi</board>')
    const oldDesign = process.env.IRSIM_DESIGN_DIR
    process.env.IRSIM_DESIGN_DIR = design
    try {
      await upsertSession({ id: 's_new', label: 'Fresh title', cwd: root, agent: 'pi' } as never)
      const council = makeClimbCouncil('k_resume1', 3)
      council.state = 'paused'
      council.seats[1]!.run = { state: 'failed', message: 'old failure' }
      council.climb!.step = 'pick'
      council.climb!.versions[1]!.result = 'reverted'
      council.climb!.versions[1]!.skipped = [false, true, false]
      council.climb!.problem = {
        title: 'Claude Code is not connected',
        text: 'The session "Old session" is closed. Open it again, then ask again.',
        again: 'ask',
      }
      await saveCouncil(council)

      const resumed = await decideClimb('k_resume1', 'http://localhost:1', 'continue', 's_new')
      expect(typeof resumed).toBe('object')
      const running = await until('k_resume1', ({ climb }) => climb?.thread !== undefined)
      expect(running.climb?.builder).toEqual({ sessionId: 's_new', title: 'Fresh title', agent: 'pi' })
      expect(running.seats[1]?.run.state).toBe('waiting')
      const prompt = (await listComments()).find(({ id }) => id === running.climb?.thread)?.body ?? ''
      expect(prompt).not.toContain('Old session')
      expect(prompt).not.toContain('is closed')
    } finally {
      if (oldDesign === undefined) delete process.env.IRSIM_DESIGN_DIR
      else process.env.IRSIM_DESIGN_DIR = oldDesign
    }
  })

  it('populates base when skipSeat, dropSeat, or runSeatAgain opens a council after restart', async () => {
    const council = makeClimbCouncil('k_base1', 3)
    council.seats[1]!.run = { state: 'failed', message: 'boom' }
    council.climb!.versions[1]!.picks[1] = null
    council.climb!.step = 'score'
    council.climb!.versions[1]!.verdicts[0] = null
    council.seats[0]!.run = { state: 'failed', message: 'also failed' }
    await saveCouncil(council)

    await skipSeat('k_base1', 1, 'http://localhost:4321')
    const live = (globalThis as unknown as { irsimCouncils: Map<string, { base: string }> }).irsimCouncils
    expect(live.get('k_base1')?.base).toBe('http://localhost:4321')
  })

  it('clears pending usage-limit retry timers when finishing a climb with too few seats', async () => {
    const at = new Date(Date.now() + 3 * 60 * 60_000)
    const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    const date = at.toLocaleDateString('en-US', { month: 'short' })
    const text = `You've hit your usage limit. Try again at ${date} ${at.getDate()}th, ${at.getFullYear()} ${time}.`
    standIn('codex', `out({ type: 'turn.failed', error: { message: ${JSON.stringify(text)} } })\nprocess.exitCode = 1`)
    const council = makeClimbCouncil('k_finretry', 2)
    council.seats[0]!.agent = 'pi'
    council.seats[1]!.agent = 'codex'
    council.seats[1]!.run = { state: 'failed', message: 'boom' }
    council.climb!.step = 'score'
    council.climb!.versions[1]!.verdicts[1] = null
    council.climb!.versions[1]!.picks = [null, null]
    mkdirSync(join(root, 'data/council/k_finretry/evidence/1'), { recursive: true })
    writeFileSync(join(root, 'data/council/k_finretry/evidence/1/light-1440.png'), 'png')
    await saveCouncil(council)

    await runSeatAgain('k_finretry', 1, undefined, 'http://localhost:1')
    await until('k_finretry', ({ state, seats }) => state === 'waiting' && seats[1]?.run.state === 'limit')
    const live = (globalThis as unknown as { irsimCouncils: Map<string, { retries: Map<number, ReturnType<typeof setTimeout>> }> }).irsimCouncils
    expect(live.get('k_finretry')?.retries.has(1)).toBe(true)

    const finished = await decideClimb('k_finretry', 'http://localhost:1', 'finish')
    expect(typeof finished).toBe('object')
    expect((finished as Council).state).toBe('done')
    expect(live.get('k_finretry')?.retries.size).toBe(0)
  })
})
