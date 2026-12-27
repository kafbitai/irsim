import { describe, expect, it } from 'vitest'
import { climbCenter, climbGraph, climbRows, climbSteps, climbSummary, climbTone, rulesOf } from '../src/canvas/council/climb-model'
import { openSeat, toneOf } from '../src/canvas/council/model'
import { dropsOf, isAtGoal, isKept, movement, seatJob, tooFewSeats, whyLost } from '../src/lib/council/climb-rule'
import type { Climb, ClimbVersion, Council, Pick } from '../src/lib/council/council-types'
import type { Verdict } from '../src/lib/council/verdict'

const verdict = (clarity: number, overall = clarity, severity?: 'high'): Verdict => ({
  sentence: 'Fine.',
  scores: { Clarity: clarity },
  overall,
  findings: severity ? [{ criterion: 'Clarity', severity, evidence: '', defect: '', fix: '' }] : [],
  strengths: [],
})
const pick = (choice: Pick['choice']): Pick => ({ choice, reason: '' })
const version = (result: ClimbVersion['result'], verdicts: (Verdict | null)[], picks: (Pick | null)[] = []): ClimbVersion => ({
  result,
  images: [],
  changes: [],
  verdicts,
  picks,
  newIsA: [],
})
const seven = verdict(7)
const climb = (next: ClimbVersion, over: Partial<Climb> = {}): Climb => ({
  copy: 'TeamVariantClimb',
  original: '',
  builder: { sessionId: 's', title: 's', agent: 'codex' },
  budget: 4,
  step: 'pick',
  versions: [version('baseline', next.verdicts.map(() => seven)), next],
  again: next.verdicts.map(() => seven),
  noise: 1,
  lost: 0,
  ...over,
})
const NEW = pick('new')
const SAME = pick('same')
const KEPT = pick('kept')

describe('the rule that keeps a round', () => {
  it('needs more than half of the full council', () => {
    const three = [seven, seven, seven]
    expect(isKept(climb(version('open', three, [NEW, NEW, KEPT])))).toBe(true)
    expect(isKept(climb(version('open', three, [NEW, SAME, SAME])))).toBe(false)
    // Two of four is a tie.
    expect(isKept(climb(version('open', [seven, ...three], [NEW, NEW, KEPT, SAME])))).toBe(false)
  })

  it('allows a drop equal to the noise and no more, on each criterion', () => {
    const picks = [NEW, NEW]
    expect(isKept(climb(version('open', [verdict(6), seven], picks)))).toBe(true)
    expect(isKept(climb(version('open', [verdict(5, 7), seven], picks)))).toBe(false)
    expect(isKept(climb(version('open', [verdict(5, 7), seven], picks), { noise: 2 }))).toBe(true)
  })

  it('decides nothing while a verdict or a pick is missing', () => {
    expect(isKept(climb(version('open', [seven, null], [NEW, NEW])))).toBeNull()
    expect(isKept(climb(version('open', [seven, seven], [NEW, null])))).toBeNull()
  })

  it('says why a round was lost', () => {
    const next = version('open', [seven, verdict(7, 5)], [KEPT, NEW])
    expect(whyLost({ seats: [{ agent: 'codex' }, { agent: 'pi' }].map((seat) => ({ ...seat, run: { state: 'waiting' as const } })) as never }, climb(next), 1)).toBe(
      'most seats did not pick it, and Pi fell by 2',
    )
    expect(dropsOf(version('kept', [seven]), version('open', [verdict(4, 5)]), 1)).toEqual([{ seat: 0, criterion: 'Clarity', from: 7, to: 4 }])
  })
})

