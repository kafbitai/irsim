'use client'

import { useServerDown } from '../use-server-status'
import { useId, useMemo, useState } from 'react'
import type { ResolvedCheck, RuleException } from '../../lib/design-rules.mjs'
import type { ResolvedRulesWithDefaults } from '../../lib/rules-file'
import type { DesignRule, DesignRuleStatus } from '../../lib/design-system'
import { DUPLICATES_RULE, RULE_LEVELS } from '../../lib/design-system-text'
import {
  CHECK_LEVEL_OPTIONS,
  type CheckGroupId,
  type CheckLevel,
  DEFAULT_TAP_MIN,
  groupOfCheck,
  MAX_TAP_LIMIT,
  MIN_TAP_LIMIT,
  RULE_GROUP_META,
} from '../../lib/rule-groups'
import { cn, Input, MetaText, StatusText } from '../../ui'
import { Check, ChevronDown, Plus, SearchIcon } from '../../ui/icons'
import { PlainSelect } from '../../ui/plain-select'
import { BoardLinks } from './board-links'
import { plural } from './model'
import { Blank, BLANK_TEXT, Btn, FIELD, FieldError, LinkButton, LIST } from './parts'

const SHOWN_BOARDS = 5

export type RulesData = { rules: DesignRule[]; statuses: DesignRuleStatus[] }

export type CheckPatch = {
  check: string
  level?: CheckLevel
  min?: number
  reset?: boolean
}

export type NewException = {
  check: string
  board: string
  match: string
  reason: string
}

type FilterCategory = 'all' | CheckGroupId | 'agent'
type LevelFilter = 'all' | CheckLevel

const isRuleLinkedToCheck = (rule: DesignRule): boolean =>
  rule.id === 'use-design-tokens-only' ||
  rule.id === 'support-light-dark-themes' ||
  (rule.enforcement !== 'agent-only' && Boolean(rule.lintCode))

const LEVEL_SELECT_TONE: Record<CheckLevel, string> = {
  error: 'border-destructive text-destructive',
  warning: 'border-warning-foreground text-warning-foreground',
  note: 'border-info-foreground text-info-foreground',
  off: 'border-border-strong text-muted-foreground',
}

const LEVEL_FILTER_OPTIONS: { value: LevelFilter; label: string }[] = [
  { value: 'all', label: 'Level: All' },
  { value: 'error', label: 'Level: Error' },
  { value: 'warning', label: 'Level: Warning' },
  { value: 'note', label: 'Level: Note' },
  { value: 'off', label: 'Level: Off' },
]

const CHECK_LEVEL_SELECT_OPTIONS = CHECK_LEVEL_OPTIONS.map(({ value, label }) => ({ value, label }))

function Switch({ rule, onToggle }: { rule: DesignRule; onToggle: () => void }) {
  const serverDown = useServerDown()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={rule.enabled}
      aria-label={rule.title}
      disabled={serverDown}
      onClick={onToggle}
      className={cn(
        'inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border-0 p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        rule.enabled ? 'justify-end bg-primary' : 'bg-input',
      )}
    >
      <span className="size-5 rounded-full bg-card" />
    </button>
  )
}

/** What the check of one rule found: the count of boards, which opens the list of them. */
export function Findings({ status: { count, boards } }: { status: DesignRuleStatus }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  if (boards.length === 0) {
    return count > 0 ? (
      <span className="mt-1 block text-[13px]">{plural(count, 'problem')} found</span>
    ) : (
      <span className="mt-1 flex min-h-6 items-center gap-1.5 text-[13px] text-success-foreground">
        <Check aria-hidden="true" className="size-3.5 shrink-0" />
        No board breaks this rule
      </span>
    )
  }
  return (
    <>
      <LinkButton
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="mt-1 flex items-center gap-1"
        onClick={() => setOpen(!open)}
      >
        {boards.length === 1 ? '1 board breaks this rule' : `${boards.length} boards break this rule`}
        <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0', open && 'rotate-180')} />
      </LinkButton>
      {open ? (
        <div id={id}>
          <BoardLinks
            boards={boards}
            shown={SHOWN_BOARDS}
            label="Boards that break this rule"
            className="mt-1.5 mb-1 max-w-120 rounded-[8px] border border-border bg-surface px-3"
          />
        </div>
      ) : null}
    </>
  )
}

