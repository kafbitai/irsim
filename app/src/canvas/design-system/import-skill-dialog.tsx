'use client'

import { useServerDown } from '../use-server-status'
import { useId, useState } from 'react'
import type { SkillPreview } from '../../lib/design-system'
import { parseSkillFrontmatter, skillInstructions, slugifyId } from '../../lib/design-system-text'
import { Input, Textarea } from '../../ui'
import { Btn, CODE, Dialog, FIELD, FieldError, HELP, LABEL, LinkButton } from './parts'
import type { SkillsData } from './skills-tab'
import { call, reasonOf } from './use-resource'
import { localUrl } from '../project'

const SKILLS = localUrl('/design-system/skills')

/** The folder the server saves pasted text to. */
const nameIn = (text: string): string =>
  slugifyId(parseSkillFrontmatter(text.trim()).name ?? 'custom-skill')

export function ImportSkillDialog({
  onClose,
  onImported,
}: {
  onClose: () => void
  onImported: (data: SkillsData) => void
}) {
  const serverDown = useServerDown()
  const id = useId()
  const [paste, setPaste] = useState(false)
  const [source, setSource] = useState('')
  const [text, setText] = useState('')
  const [found, setFound] = useState<SkillPreview | null>(null)
  const [busy, setBusy] = useState<'find' | 'import' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const errorId = `${id}-error`

  const find = async () => {
    if (serverDown) return
    const value = source.trim()
    if (!value) {
      setError('Write a link or a folder.')
      return
    }
    setBusy('find')
    setError(null)
    try {
      const mode = /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? 'url' : 'local'
      const data = await call<{ found: SkillPreview }>(SKILLS, 'POST', { action: 'find', mode, value })
      setFound(data.found)
    } catch (reason) {
      setError(reasonOf(reason))
    } finally {
      setBusy(null)
    }
  }

  // The text on the screen is what gets saved, so the source cannot change between the two steps.
  const save = async () => {
    if (serverDown) return
    setBusy('import')
    setError(null)
    try {
      onImported(
        await call<SkillsData>(SKILLS, 'POST', {
          action: 'import',
          mode: 'paste',
          value: paste ? text : found?.content,
          ...(found && !paste ? { name: found.name } : {}),
        }),
      )
    } catch (reason) {
      setError(reasonOf(reason))
      setBusy(null)
    }
  }

  const swap = () => {
    setPaste((value) => !value)
    setError(null)
  }

  return (
    <Dialog
      title="Import skill"
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            tone="solid"
            pending={busy === 'import'}
            disabled={serverDown || (paste ? !text.trim() : found === null)}
            onClick={() => void save()}
          >
            Import skill
          </Btn>
        </>
      }
    >
      {paste ? (
        <div>
          <label htmlFor={`${id}-text`} className={LABEL}>
            Text of the SKILL.md file
          </label>
          <Textarea
            id={`${id}-text`}
            autoFocus
            value={text}
            invalid={error !== null}
            aria-describedby={error ? errorId : `${id}-help`}
            onChange={(event) => {
              setText(event.target.value)
              setError(null)
            }}
            className="block max-h-80 min-h-42 rounded-[8px] px-2.5 py-[7px] font-mono text-xs leading-[18px] md:text-xs"
          />
          {error ? <FieldError id={errorId}>{error}</FieldError> : null}
          <span id={`${id}-help`} className={HELP}>
            {text.trim()
              ? `Saved to .agents/skills/${nameIn(text)}. The name comes from the text. `
              : 'The name comes from the text. '}
            <LinkButton className="text-xs" onClick={swap}>
              Use a link instead
            </LinkButton>
          </span>
        </div>
      ) : (
        <>
          <div>
            <label htmlFor={`${id}-source`} className={LABEL}>
              Link or folder
            </label>
            <div className="flex gap-2">
              <Input
                id={`${id}-source`}
                autoFocus
                value={source}
                invalid={error !== null}
                aria-describedby={error ? errorId : `${id}-help`}
                onChange={(event) => {
                  setSource(event.target.value)
                  setFound(null)
                  setError(null)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && busy === null) void find()
                }}
                className={`${FIELD} min-w-0 flex-1`}
              />
              <Btn
                aria-busy={busy === 'find'}
                disabled={busy !== null || serverDown}
                onClick={() => void find()}
                className="h-9 max-sm:h-9"
              >
                {busy === 'find' ? 'Finding…' : 'Find skill'}
              </Btn>
            </div>
            {error ? (
              <FieldError id={errorId}>{error}</FieldError>
            ) : (
              <span id={`${id}-help`} className={HELP}>
                A GitHub link, an https link to a SKILL.md, or a folder in this project.{' '}
                <LinkButton className="text-xs" onClick={swap}>
                  Paste the text instead
                </LinkButton>
              </span>
            )}
          </div>
          {found ? (
            <div role="status">
              <span className={LABEL}>{found.title}</span>
              <p className="m-0 mb-2.5 text-[13px] text-muted-foreground">{found.description}</p>
              <pre tabIndex={0} aria-label="Text of the skill" className={`${CODE} max-h-60`}>
                {skillInstructions(found.content)}
              </pre>
              <span className={HELP}>
                Read it first: your agent follows these instructions. Saved to .agents/skills/
                {found.name}.
              </span>
            </div>
          ) : null}
        </>
      )}
    </Dialog>
  )
}
