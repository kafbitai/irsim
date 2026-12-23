'use client'

import { useId, useState } from 'react'
import type { DesignRule, DesignRuleStatus } from '../../lib/design-system'
import { DUPLICATES_RULE, RULE_GROUPS, RULE_LEVELS } from '../../lib/design-system-text'
import { cn } from '../../ui'
import { Check, ChevronDown, Plus } from '../../ui/icons'
import { BoardLinks } from './board-links'
import { plural } from './model'
import { Blank, BLANK_TEXT, Btn, LinkButton, LIST, ROW } from './parts'

const SHOWN_BOARDS = 5

export type RulesData = { rules: DesignRule[]; statuses: DesignRuleStatus[] }

function Switch({ rule, onToggle }: { rule: DesignRule; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={rule.enabled}
      aria-label={rule.title}
      onClick={onToggle}
      className={cn(
        'inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-0 p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        rule.enabled ? 'justify-end bg-primary' : 'bg-input',
      )}
    >
      <span className="size-4 rounded-full bg-card" />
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

export function RulesTab({
  data,
  duplicates,
  onToggle,
  onEdit,
  onNew,
  onAddStarters,
  onReviewDuplicates,
}: {
  data: RulesData
  /** The count of repeated elements, or null while it is unknown. */
  duplicates: number | null
  onToggle: (rule: DesignRule) => void
  onEdit: (rule: DesignRule) => void
  onNew: () => void
  onAddStarters: () => void
  onReviewDuplicates: () => void
}) {
  const { rules, statuses } = data
  if (rules.length === 0) {
    return (
      <div className="mt-6">
        <Blank
          title="No rules yet"
          actions={
            <>
              <Btn tone="solid" onClick={onNew}>
                <Plus aria-hidden="true" />
                New rule
              </Btn>
              <Btn onClick={onAddStarters}>Add the 5 starter rules</Btn>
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

  return (
    <>
      <div className="mt-6 mb-5 flex min-h-8.5 items-center gap-4 max-sm:my-4 max-sm:flex-wrap max-sm:gap-2.5">
        <p className="m-0 min-w-0 flex-1 text-[13px] text-muted-foreground max-sm:basis-full">
          Agents read these rules before they draw or change a board.
        </p>
        <Btn tone="solid" className="max-sm:ms-auto" onClick={onNew}>
          <Plus aria-hidden="true" />
          New rule
        </Btn>
      </div>
      {RULE_GROUPS.map(({ category, label }) => {
        const items = rules.filter((rule) => rule.category === category)
        if (items.length === 0) return null
        return (
          <section key={category} className="mb-6">
            <h2 className="m-0 mb-2.5 text-sm leading-5 font-semibold">{label}</h2>
            <ul className={LIST}>
              {items.map((rule) => (
                <li key={rule.id} className={cn(ROW, 'items-start')}>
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
                  <span className="w-24 text-[13px] text-muted-foreground max-sm:order-last max-sm:w-auto max-sm:basis-full max-sm:ps-12">
                    {rule.enabled
                      ? RULE_LEVELS.find((level) => level.severity === rule.severity)?.label
                      : 'Off'}
                  </span>
                  <Btn aria-label={`Edit ${rule.title}`} onClick={() => onEdit(rule)}>
                    Edit
                  </Btn>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </>
  )
}
