import { mock } from 'bun:test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Climb, Council } from '../src/lib/council/council-types'

mock.module('../src/lib/council/evidence', () => ({
  captureBoard: async (_base: string, board: { name: string }, dir: string) => {
    mkdirSync(dir, { recursive: true })
    // The stand-in judge reads this text as the picture.
    writeFileSync(join(dir, 'light-1440.png'), readFileSync(join(design, `${board.name}.html`), 'utf8'))
    return ['light-1440.png']
  },
}))
const { councilNow, decideClimb, startCouncil } = await import('../src/lib/council/council-run')
const { roundChanges } = await import('../src/lib/council/council-versions')
const { filesAt } = await import('../src/lib/approved-versions')
const { addReply, listComments, upsertSession } = await import('../src/lib/comments-store')

const BOARD = (text: string) =>
  `<!DOCTYPE html><html><head><title>Team</title><script src="./support.js"></script></head><body><board>${text}</board></body></html>`

/** Scores the number in the board, and picks the version with the higher one. */
const JUDGE = `
const { readFileSync, readdirSync } = require('node:fs')
const score = (file) => Number(/score=(\\d+)/.exec(readFileSync(file, 'utf8'))[1])
const files = readdirSync('.').filter((name) => name.endsWith('.png'))
const a = files.find((name) => name.startsWith('a-'))
const b = files.find((name) => name.startsWith('b-'))
const answer = a && b
  ? { better: score(a) === score(b) ? 'same' : score(a) > score(b) ? 'A' : 'B', reason: 'It is easier to read.' }
  : { sentence: 'Fine.', scores: { Clarity: score(files[0]), Layout: 7, Trust: 7 }, overall: score(files[0]), findings: [], strengths: [] }
console.log(JSON.stringify({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: JSON.stringify(answer) }] } }))
`

let root: string
let design: string
const NAMES = ['PATH', 'IRSIM_DATA_DIR', 'IRSIM_DESIGN_DIR'] as const
const before = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]))

const until = async (id: string, check: (council: Council, climb: Climb) => boolean): Promise<Climb> => {
  for (let i = 0; i < 300; i++) {
    const council = await councilNow(id)
    if (council?.climb && check(council, council.climb)) return council.climb
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`not reached: ${JSON.stringify(await councilNow(id))}`)
}

const start = async (rounds: number, sessionId = 's1'): Promise<string> => {
  await upsertSession({ id: sessionId, label: 'Team page', cwd: root, agent: 'codex' } as never)
  const council = await startCouncil('http://localhost:1', {
    page: 'app',
    board: 'Team',
    title: 'Team',
    criteria: ['Clarity', 'Layout', 'Trust'].map((name) => ({ name, text: `${name} is good.` })),
    decided: [],
    seats: [{ agent: 'pi' }, { agent: 'pi' }, { agent: 'pi' }],
    size: { width: 1440, height: 900 },
    climb: { builder: { sessionId, title: 'Team page', agent: 'codex' }, rounds },
  })
  if (typeof council === 'string') throw new Error(council)
  return council.id
}

/** What the agent session does in a round: it changes the copy, then it answers. */
const build = async (id: string, round: number, score: number | null): Promise<string> => {
  const { copy, thread = '' } = await until(id, (_, climb) => climb.step === 'build' && climb.versions.length === round + 1 && climb.thread !== undefined)
  const prompt = (await listComments()).find((comment) => comment.id === thread)?.body ?? ''
  if (score !== null) writeFileSync(join(design, `${copy}.html`), BOARD(`score=${score}`))
  await addReply(thread, { author: 'claude', body: '- Made the button clear.\n2. Moved the notice.', session: 's1' })
  return prompt
}

const board = (name = 'Team') => readFileSync(join(design, `${name}.html`), 'utf8')

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'irsim-climb-test-'))
  design = join(root, 'design')
  mkdirSync(join(root, 'bin'))
  mkdirSync(design)
  process.env.PATH = `${join(root, 'bin')}:${before.PATH}`
  process.env.IRSIM_DATA_DIR = join(root, 'data')
  process.env.IRSIM_DESIGN_DIR = design
  writeFileSync(join(root, 'bin/pi'), `#!${process.execPath}\n${JUDGE}`)
  chmodSync(join(root, 'bin/pi'), 0o755)
  writeFileSync(join(design, 'Team.html'), BOARD('score=6'))
  const boards = [{ name: 'Team', title: 'Team', x: 0, y: 0, width: 1440, height: 900 }]
  writeFileSync(join(design, 'canvas.json'), JSON.stringify({ version: 1, bindings: {}, overrides: { colors: {}, radius: {}, type: {} }, pages: [{ id: 'app', title: 'App', boards }] }))
})
afterEach(() => {
  for (const name of NAMES) {
    if (before[name] === undefined) delete process.env[name]
    else process.env[name] = before[name]
  }
  rmSync(root, { recursive: true, force: true })
})

