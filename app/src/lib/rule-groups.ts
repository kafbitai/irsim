export type CheckGroupId = 'lint' | 'rendered' | 'phone' | 'rtl'
export type CheckLevel = 'error' | 'warning' | 'note' | 'off'

export const CHECK_LEVEL_OPTIONS: readonly { value: CheckLevel; label: string }[] = [
  { value: 'error', label: 'Error' },
  { value: 'warning', label: 'Warning' },
  { value: 'note', label: 'Note' },
  { value: 'off', label: 'Off' },
]

export const LINT_CHECK_IDS = new Set(['board-raw-value', 'board-theme'])

export const PHONE_CHECK_IDS = new Set([
  'crushed-bar',
  'sideways-scroll',
  'wrapped-label',
  'tight-targets',
  'tiny-text',
  'covered-content',
  'input-zoom',
  'phone-table',
])

export const RTL_CHECK_IDS = new Set(['rtl-side', 'rtl-text'])

export const RULE_GROUP_META: readonly {
  id: CheckGroupId
  label: string
  shortLabel: string
  note: string
}[] = [
  {
    id: 'lint',
    label: 'Lint checks',
    shortLabel: 'Lint',
    note: 'Tokens, light and dark theme',
  },
  {
    id: 'rendered',
    label: 'Rendered page checks',
    shortLabel: 'Rendered',
    note: 'Contrast, focus, accessible names, valid ARIA, tap targets, spacing',
  },
  {
    id: 'phone',
    label: 'Phone checks (430 px or less)',
    shortLabel: 'Phone',
    note: 'Nav bars, sideways scroll, wrapped labels, touch targets',
  },
  {
    id: 'rtl',
    label: 'RTL checks',
    shortLabel: 'RTL',
    note: 'Logical sides, direction, alignment, Arabic letter spacing',
  },
]

export const VALID_CHECK_GROUP_IDS = new Set<CheckGroupId>(['lint', 'rendered', 'phone', 'rtl'])

export const DEFAULT_COUNCIL_RULE_GROUPS: readonly CheckGroupId[] = ['lint', 'rendered', 'phone']

export const DEFAULT_TAP_MIN = 24
export const MIN_TAP_LIMIT = 1
export const MAX_TAP_LIMIT = 200

export const groupOfCheck = (code: string): CheckGroupId => {
  if (LINT_CHECK_IDS.has(code)) return 'lint'
  if (PHONE_CHECK_IDS.has(code)) return 'phone'
  if (RTL_CHECK_IDS.has(code)) return 'rtl'
  return 'rendered'
}

export const isCheckLevel = (value: unknown): value is CheckLevel =>
  value === 'error' || value === 'warning' || value === 'note' || value === 'off'
