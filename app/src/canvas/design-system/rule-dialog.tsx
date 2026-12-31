'use client'

import { useServerDown } from '../use-server-status'
import { useId, useState } from 'react'
import type { DesignRule } from '../../lib/design-system'
import { RULE_GROUPS, RULE_LEVELS } from '../../lib/design-system-text'
import { Input, Textarea } from '../../ui'
import { PlainSelect } from '../../ui/plain-select'
import { Btn, Dialog, FIELD, FieldError, LABEL } from './parts'
import type { RulesData } from './rules-tab'
import { call, reasonOf } from './use-resource'
import { localUrl } from '../project'

const GROUPS = RULE_GROUPS.map(({ category, label }) => ({ value: category, label }))

export function RuleDialog({
  initial,
  onClose,
  onSaved,
  onDelete,
}: {
  initial: DesignRule | null
  onClose: () => void
  onSaved: (data: RulesData) => void
  onDelete: (rule: DesignRule) => void
}) {
  const serverDown = useServerDown()
  const id = useId()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [category, setCategory] = useState<string>(initial?.category ?? 'Components')
  const [severity, setSeverity] = useState(initial?.severity ?? 'warning')
  const [saving, setSaving] = useState(false)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    if (serverDown) return
    if (!title.trim()) {
      setMissing(true)
      document.getElementById(`${id}-title`)?.focus()
      return
    }
    setSaving(true)
    try {
      onSaved(
        await call<RulesData>(localUrl('/design-system/rules'), initial ? 'PATCH' : 'POST', {
          ...(initial ? { id: initial.id } : {}),
          title: title.trim(),
          description: description.trim(),
          category,
          severity,
        }),
      )
    } catch (reason) {
      setError(reasonOf(reason))
      setSaving(false)
    }
  }

  return (
    <Dialog
      title={initial ? 'Edit rule' : 'New rule'}
      onClose={onClose}
      footer={
        <>
          {initial ? (
            <Btn tone="danger" className="me-auto" disabled={saving || serverDown} onClick={() => onDelete(initial)}>
              Delete rule
            </Btn>
          ) : null}
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn tone="solid" pending={saving} disabled={serverDown} onClick={() => void save()}>
            Save rule
          </Btn>
        </>
      }
    >
      <div>
        <label htmlFor={`${id}-title`} className={LABEL}>
          Rule
        </label>
        <Input
          id={`${id}-title`}
          value={title}
          invalid={missing}
          aria-describedby={missing ? `${id}-error` : undefined}
          onChange={(event) => {
            setTitle(event.target.value)
            setMissing(false)
          }}
          className={FIELD}
        />
        {missing ? <FieldError id={`${id}-error`}>Write the rule in a few words.</FieldError> : null}
      </div>
      <div>
        <label htmlFor={`${id}-text`} className={LABEL}>
          What agents should do
        </label>
        <Textarea
          id={`${id}-text`}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          className="block min-h-21 rounded-[8px] px-2.5 py-[7px] text-[13px] leading-5 md:text-[13px]"
        />
      </div>
      <div>
        <label htmlFor={`${id}-group`} className={LABEL}>
          Group
        </label>
        <PlainSelect
          id={`${id}-group`}
          value={category}
          options={GROUPS}
          onChange={setCategory}
          className={FIELD}
        />
      </div>
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className={`${LABEL} p-0`}>How strict</legend>
        <div className="flex flex-col gap-0.5">
          {RULE_LEVELS.map((level) => (
            <label key={level.severity} className="flex min-h-8 cursor-pointer items-center gap-2.5 text-[13px]">
              <input
                type="radio"
                name={`${id}-level`}
                checked={severity === level.severity}
                onChange={() => setSeverity(level.severity)}
                className="m-0 size-4 shrink-0 cursor-pointer appearance-none rounded-full border-[1.5px] border-input checked:border-[5px] checked:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              />
              <span className="w-26 shrink-0 font-medium">{level.label}</span>
              <span className="text-muted-foreground">{level.text}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error ? <FieldError id={`${id}-failed`}>{error}</FieldError> : null}
    </Dialog>
  )
}
