'use client'

import { useServerDown } from '../use-server-status'
import { useId, useState } from 'react'
import type { LibrarySection } from '../../lib/design-system'
import { boardNameFromTitle } from '../../lib/design-system-text'
import { Input } from '../../ui'
import { PlainSelect } from '../../ui/plain-select'
import { Btn, Dialog, FIELD, FieldError, HELP, LABEL } from './parts'
import { call, reasonOf } from './use-resource'
import { localUrl } from '../project'

export type CreatedComponent = { created: { name: string; pageId: string } }

export function NewComponentDialog({
  sections,
  onClose,
  onCreated,
}: {
  sections: LibrarySection[]
  onClose: () => void
  onCreated: (data: CreatedComponent) => void
}) {
  const serverDown = useServerDown()
  const id = useId()
  const [title, setTitle] = useState('')
  const options = sections
    .filter((section) => section.chosen)
    .map((section) => ({ value: section.key, label: section.title }))
  const [section, setSection] = useState(options[0]?.value ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const name = boardNameFromTitle(title)

  const create = async () => {
    if (serverDown) return
    if (name.length < 2) {
      setError('Write a name with at least two letters from A to Z.')
      document.getElementById(`${id}-name`)?.focus()
      return
    }
    setSaving(true)
    try {
      onCreated(
        await call<CreatedComponent>(localUrl('/design-system/components'), 'POST', {
          name,
          title: title.trim(),
          ...(section ? { section } : {}),
        }),
      )
    } catch (reason) {
      setError(reasonOf(reason))
      setSaving(false)
    }
  }

  return (
    <Dialog
      title="New component"
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn tone="solid" pending={saving} disabled={serverDown} onClick={() => void create()}>
            Create and open
          </Btn>
        </>
      }
    >
      <div>
        <label htmlFor={`${id}-name`} className={LABEL}>
          Name
        </label>
        <Input
          id={`${id}-name`}
          value={title}
          invalid={error !== null}
          aria-describedby={`${id}-help`}
          onChange={(event) => {
            setTitle(event.target.value)
            setError(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !saving) void create()
          }}
          className={FIELD}
        />
        {error ? (
          <FieldError id={`${id}-help`}>{error}</FieldError>
        ) : (
          <span id={`${id}-help`} className={HELP}>
            {name ? `Creates the board ${name}.` : 'For example, Status pill.'}
          </span>
        )}
      </div>
      <div>
        <label htmlFor={`${id}-section`} className={LABEL}>
          Section
        </label>
        <PlainSelect
          id={`${id}-section`}
          value={section}
          options={options.length > 0 ? options : [{ value: '', label: 'Components, a new section' }]}
          onChange={setSection}
          aria-describedby={`${id}-section-help`}
          className={FIELD}
        />
        <span id={`${id}-section-help`} className={HELP}>
          irsim places the board in this section and opens it, so you can draw it or ask your agent
          to.
        </span>
      </div>
    </Dialog>
  )
}
