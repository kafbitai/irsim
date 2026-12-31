'use client'

import { useServerDown } from '../use-server-status'
import { useState } from 'react'
import type { ComponentsOverview, LibrarySection } from '../../lib/design-system'
import { plural } from './model'
import { Btn, Checkbox, Dialog, FieldError } from './parts'
import { call, reasonOf } from './use-resource'
import { localUrl } from '../project'

export function SectionsDialog({
  sections,
  onClose,
  onSaved,
}: {
  sections: LibrarySection[]
  onClose: () => void
  onSaved: (data: ComponentsOverview) => void
}) {
  const serverDown = useServerDown()
  const [chosen, setChosen] = useState(
    () => new Set(sections.filter((section) => section.chosen).map((section) => section.key)),
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const manyPages = new Set(sections.map((section) => section.page)).size > 1

  const save = async () => {
    if (serverDown) return
    setSaving(true)
    try {
      onSaved(
        await call<ComponentsOverview>(localUrl('/design-system/components'), 'PATCH', {
          sections: [...chosen],
        }),
      )
    } catch (reason) {
      setError(reasonOf(reason))
      setSaving(false)
    }
  }

  return (
    <Dialog
      title="Choose sections"
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn tone="solid" pending={saving} disabled={serverDown} onClick={() => void save()}>
            Save
          </Btn>
        </>
      }
    >
      <p className="m-0 text-[13px] text-muted-foreground">
        Boards in these sections count as components.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {sections.map((section) => (
          <li key={section.key} className="border-t border-border first:border-t-0">
            <label className="flex min-h-10 cursor-pointer items-center gap-2 text-[13px]">
              <Checkbox
                checked={chosen.has(section.key)}
                onChange={(event) => {
                  const next = new Set(chosen)
                  if (event.target.checked) next.add(section.key)
                  else next.delete(section.key)
                  setChosen(next)
                }}
              />
              <span className="min-w-0 flex-1 truncate">{section.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {manyPages ? `${section.page}, ` : ''}
                {plural(section.boards, 'board')}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {error ? <FieldError id="sections-error">{error}</FieldError> : null}
    </Dialog>
  )
}
