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
const { councilNow, runSeatAgain, startCouncil, stopCouncil } = await import('../src/lib/council/council-run')
const { latestCouncil, saveCouncil } = await import('../src/lib/council/council-store')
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
})