function TapLimitInput({
  value,
  disabled,
  onCommit,
}: {
  value: number
  disabled: boolean
  onCommit: (next: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  const [lastProp, setLastProp] = useState(value)
  const [invalid, setInvalid] = useState(false)

  if (value !== lastProp) {
    setLastProp(value)
    setDraft(String(value))
    setInvalid(false)
  }

  const commit = () => {
    const trimmed = draft.trim()
    if (!/^\d+$/.test(trimmed)) {
      setInvalid(true)
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isInteger(parsed) || parsed < MIN_TAP_LIMIT || parsed > MAX_TAP_LIMIT) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    if (parsed !== value) onCommit(parsed)
  }

  return (
    <label
      aria-label="Limit for tap-size"
      className={cn(
        'inline-flex h-8 items-center gap-1 rounded-[7px] border bg-surface px-2 text-xs tabular-nums max-sm:h-9',
        invalid ? 'border-destructive' : 'border-border-strong',
      )}
    >
      <input
        type="number"
        min={MIN_TAP_LIMIT}
        max={MAX_TAP_LIMIT}
        step={1}
        disabled={disabled}
        value={draft}
        aria-label="tap-size minimum px"
        aria-invalid={invalid || undefined}
        onChange={(event) => {
          setDraft(event.target.value)
          setInvalid(false)
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          }
          if (event.key === 'Escape') {
            setDraft(String(value))
            setInvalid(false)
          }
        }}
        className="h-full min-h-7 w-11 border-0 bg-transparent p-0 text-end font-semibold text-foreground outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <span className="text-muted-foreground">px</span>
    </label>
  )
}

function ExceptionsPanel({
  code,
  items,
  busy,
  onAdd,
  onRemove,
}: {
  code: string
  items: { exception: RuleException; index: number }[]
  busy: boolean
  onAdd: (entry: NewException) => Promise<void>
  onRemove: (index: number, exception: RuleException) => Promise<void>
}) {
  const serverDown = useServerDown()
  const formId = useId()
  const [adding, setAdding] = useState(false)
  const [board, setBoard] = useState('*')
  const [match, setMatch] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    if (serverDown) return
    const trimmedReason = reason.trim()
    if (!trimmedReason) {
      setError('Write a reason explaining why this exception exists.')
      return
    }
    setError(null)
    try {
      await onAdd({ check: code, board: board.trim() || '*', match: match.trim(), reason: trimmedReason })
      setBoard('*')
      setMatch('')
      setReason('')
      setAdding(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div
      role="region"
      aria-label={`Exceptions for ${code}`}
      className="mt-2.5 overflow-hidden rounded-[10px] border border-border bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs font-semibold">
        <span>
          {items.length} active {items.length === 1 ? 'exception' : 'exceptions'} for{' '}
          <span className="inline-flex items-center rounded-[6px] border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
            {code}
          </span>
        </span>
        <span className="text-[11px] font-normal text-muted-foreground">Stored in design/rules.json</span>
      </div>
      {items.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {items.map(({ exception, index }) => (
            <li
              key={`${exception.check}-${exception.board ?? '*'}-${exception.match ?? ''}-${index}`}
              className="flex items-start justify-between gap-3 border-b border-border px-3 py-2.5 text-xs last:border-b-0 max-sm:flex-wrap"
            >
              <div className="min-w-0 flex-1">
                {exception.match ? (
                  <span className="block font-mono text-[11px] font-semibold text-foreground wrap-anywhere">
                    {exception.match}
                  </span>
                ) : null}
                <span className="mt-0.5 block text-[12px] leading-[17px] text-foreground wrap-anywhere">
                  {exception.reason || '(no reason provided)'}
                </span>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span>Board: {exception.board || '*'}</span>
                  <span>·</span>
                  <span>in rules.json</span>
                </div>
              </div>
              <Btn
                disabled={busy || serverDown}
                aria-label={`Remove exception ${exception.match || exception.reason || index + 1}`}
                className="h-7 shrink-0 px-2.5 text-xs max-sm:h-9"
                onClick={() => void onRemove(index, exception)}
              >
                Remove
              </Btn>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 border-b border-border px-3 py-2.5 text-xs text-muted-foreground">
          No exceptions for this check yet.
        </p>
      )}
      {adding ? (
        <div className="flex flex-col gap-2.5 border-t border-border bg-card p-3">
          <div className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
            <div>
              <label htmlFor={`${formId}-board`} className="mb-1 block text-xs font-medium">
                Board
              </label>
              <Input
                id={`${formId}-board`}
                value={board}
                placeholder="* (all boards)"
                onChange={(event) => setBoard(event.target.value)}
                className={cn(FIELD, 'h-8 text-xs')}
              />
            </div>
            <div>
              <label htmlFor={`${formId}-match`} className="mb-1 block text-xs font-medium">
                Match (optional)
              </label>
              <Input
                id={`${formId}-match`}
                value={match}
                placeholder="e.g. BoardName:42"
                onChange={(event) => setMatch(event.target.value)}
                className={cn(FIELD, 'h-8 text-xs')}
              />
            </div>
          </div>
          <div>
            <label htmlFor={`${formId}-reason`} className="mb-1 block text-xs font-medium">
              Reason (required)
            </label>
            <Input
              id={`${formId}-reason`}
              value={reason}
              invalid={error !== null}
              aria-describedby={error ? `${formId}-err` : undefined}
              placeholder="Explain why this exception is kept"
              onChange={(event) => {
                setReason(event.target.value)
                if (error) setError(null)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void submit()
                }
              }}
              className={cn(FIELD, 'h-8 text-xs')}
            />
            {error ? <FieldError id={`${formId}-err`}>{error}</FieldError> : null}
          </div>
          <div className="flex items-center justify-end gap-2">
            <Btn
              disabled={busy}
              className="h-7 px-2.5 text-xs max-sm:h-9"
              onClick={() => {
                setAdding(false)
                setError(null)
              }}
            >
              Cancel
            </Btn>
            <Btn
              tone="solid"
              disabled={busy || serverDown}
              className="h-7 px-2.5 text-xs max-sm:h-9"
              onClick={() => void submit()}
            >
              Save exception
            </Btn>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
          <span className="text-xs text-muted-foreground">
            Exceptions require a reason. Unused exceptions trigger a lint warning.
          </span>
          <Btn
            disabled={busy}
            className="h-7.5 px-2.5 text-xs max-sm:h-9"
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden="true" className="size-3.5" />
            Add exception
          </Btn>
        </div>
      )}
    </div>
  )
}

const wcagText = (criteria: string[]): string => `WCAG ${criteria.join(', ')}`

function CheckRow({
  code,
  entry,
  defaultLevel,
  status,
  exceptions,
  busy,
  onPatch,
  onAddException,
  onRemoveException,
}: {
  code: string
  entry: ResolvedCheck
  defaultLevel: CheckLevel
  status?: DesignRuleStatus | undefined
  exceptions: { exception: RuleException; index: number }[]
  busy: boolean
  onPatch: (patch: CheckPatch) => void
  onAddException: (entry: NewException) => Promise<void>
  onRemoveException: (index: number, exception: RuleException) => Promise<void>
}) {
  const serverDown = useServerDown()
  const [excOpen, setExcOpen] = useState(false)
  const [boardsOpen, setBoardsOpen] = useState(false)
  const boardsId = useId()
  const levelId = useId()
  const isTapSize = code === 'tap-size'
  const tapMin =
    isTapSize && typeof entry.min === 'number' && Number.isFinite(entry.min) ? entry.min : DEFAULT_TAP_MIN
  const isOverridden =
    entry.level !== defaultLevel || (isTapSize && tapMin !== DEFAULT_TAP_MIN)
  const off = entry.level === 'off'
  const boards = status?.boards ?? []
  const findingCount = status?.count ?? 0

  return (
    <li className="flex items-start gap-4 border-t border-border px-4 py-3.5 first:border-t-0 hover:bg-accent/40 max-sm:flex-wrap max-sm:gap-x-3 max-sm:gap-y-2.5 max-sm:px-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className={cn('font-medium wrap-anywhere', off && 'text-muted-foreground')}>
            {entry.title}
          </span>
          <span className="inline-flex items-center rounded-[6px] border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] leading-4 font-medium whitespace-nowrap text-muted-foreground">
            {code}
          </span>
          {isOverridden ? (
            <StatusText>Overridden</StatusText>
          ) : null}
        </div>
        {entry.description ? (
          <span className="mt-0.5 block text-[13px] leading-[18px] text-muted-foreground wrap-anywhere">
            {entry.description}
          </span>
        ) : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs">
          {!off && boards.length > 0 ? (
            <LinkButton
              aria-expanded={boardsOpen}
              aria-controls={boardsOpen ? boardsId : undefined}
              className="flex min-h-6 items-center gap-1 text-xs"
              onClick={() => setBoardsOpen((open) => !open)}
            >
              {boards.length === 1 ? '1 board breaks this rule' : `${boards.length} boards break this rule`}
              <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0', boardsOpen && 'rotate-180')} />
            </LinkButton>
          ) : !off && findingCount > 0 ? (
            <span className="flex min-h-6 items-center text-xs text-foreground">
              {plural(findingCount, 'problem')} found
            </span>
          ) : !off && status ? (
            <span className="flex min-h-6 items-center gap-1.5 text-xs text-success-foreground">
              <Check aria-hidden="true" className="size-3.5 shrink-0" />
              0 findings
            </span>
          ) : null}
          <LinkButton
            aria-expanded={excOpen}
            className="flex min-h-6 items-center gap-1 text-xs"
            onClick={() => setExcOpen((open) => !open)}
          >
            {exceptions.length === 0
              ? 'Exceptions'
              : plural(exceptions.length, 'exception')}
            <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0', excOpen && 'rotate-180')} />
          </LinkButton>
          {entry.wcag ? <MetaText>{wcagText(entry.wcag)}</MetaText> : null}
        </div>
        {boardsOpen && boards.length > 0 ? (
          <div id={boardsId}>
            <BoardLinks
              boards={boards}
              shown={SHOWN_BOARDS}
              label="Boards that break this rule"
              className="mt-1.5 mb-1 max-w-120 rounded-[8px] border border-border bg-surface px-3"
            />
          </div>
        ) : null}
        {excOpen ? (
          <ExceptionsPanel
            code={code}
            items={exceptions}
            busy={busy}
            onAdd={onAddException}
            onRemove={onRemoveException}
          />
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2 max-sm:order-9 max-sm:basis-full max-sm:flex-wrap max-sm:pt-1">
        {isTapSize ? (
          <TapLimitInput
            value={tapMin}
            disabled={busy || serverDown}
            onCommit={(min) => onPatch({ check: code, min })}
          />
        ) : null}
        <PlainSelect
          id={levelId}
          aria-label={`Level for ${code}`}
          value={entry.level}
          options={CHECK_LEVEL_SELECT_OPTIONS}
          disabled={busy || serverDown}
          onChange={(next) => onPatch({ check: code, level: next as CheckLevel })}
          className={cn(
            'h-8 w-auto min-w-24 rounded-[7px] px-2.5 text-xs font-medium max-sm:h-9',
            LEVEL_SELECT_TONE[entry.level],
          )}
        />
        {isOverridden ? (
          <Btn
            disabled={busy || serverDown}
            aria-label={`Reset ${code} to default`}
            className="h-8 px-2.5 text-xs max-sm:h-9"
            onClick={() => onPatch({ check: code, reset: true })}
          >
            Reset
          </Btn>
        ) : null}
      </div>
    </li>
  )
}

export function RulesTab({
  data,
  resolved,
  duplicates,
  saveState = 'saved',
  onToggle,
  onEdit,
  onNew,
  onAddStarters,
  onReviewDuplicates,
  onUpdateCheck,
  onAddException,
  onRemoveException,
}: {
  data: RulesData
  resolved: ResolvedRulesWithDefaults
  /** The count of repeated elements, or null while it is unknown. */
  duplicates: number | null
  saveState?: 'saved' | 'saving' | 'error'
  onToggle: (rule: DesignRule) => void
  onEdit: (rule: DesignRule) => void
  onNew: () => void
  onAddStarters: () => void
  onReviewDuplicates: () => void
  onUpdateCheck: (patch: CheckPatch) => void
  onAddException: (entry: NewException) => Promise<void>
  onRemoveException: (index: number, exception: RuleException) => Promise<void>
}) {
  const serverDown = useServerDown()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<FilterCategory>('all')
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('all')
  const levelFilterId = useId()

  const { rules, statuses } = data
  const checkEntries = useMemo(() => Object.entries(resolved.checks), [resolved.checks])
  const agentRules = useMemo(() => rules.filter((rule) => !isRuleLinkedToCheck(rule)), [rules])

  const countsByGroup = useMemo(() => {
    const counts: Record<CheckGroupId, number> = { lint: 0, rendered: 0, phone: 0, rtl: 0 }
    for (const [code] of checkEntries) counts[groupOfCheck(code)] += 1
    return counts
  }, [checkEntries])

  const levelCounts = useMemo(() => {
    const counts: Record<CheckLevel, number> = { error: 0, warning: 0, note: 0, off: 0 }
    for (const [, entry] of checkEntries) counts[entry.level] += 1
    return counts
  }, [checkEntries])

  const exceptionsByCheck = useMemo(() => {
    const map = new Map<string, { exception: RuleException; index: number }[]>()
    resolved.exceptions.forEach((exception, index) => {
      const list = map.get(exception.check) ?? []
      list.push({ exception, index })
      map.set(exception.check, list)
    })
    return map
  }, [resolved.exceptions])

  const normalizedQuery = query.trim().toLowerCase()
  const matchesQuery = (texts: (string | undefined)[]) =>
    !normalizedQuery || texts.some((text) => text?.toLowerCase().includes(normalizedQuery))

  const ruleLevelOf = (rule: DesignRule): CheckLevel => {
    if (!rule.enabled) return 'off'
    if (rule.severity === 'error') return 'error'
    if (rule.severity === 'guidance') return 'note'
    return 'warning'
  }

  const visibleGroups = useMemo(
    () =>
      RULE_GROUP_META.map((group) => {
        if (category !== 'all' && category !== group.id) {
          return { ...group, total: countsByGroup[group.id], items: [] as [string, ResolvedCheck][] }
        }
        const items = checkEntries.filter(([code, entry]) => {
          if (groupOfCheck(code) !== group.id) return false
          if (levelFilter !== 'all' && entry.level !== levelFilter) return false
          return matchesQuery([code, entry.title, entry.description, entry.wcag && wcagText(entry.wcag)])
        })
        return { ...group, total: countsByGroup[group.id], items }
      }).filter((group) => group.items.length > 0),
    [category, checkEntries, countsByGroup, levelFilter, normalizedQuery],
  )

  const visibleAgentRules = useMemo(() => {
    if (category !== 'all' && category !== 'agent') return []
    return agentRules.filter((rule) => {
      if (levelFilter !== 'all' && ruleLevelOf(rule) !== levelFilter) return false
      return matchesQuery([rule.id, rule.title, rule.description])
    })
  }, [agentRules, category, levelFilter, normalizedQuery])

  const nothingShown = visibleGroups.length === 0 && visibleAgentRules.length === 0
  const busy = saveState === 'saving'

  const found = (rule: DesignRule) => {
    if (!rule.enabled) return null
    if (rule.id === DUPLICATES_RULE) {
      return duplicates ? (
        <LinkButton className="mt-1" onClick={onReviewDuplicates}>
          {plural(duplicates, 'duplicate')} found
        </LinkButton>
      ) : null
    }
    const status = statuses.find((one) => one.ruleId === rule.id)
    return status ? <Findings status={status} /> : null
  }

  const statusByCheck = useMemo(() => {
    const map = new Map<string, DesignRuleStatus>()
    for (const rule of rules) {
      const code = rule.lintCode
      if (!code) continue
      const status = statuses.find((one) => one.ruleId === rule.id)
      if (status) map.set(code, status)
    }
    return map
  }, [rules, statuses])

  const filterPills: { id: FilterCategory; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: checkEntries.length },
    { id: 'lint', label: 'Lint', count: countsByGroup.lint },
    { id: 'rendered', label: 'Rendered', count: countsByGroup.rendered },
    { id: 'phone', label: 'Phone', count: countsByGroup.phone },
    { id: 'rtl', label: 'RTL', count: countsByGroup.rtl },
    { id: 'agent', label: 'Agent', count: agentRules.length },
  ]

  if (rules.length === 0 && checkEntries.length === 0) {
    return (
      <div className="mt-6">
        <Blank
          title="No rules yet"
          actions={
            <>
              <Btn tone="solid" disabled={serverDown} onClick={onNew}>
                <Plus aria-hidden="true" />
                New rule
              </Btn>
              <Btn disabled={serverDown} onClick={onAddStarters}>Add the 5 starter rules</Btn>
            </>
          }
        >
          <p className={BLANK_TEXT}>
            Write down what every board must follow, for example which colors to use or how a dialog
            looks. Agents read the rules before they draw.
          </p>
        </Blank>
      </div>
    )
  }

  return (
    <>
      <div className="mt-6 mb-4 flex min-h-8.5 items-center gap-4 max-sm:my-4 max-sm:flex-wrap max-sm:gap-2.5">
        <p className="m-0 min-w-0 flex-1 text-[13px] text-muted-foreground max-sm:basis-full">
          Agents read these rules and automatic checks run on every board. Changes write to{' '}
          <span className="font-mono text-xs">design/rules.json</span>.
        </p>
        <Btn tone="solid" className="max-sm:ms-auto" disabled={serverDown} onClick={onNew}>
          <Plus aria-hidden="true" />
          New rule
        </Btn>
      </div>

      <div
        role="status"
        aria-label="Rules summary"
        className="mb-4 flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-[10px] border border-border bg-card px-3.5 py-2.5 text-[13px] tabular-nums max-sm:gap-x-2.5 max-sm:text-xs"
      >
        <span className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap">
          {plural(checkEntries.length, 'check')}
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <i className="size-2 shrink-0 rounded-full bg-destructive" aria-hidden="true" />
          {plural(levelCounts.error, 'error')}
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <i className="size-2 shrink-0 rounded-full bg-warning-foreground" aria-hidden="true" />
          {plural(levelCounts.warning, 'warning')}
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <i className="size-2 shrink-0 rounded-full bg-info-foreground" aria-hidden="true" />
          {plural(levelCounts.note, 'note')}
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <i className="size-2 shrink-0 rounded-full bg-input" aria-hidden="true" />
          {levelCounts.off} off
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
          · {plural(resolved.exceptions.length, 'exception')}
        </span>
        <span className="ms-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground max-sm:ms-0 max-sm:basis-full">
          {saveState === 'saving' ? (
            'Saving to design/rules.json…'
          ) : saveState === 'error' ? (
            <span className="text-destructive">Could not save</span>
          ) : (
            <>
              <Check aria-hidden="true" className="size-3.5 shrink-0 text-success-foreground" />
              Saved to design/rules.json
            </>
          )}
        </span>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-48 flex-1 sm:max-w-70 max-sm:basis-full">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={query}
            placeholder="Search checks or rules"
            aria-label="Search checks or rules"
            onChange={(event) => setQuery(event.target.value)}
            className={cn(FIELD, 'h-8.5 w-full ps-8.5')}
          />
        </div>
        <div
          role="group"
          aria-label="Filter by category"
          className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-[10px] border border-border bg-card p-[3px] max-sm:w-full"
        >
          {filterPills.map((pill) => (
            <button
              key={pill.id}
              type="button"
              aria-pressed={category === pill.id}
              onClick={() => setCategory(pill.id)}
              className={cn(
                'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] border-0 px-2.5 text-xs whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring max-sm:h-8',
                category === pill.id
                  ? 'bg-secondary font-semibold text-foreground'
                  : 'bg-transparent font-medium text-muted-foreground hover:text-foreground',
              )}
            >
              {pill.label}
              <span className="font-normal text-muted-foreground tabular-nums">{pill.count}</span>
            </button>
          ))}
        </div>
        <PlainSelect
          id={levelFilterId}
          aria-label="Filter by level"
          value={levelFilter}
          options={LEVEL_FILTER_OPTIONS}
          onChange={(next) => setLevelFilter(next as LevelFilter)}
          className="h-8.5 w-auto min-w-30 rounded-[8px] px-2.5 text-xs max-sm:h-9"
        />
      </div>

      {nothingShown ? (
        <Blank
          title="No checks or rules match"
          actions={
            <Btn
              onClick={() => {
                setQuery('')
                setCategory('all')
                setLevelFilter('all')
              }}
            >
              Clear filters
            </Btn>
          }
        >
          <p className={BLANK_TEXT}>Try a different search, category, or level filter.</p>
        </Blank>
      ) : null}

      {visibleGroups.map((group) => (
        <section key={group.id} className="mb-6">
          <div className="mb-2.5 flex items-baseline justify-between gap-2">
            <h2 className="m-0 text-sm leading-5 font-semibold">{group.label}</h2>
            <span className="text-xs text-muted-foreground tabular-nums">
              {group.items.length === group.total
                ? plural(group.total, 'check')
                : `Showing ${group.items.length} of ${group.total}`}
            </span>
          </div>
          <ul className={LIST}>
            {group.items.map(([code, entry]) => (
              <CheckRow
                key={code}
                code={code}
                entry={entry}
                defaultLevel={resolved.defaultLevels[code] ?? 'warning'}
                status={statusByCheck.get(code)}
                exceptions={exceptionsByCheck.get(code) ?? []}
                busy={busy}
                onPatch={onUpdateCheck}
                onAddException={onAddException}
                onRemoveException={onRemoveException}
              />
            ))}
          </ul>
        </section>
      ))}

      {visibleAgentRules.length > 0 ? (
        <section className="mb-6">
          <div className="mb-2.5 flex items-baseline justify-between gap-2">
            <h2 className="m-0 text-sm leading-5 font-semibold">Agent-only rules</h2>
            <span className="text-xs text-muted-foreground tabular-nums">
              {plural(visibleAgentRules.length, 'rule')}
            </span>
          </div>
          <ul className={LIST}>
            {visibleAgentRules.map((rule) => (
              <li
                key={rule.id}
                className="flex items-start gap-4 border-t border-border px-4 py-3.5 first:border-t-0 hover:bg-accent/40 max-sm:flex-wrap max-sm:gap-x-3 max-sm:gap-y-2.5 max-sm:px-3"
              >
                <Switch rule={rule} onToggle={() => onToggle(rule)} />
                <div className="min-w-0 flex-1">
                  <span
                    className={cn(
                      'block font-medium wrap-anywhere',
                      !rule.enabled && 'text-muted-foreground',
                    )}
                  >
                    {rule.title}
                  </span>
                  <span className="block text-[13px] leading-[18px] text-muted-foreground wrap-anywhere">
                    {rule.description}
                  </span>
                  {found(rule)}
                </div>
                <div className="flex shrink-0 items-center gap-2 max-sm:order-9 max-sm:basis-full max-sm:pt-1">
                  <span className="w-24 text-end text-[13px] text-muted-foreground max-sm:w-auto max-sm:text-start">
                    {rule.enabled
                      ? RULE_LEVELS.find((level) => level.severity === rule.severity)?.label
                      : 'Off'}
                  </span>
                  <Btn
                    aria-label={`Edit ${rule.title}`}
                    className="h-8 px-2.5 text-xs max-sm:h-9"
                    disabled={serverDown}
                    onClick={() => onEdit(rule)}
                  >
                    Edit
                  </Btn>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}