describe('the work of a seat', () => {
  it('scores the baseline twice, then each round once, then picks', () => {
    const start = climb(version('open', [null]), { again: [null], step: 'baseline' })
    start.versions = [version('baseline', [null], [null])]
    expect(seatJob(start, 0)).toEqual({ kind: 'score', of: 0 })
    start.versions[0]!.verdicts[0] = seven
    expect(seatJob(start, 0)).toEqual({ kind: 'score', of: 0, again: true })
    start.again[0] = seven
    expect(seatJob(start, 0)).toBeNull()
    start.versions.push(version('open', [null], [null]))
    start.step = 'score'
    expect(seatJob(start, 0)).toEqual({ kind: 'score', of: 1 })
    start.versions[1]!.verdicts[0] = seven
    expect(seatJob(start, 0)).toBeNull()
    start.step = 'pick'
    expect(seatJob(start, 0)).toEqual({ kind: 'pick', of: 1 })
  })

  it('measures the noise over all scores and knows the goal', () => {
    expect(movement(verdict(7, 7), verdict(4, 8))).toBe(3)
    expect(isAtGoal(version('kept', [verdict(3, 9), verdict(9)]))).toBe(true)
    expect(isAtGoal(version('kept', [verdict(9, 9, 'high'), verdict(9)]))).toBe(false)
    expect(isAtGoal(version('kept', [verdict(8), verdict(9)]))).toBe(false)
  })
})

describe('the climb history', () => {
  const history = climb(version('kept', [verdict(8)], [pick('new')]))
  history.versions.push({ ...version('reverted', [verdict(5)], [pick('kept')]), why: 'Pi fell by 3' }, version('open', [null], [null]))
  history.step = 'build'

  it('puts a kept round above, a reverted one below, and links each to the version it was judged against', () => {
    const { cards, links, height } = climbGraph(history, 220)
    const [baseline, kept, reverted, open] = cards.map(({ y }) => y) as [number, number, number, number]
    expect(kept).toBeLessThan(baseline)
    expect(reverted).toBeGreaterThan(kept)
    expect(open).toBeLessThan(kept)
    expect(Math.min(...cards.map(({ y }) => y))).toBeGreaterThanOrEqual(0)
    expect(Math.max(...cards.map(({ y }) => y)) + 150).toBeLessThanOrEqual(height)
    expect(links.map(({ path }) => path.split(' ')[0])).toEqual(['M158', 'M378', 'M378'])
    expect(cards.map(({ label }) => label)).toEqual(['Start', 'Kept', 'Reverted', 'Building'])
  })

  it('shows each score with its change from the version it was compared with', () => {
    const rows = climbRows({ state: 'running', seats: [{ agent: 'pi', run: { state: 'waiting' } }] } as unknown as Council, history)
    expect(rows.map(({ scores }) => scores[0])).toEqual([
      { now: '7', delta: '' },
      { now: '8', delta: '+1' },
      { now: '5', delta: '-3' },
      { now: '', delta: '' },
    ])
    expect(rows.map(({ pick, why }) => [pick, why])).toEqual([
      ['', 'Scored twice'],
      ['1 of 1 new', 'Kept'],
      ['0 of 1 new', 'Reverted: Pi fell by 3'],
      ['', 'Codex changes the copy'],
    ])
  })
})

