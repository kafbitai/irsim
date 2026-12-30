import { describe, expect, it } from 'bun:test'
import { CHECK_DEFAULTS } from '../src/lib/design-rules.mjs'
import { buildPrompt, pickBrief, reviewBrief } from '../src/lib/council/brief'
import { parseRuleGroups } from '../src/lib/council/council-input'
import type { CouncilRules } from '../src/lib/council/council-types'
import { groupOfCheck } from '../src/lib/rule-groups'

describe('rule groups partition CHECK_DEFAULTS', () => {
  it('splits all 33 checks into lint 2, rendered 23, phone 6, and rtl 2', () => {
    const counts = { lint: 0, rendered: 0, phone: 0, rtl: 0 }
    for (const code of Object.keys(CHECK_DEFAULTS)) {
      counts[groupOfCheck(code)] += 1
    }
    expect(counts).toEqual({ lint: 2, rendered: 23, phone: 6, rtl: 2 })
    expect(counts.lint + counts.rendered + counts.phone + counts.rtl).toBe(33)
  })
})

describe('parseRuleGroups', () => {
  it('accepts undefined, deduplicates valid groups, and rejects invalid entries', () => {
    expect(parseRuleGroups(undefined)).toEqual([])
    expect(parseRuleGroups(['lint', 'phone', 'lint'])).toEqual(['lint', 'phone'])
    expect(typeof parseRuleGroups(['lint', 'invalid'])).toBe('string')
    expect(typeof parseRuleGroups('lint')).toBe('string')
  })
})

describe('council briefs include selected project rules', () => {
  const base = {
    title: 'Checkout',
    criteria: [{ name: 'Clarity', text: 'Clear purpose.' }],
    decided: ['Keep header fixed.'],
    images: ['light-1440.png'],
  }

  const projectRules: CouncilRules = {
    groups: ['lint', 'phone'],
    summary: 'Rules: 2 checks on, 0 off, 1 exception.',
    checks: [
      {
        code: 'board-raw-value',
        level: 'error',
        title: 'Use design tokens only',
        description: 'Use var(--token).',
      },
      {
        code: 'tap-size',
        level: 'warning',
        title: 'Tap target size',
        description: 'Keep targets large enough.',
        min: 44,
      },
    ],
    exceptions: [
      { check: 'board-raw-value', board: 'Checkout', match: '#fff', reason: 'Logo sample' },
    ],
  }

  it('omits project rules section when none are selected', () => {
    expect(reviewBrief(base)).not.toContain('Project rules to check')
    expect(pickBrief(base, ['a.png', 'b.png'])).not.toContain('Project rules to check')
    expect(buildPrompt(base, { file: 'Checkout.html', verdicts: [], lost: [] })).not.toContain(
      'Project rules to check',
    )
  })

  it('includes chosen checks and exceptions in reviewBrief, pickBrief, and buildPrompt', () => {
    const review = reviewBrief({ ...base, projectRules })
    expect(review).toContain('Project rules to check (2 active):')
    expect(review).toContain('board-raw-value [error]: Use design tokens only')
    expect(review).toContain('tap-size [warning] (min 44 px): Tap target size')
    expect(review).toContain('Known exceptions (do not take points off for these):')
    expect(review).toContain('board-raw-value on Checkout matching "#fff" — Logo sample')
    expect(review).not.toContain('rtl-side')

    const pick = pickBrief({ ...base, projectRules }, ['a.png', 'b.png'])
    expect(pick).toContain('Project rules to check (2 active):')
    expect(pick).toContain('Known exceptions')

    const prompt = buildPrompt(
      { ...base, projectRules },
      { file: 'Checkout.html', verdicts: [], lost: [] },
    )
    expect(prompt).toContain('Project rules to check (2 active):')
    expect(prompt).toContain('tap-size [warning] (min 44 px)')
  })
})