describe('a climb', () => {
  it('keeps a better round, goes back after a worse one, and changes the board only when asked', async () => {
    const id = await start(2)
    await build(id, 1, 8)
    const { copy } = await until(id, (_, climb) => climb.versions[1]?.result === 'kept')
    const prompt = await build(id, 2, 5)
    expect(prompt).toContain(`${copy}.html`)
    const done = await until(id, ({ state }) => state === 'done')
    expect(done.versions.map(({ result }) => result)).toEqual(['baseline', 'kept', 'reverted'])
    expect(done.versions[1]).toMatchObject({ changes: ['Made the button clear.', 'Moved the notice.'], picks: Array(3).fill({ choice: 'new' }) })
    expect(done.versions[2]?.why).toBe('most seats did not pick it, and Pi fell by 3, and Pi fell by 3, and Pi fell by 3')
    expect(done.end).toBe('budget')
    expect((await councilNow(id))?.runs).toBe(18)
    expect(board(copy)).toContain('score=8')
    expect(board()).toContain('score=6')
    expect(typeof (await decideClimb(id, '', { use: 2 }))).toBe('string')
    await decideClimb(id, '', { use: 1 })
    expect(board()).toContain('score=8')
    expect(board()).toContain('<title>Team</title>')
    expect(existsSync(join(design, `${copy}.html`))).toBe(false)

    // The rounds can still be compared, because the climb kept their files.
    const found = await roundChanges(id)
    expect(found).toMatchObject({ page: 'app', board: 'Team' })
    const rounds = found?.changes.boards ?? []
    expect(rounds.map(({ labels }) => labels)).toEqual([
      { before: 'Baseline', after: 'Round 1' },
      { before: 'Round 1', after: 'Round 2' },
    ])
    expect(rounds[1]?.about).toContain('Round 2 was reverted: most seats did not pick it')
    const refOf = (src = '') => src.split('/')[3] ?? ''
    const textOf = async (src?: string) => String(Buffer.from(((await filesAt(refOf(src)))?.get(`${copy}.html`) ?? '') as Uint8Array))
    expect(await textOf(rounds[1]?.before?.src)).toContain('score=8')
    expect(await textOf(rounds[1]?.after?.src)).toContain('score=5')
    expect(rounds[1]?.after).toMatchObject({ width: 1440, height: 900 })
    // A round with other files now is not the round that the ref names.
    expect(await filesAt(refOf(rounds[1]?.after?.src).replace(/.{12}$/, '000000000000'))).toBeNull()
    expect(await roundChanges('k_none')).toBeNull()
  }, 30_000)

  it('wakes an idle Codex for its prompt', async () => {
    const log = join(root, 'codex.log')
    writeFileSync(join(root, 'bin/codex'), `#!/bin/sh\nprintf '%s\\n' "$1 $2 $3" >> '${log}'\n`)
    chmodSync(join(root, 'bin/codex'), 0o755)
    const session = '01a2a31c-8d85-78f1-bb2b-373c13d6a9de'
    const id = await start(1, session)
    await until(id, (_, climb) => climb.thread !== undefined)
    for (let i = 0; i < 100 && !existsSync(log); i++) await new Promise((resolve) => setTimeout(resolve, 50))
    expect(readFileSync(log, 'utf8')).toBe(`queue --thread ${session}\n`)
  }, 30_000)

  it('pauses after two lost rounds, tells the agent what was lost, and stops at the goal', async () => {
    const id = await start(4)
    await build(id, 1, 5)
    await build(id, 2, 4)
    const paused = await until(id, ({ state }) => state === 'paused')
    expect(paused).toMatchObject({ lost: 2 })
    expect(paused.problem).toBeUndefined()
    await decideClimb(id, '', 'continue')
    expect(await build(id, 3, 9)).toContain('Do not make these changes again')
    expect((await until(id, ({ state }) => state === 'done')).end).toBe('goal')
  }, 30_000)

  it('pauses without a lost round when the agent changed nothing, and refuses a board that changed', async () => {
    const id = await start(1)
    await build(id, 1, null)
    const paused = await until(id, ({ state }) => state === 'paused')
    expect(paused.problem?.title).toBe('Codex changed nothing')
    expect(paused.lost).toBe(0)
    const first = paused.thread
    await decideClimb(id, '', 'continue')
    await until(id, (_, climb) => climb.thread !== undefined && climb.thread !== first)
    await build(id, 1, 7)
    await until(id, ({ state }) => state === 'done')
    writeFileSync(join(design, 'Team.html'), BOARD('score=1'))
    expect(await decideClimb(id, '', { use: 1 })).toContain('changed after the climb started')
    expect(board()).toContain('score=1')
    const { copy } = await until(id, () => true)
    await decideClimb(id, '', { use: 0 })
    expect(board()).toContain('score=1')
    expect(existsSync(join(design, `${copy}.html`))).toBe(false)
  }, 30_000)

  it('goes on after a restart of the server', async () => {
    const id = await start(1)
    await until(id, (_, climb) => climb.thread !== undefined)
    // A restart forgets what the process knew. The file is what stays.
    const live = (globalThis as unknown as { irsimCouncils: Map<string, { council: Council; saving: Promise<void> }> }).irsimCouncils
    const old = live.get(id)
    await old?.saving
    if (old) old.council.state = 'stopped'
    live.delete(id)
    expect((await councilNow(id, 'http://localhost:1'))?.climb?.step).toBe('build')
    await build(id, 1, 8)
    expect((await until(id, ({ state }) => state === 'done')).versions[1]?.result).toBe('kept')
  }, 30_000)
})
