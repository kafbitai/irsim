import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mock } from 'bun:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BoardTarget, CheckResult } from '../src/lib/board-check'

const calls: string[][] = []
let answer = (target: BoardTarget): Partial<CheckResult> => ({ board: target.name })

const real = await import('../src/lib/board-check')
mock.module('../src/lib/board-check', () => ({
  ...real,
  checkBoards: async (_base: string, targets: BoardTarget[]): Promise<CheckResult[]> => {
    calls.push(targets.map((target) => target.name))
    return targets.map((target) => ({
      board: target.name,
      ok: true,
      ms: 1,
      errors: [],
      warnings: [],
      exceptions: [],
      ...answer(target),
    }))
  },
}))

const { POST: checkPage } = await import('../src/app/api/pages/[pageId]/check/route')
const { POST: checkBoard } = await import('../src/app/api/boards/[board]/check/route')

const saved = process.env.IRSIM_DESIGN_DIR
let root = ''
let design = ''

const writeBoard = (name: string, markup: string) =>
  writeFileSync(join(design, `${name}.html`), `<html><body><board>${markup}</board></body></html>`)

const writeRules = (exceptions: unknown[], checks: Record<string, string> = {}) =>
  writeFileSync(join(design, 'rules.json'), JSON.stringify({ version: 1, rules: [], checks, exceptions }))

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'checked-boards-'))
  design = join(root, 'design')
  mkdirSync(design)
  process.env.IRSIM_DESIGN_DIR = design
  writeBoard('Dialog', '<p>Dialog</p>')
  writeBoard('Orders', '<import name="Dialog"></import>')
  writeBoard('Leads', '<p>Leads</p>')
  writeBoard('Billing', '<p>Billing</p>')
  writeFileSync(
    join(design, 'canvas.json'),
    JSON.stringify({
      pages: [
        { id: 'sales', title: 'Sales', boards: [{ name: 'Dialog' }, { name: 'Orders' }, { name: 'Leads' }] },
        { id: 'money', title: 'Money', boards: [{ name: 'Billing' }] },
      ],
    }),
  )
  calls.length = 0
  answer = () => ({})
})

afterEach(() => {
  if (saved === undefined) delete process.env.IRSIM_DESIGN_DIR
  else process.env.IRSIM_DESIGN_DIR = saved
  rmSync(root, { recursive: true, force: true })
})

const page = async (rest?: 0 | 1, id = 'sales'): Promise<CheckResult[]> => {
  const query = rest === undefined ? '' : `?rest=${rest}`
  const response = await checkPage(new Request(`http://x:1/api/pages/${id}/check${query}`, { method: 'POST' }), {
    params: Promise.resolve({ pageId: id }),
  })
  return (await response.json()) as CheckResult[]
}

const board = (name: string) =>
  checkBoard(new Request(`http://x:1/api/boards/${name}/check`, { method: 'POST' }), {
    params: Promise.resolve({ board: name }),
  })

const leave = (...names: string[]) => {
  answer = (target) => (names.includes(target.name) ? { ok: false, notChecked: true } : {})
}

