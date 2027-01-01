'use client'

import { useServerDown } from '../use-server-status'
import type { SkillPreview } from '../../lib/design-system'
import { skillInstructions } from '../../lib/design-system-text'
import { Btn, CODE, Dialog, FieldError, HELP, LinkButton } from './parts'
import type { SkillRef } from './skills-tab'
import { useResource } from './use-resource'
import { localUrl } from '../project'

export function ReadSkillDialog({
  skill,
  installing,
  onClose,
  onInstall,
}: {
  skill: SkillRef
  installing: boolean
  onClose: () => void
  onInstall: () => void
}) {
  const serverDown = useServerDown()
  const key = skill.suggested ? 'suggested' : 'name'
  const text = useResource<SkillPreview>(
    localUrl('/design-system/skills', { [key]: skill.name }),
  )
  const place = `.agents/skills/${skill.name}`
  return (
    <Dialog
      title={skill.title}
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Close</Btn>
          {skill.suggested ? (
            <Btn tone="solid" pending={installing} disabled={!text.data || serverDown} onClick={onInstall}>
              Install
            </Btn>
          ) : null}
        </>
      }
    >
      <p className="m-0 text-[13px] text-muted-foreground">{skill.description}</p>
      {text.loading ? (
        <div role="status" aria-label="Loading" className="skeleton-pulse flex h-24 flex-col justify-center gap-3">
          {['w-11/12', 'w-3/4', 'w-5/6', 'w-1/2'].map((width) => (
            <span key={width} className={`h-2.5 rounded-md bg-border-strong ${width}`} />
          ))}
        </div>
      ) : null}
      {text.error ? (
        <div>
          <FieldError id="read-skill-error">{text.error}</FieldError>
          <LinkButton className="mt-1" disabled={serverDown} onClick={text.retry}>
            Try again
          </LinkButton>
        </div>
      ) : null}
      {text.data ? (
        <pre tabIndex={0} aria-label="Text of the skill" className={`${CODE} max-h-[50vh]`}>
          {skillInstructions(text.data.content)}
        </pre>
      ) : null}
      <span className={`${HELP} mt-0`}>
        {skill.suggested
          ? `Installs to ${place}.`
          : skill.source === 'Built-in'
            ? 'Comes with irsim.'
            : `Saved in ${place}.`}
      </span>
    </Dialog>
  )
}
