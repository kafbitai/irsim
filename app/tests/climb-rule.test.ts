import { describe, expect, it } from 'vitest'
import { dropsOf, isAtGoal, isKept, movement, seatJob, whyLost } from '../src/lib/council/climb-rule'
import type { Climb, ClimbVersion, Pick } from '../src/lib/council/council-types'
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