describe('the rest of a page check', () => {
  it('names the next call and then checks only the boards that were not reached', async () => {
    leave('Orders', 'Leads')
    const first = await page(0)
    expect(first.map((one) => one.board)).toEqual(['Dialog', 'sales'])
    expect(first[1]?.ok).toBe(false)
    expect(first[1]?.warnings).toEqual([
      'not checked: 2 of 3 boards, because the check stopped at its time limit. Next, call design_canvas {action: "check", page: "sales", rest: true} to check only these: Orders, Leads',
    ])

    leave('Leads')
    await page(1)
    leave()
    const last = await page(1)
    expect(calls).toEqual([['Dialog', 'Orders', 'Leads'], ['Orders', 'Leads'], ['Leads']])
    expect(last.map((one) => [one.board, one.ok])).toEqual([['Leads', true], ['sales', true]])
    expect(last[1]?.notes).toEqual([
      '2 of 3 boards did not change since their last check, so they were not checked again',
    ])
  })

  it('checks a board again when it or a board it imports changed, or the exceptions changed', async () => {
    await page(0)
    writeBoard('Dialog', '<p>Another dialog</p>')
    await page(1)
    writeRules([{ check: 'tap-size', board: 'Leads', reason: 'dense' }])
    await page(1)
    expect(calls.slice(1)).toEqual([['Dialog', 'Orders'], ['Dialog', 'Orders', 'Leads']])
  })

  it('starts again without rest, counts a check of one board, and names the skipped boards with problems', async () => {
    answer = () => ({ ok: false, warnings: ['tap-size: small'] })
    await board('Leads')
    answer = () => ({})
    const rest = await page(1)
    await page(0)
    expect(calls).toEqual([['Leads'], ['Dialog', 'Orders'], ['Dialog', 'Orders', 'Leads']])
    expect(rest.at(-1)?.notes).toEqual([
      '1 of 3 boards did not change since their last check, so they were not checked again. 1 of them had errors or warnings: Leads',
    ])
  })

  it('gives every name to a client that cannot ask for the rest', async () => {
    leave('Orders', 'Leads')
    expect((await page())[1]?.warnings[0]).toEndWith('Check them one by one: Orders, Leads')
  })
})

describe('exceptions that match nothing', () => {
  const unused = (results: CheckResult[]) =>
    results.flatMap((one) => one.warnings).map((line) => /exceptions\[(\d+)\].*matches nothing/.exec(line)?.[1])

  it('warns about the ones that no finding needed', async () => {
    writeRules([
      { check: 'text-contrast', board: '*', match: 'Dialog:12', reason: 'known' },
      { check: 'text-contrast', board: '*', match: 'Dialog:13', reason: 'known' },
      { check: 'text-contrast', board: 'Gone', reason: 'known' },
      { check: 'board-theme', board: 'Leads', reason: 'lint reports this one' },
    ])
    answer = (target) => (target.name === 'Orders' ? { exceptions: [0] } : {})
    const results = await page(0)
    expect(unused(results)).toEqual(['1', '2'])
    expect(results.at(-1)?.warnings[0]).toBe(
      'rules.json exceptions[1]: exception for text-contrast on * matching "Dialog:13" matches nothing (fix: remove this exception from design/rules.json, or correct it)',
    )
  })

  it('waits until every board it can apply to has a finished check', async () => {
    writeRules([
      { check: 'text-contrast', board: '*', match: 'Dialog:12', reason: 'known' },
      { check: 'text-contrast', board: '*', match: 'Save', reason: 'known' },
    ])
    answer = (target) => (target.name === 'Orders' ? { exceptions: undefined } : {})
    expect(unused(await page(0))).toEqual([])
    answer = () => ({})
    expect(unused(await page(0))).toEqual(['0'])
    expect(unused(await page(0, 'money'))).toEqual(['0', '1'])
  })

  it('says nothing about a check that is off', async () => {
    writeRules([{ check: 'text-contrast', board: 'Leads', reason: 'known' }], { 'text-contrast': 'off' })
    expect(unused(await page(0))).toEqual([])
  })

  it('checks a frame that renders another board with fixed props', async () => {
    writeFileSync(
      join(design, 'canvas.json'),
      JSON.stringify({
        pages: [
          {
            id: 'sales',
            title: 'Sales',
            boards: [
              { name: 'Leads' },
              { name: 'PanelAlt', board: 'Leads', props: { mode: 'alt' }, width: 390, height: 844 },
            ],
          },
        ],
      }),
    )
    const response = await checkBoard(
      new Request('http://x:1/api/boards/PanelAlt/check', { method: 'POST' }),
      { params: Promise.resolve({ board: 'PanelAlt' }) },
    )
    expect(response.status).toBe(200)
    expect(calls).toEqual([['PanelAlt']])
  })
})