describe('waiting, too-few, and board state alignment', () => {
  const councilOf = (seats: Council['seats'], next: Climb, state: Council['state'] = 'waiting'): Council => ({
    id: 'k_t1',
    page: 'app',
    board: 'Team',
    title: 'Team',
    createdAt: '',
    criteria: [{ name: 'Clarity', text: 'Clear.' }],
    decided: [],
    images: [],
    seats,
    runs: 6,
    state,
    climb: next,
  })

  it('does not treat 2 failed seats out of 3 active seats as tooFewSeats until one leaves', () => {
    const c = climb(
      { ...version('open', [seven, null, null], [null, null, null]), images: ['a.png'] },
      { step: 'score' },
    )
    const council = councilOf(
      [
        { agent: 'codex', run: { state: 'done', verdict: seven } },
        { agent: 'opencode', run: { state: 'failed', message: '401' } },
        { agent: 'pi', run: { state: 'limit' } },
      ],
      c,
    )
    expect(tooFewSeats(council, c)).toBe(false)
    expect(climbTone(council, c)).toEqual({ label: '2 seats failed', tone: 'danger' })
    expect(climbSummary(council, c).title).toBe('2 seats have no verdict')

    c.versions[1]!.skipped = [false, true, false]
    expect(tooFewSeats(council, c)).toBe(true)
    expect(climbTone(council, c)).toEqual({ label: 'Too few seats', tone: 'danger' })
  })

  it('ignores skipped or dropped climb seats in openSeat', () => {
    const c = climb(
      { ...version('open', [seven, null, null, seven], [null, null, null, null]), images: ['a.png'], skipped: [false, true, false, false] },
      { step: 'score' },
    )
    const council = councilOf(
      [
        { agent: 'codex', run: { state: 'done', verdict: seven } },
        { agent: 'opencode', run: { state: 'failed', message: 'old' } },
        { agent: 'pi', run: { state: 'limit' } },
        { agent: 'command-code', run: { state: 'done', verdict: seven } },
      ],
      c,
    )
    expect(openSeat(council)).toBe(2)
  })

  it('matches approved board states for undecided finish, baseline failure, and review-none', () => {
    const undecided = climb(
      { ...version('undecided', [seven, null, null], [null, null, null]), images: ['a.png'], skipped: [false, true, false], why: 'only 1 seat was left' },
      { step: 'score', end: 'person' },
    )
    const doneCouncil = councilOf(
      [
        { agent: 'codex', run: { state: 'done', verdict: seven } },
        { agent: 'opencode', run: { state: 'failed', message: 'a' } },
        { agent: 'pi', run: { state: 'failed', message: 'b' } },
      ],
      undecided,
      'done',
    )
    expect(climbSteps(doneCouncil, undecided).map(({ label, done }) => [label, done])).toEqual([
      ['Build', true],
      ['Capture', true],
      ['Score', false],
      ['Blind pick', false],
      ['Decide', false],
    ])
    expect(rulesOf(doneCouncil, undecided)).toEqual([])

    const baseFail: Climb = {
      ...climb(version('open', [seven, null, seven]), { step: 'baseline' }),
      versions: [{ ...version('baseline', [seven, null, seven]), images: ['a.png'] }],
    }
    const baseCouncil = councilOf(
      [
        { agent: 'codex', run: { state: 'done', verdict: seven } },
        { agent: 'opencode', run: { state: 'failed', message: 'boom' } },
        { agent: 'pi', run: { state: 'done', verdict: seven } },
      ],
      baseFail,
    )
    expect(climbCenter(baseCouncil, baseFail)).toEqual({ title: 'The baseline waits', text: '2 of 3 seats are done' })
    expect(climbSummary(baseCouncil, baseFail).text).toContain('The baseline waits, and the scores that are in stay.')

    const twoBase: Climb = {
      ...climb(version('open', [seven, null]), { step: 'baseline' }),
      versions: [{ ...version('baseline', [seven, null]), images: ['a.png'] }],
    }
    const twoBaseCouncil = councilOf(
      [
        { agent: 'codex', run: { state: 'done', verdict: seven } },
        { agent: 'opencode', run: { state: 'failed', message: 'boom' } },
      ],
      twoBase,
    )
    expect(climbSummary(twoBaseCouncil, twoBase).title).toBe('Too few seats for the baseline')

    const reviewNone: Council = {
      ...doneCouncil,
      climb: undefined,
      state: 'waiting',
      seats: [
        { agent: 'codex', run: { state: 'failed', message: 'a' } },
        { agent: 'opencode', run: { state: 'failed', message: 'b' } },
        { agent: 'pi', run: { state: 'limit' } },
      ],
    }
    expect(toneOf(reviewNone)).toEqual({ label: '3 seats failed', tone: 'danger' })
  })
})
