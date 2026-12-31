'use client'

import { useServerDown } from '../use-server-status'
import type { ReactNode } from 'react'
import type { CuratedSkill, InstalledSkill } from '../../lib/design-system'
import { Plus } from '../../ui/icons'
import { Btn, LIST, ROW } from './parts'

export type SkillsData = { installed: InstalledSkill[]; curated: CuratedSkill[] }
export type SkillRef = {
  name: string
  title: string
  description: string
  suggested: boolean
  source?: InstalledSkill['source']
}

const FROM: Record<InstalledSkill['source'], string> = {
  'Built-in': 'Comes with irsim',
  Curated: 'Suggested',
  Imported: 'Imported',
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className="mb-6">
      <div className="mb-2.5 flex items-baseline gap-2">
        <h2 className="m-0 text-sm leading-5 font-semibold">{title}</h2>
        <span className="text-[13px] text-muted-foreground">{count}</span>
      </div>
      <ul className={LIST}>{children}</ul>
    </section>
  )
}

function Row({
  title,
  description,
  onRead,
  children,
}: {
  title: string
  description: string
  onRead: () => void
  children: [ReactNode, ReactNode]
}) {
  const serverDown = useServerDown()
  return (
    <li className={ROW}>
      <div className="min-w-0 flex-1 max-sm:basis-full">
        <span className="block truncate font-medium max-sm:whitespace-normal">{title}</span>
        <span className="block text-[13px] leading-[18px] text-muted-foreground wrap-anywhere">
          {description}
        </span>
      </div>
      {children[0]}
      <Btn aria-label={`Read ${title}`} disabled={serverDown} onClick={onRead}>
        Read
      </Btn>
      {children[1]}
    </li>
  )
}

export function SkillsTab({
  data,
  onRead,
  onInstall,
  onRemove,
  onImport,
}: {
  data: SkillsData
  onRead: (skill: SkillRef) => void
  onInstall: (name: string) => void
  onRemove: (name: string) => void
  onImport: () => void
}) {
  const serverDown = useServerDown()
  const suggested = data.curated.filter((skill) => !skill.installed)
  return (
    <>
      <div className="mt-6 mb-5 flex min-h-8.5 items-center gap-4 max-sm:my-4 max-sm:flex-wrap max-sm:gap-2.5">
        <p className="m-0 min-w-0 flex-1 text-[13px] text-muted-foreground max-sm:basis-full">
          A skill is a set of written instructions. Your agent loads the installed ones when it
          designs.
        </p>
        <Btn tone="solid" className="max-sm:ms-auto" disabled={serverDown} onClick={onImport}>
          <Plus aria-hidden="true" />
          Import skill
        </Btn>
      </div>
      <Group title="Installed" count={data.installed.length}>
        {data.installed.map((skill) => (
          <Row
            key={skill.name}
            title={skill.title}
            description={skill.description}
            onRead={() => onRead({ ...skill, suggested: false })}
          >
            <span className="w-[130px] text-[13px] text-muted-foreground max-[900px]:hidden">
              {FROM[skill.source]}
            </span>
            {skill.removable ? (
              <Btn
                tone="quiet"
                aria-label={`Remove ${skill.title}`}
                disabled={serverDown}
                onClick={() => onRemove(skill.name)}
                className="w-19"
              >
                Remove
              </Btn>
            ) : (
              <span className="w-19 max-[900px]:hidden" />
            )}
          </Row>
        ))}
      </Group>
      {suggested.length > 0 ? (
        <Group title="Suggested" count={suggested.length}>
          {suggested.map((skill) => (
            <Row
              key={skill.id}
              title={skill.title}
              description={skill.description}
              onRead={() => onRead({ ...skill, name: skill.id, suggested: true })}
            >
              {null}
              <Btn
                aria-label={`Install ${skill.title}`}
                disabled={serverDown}
                onClick={() => onInstall(skill.id)}
                className="w-19"
              >
                Install
              </Btn>
            </Row>
          ))}
        </Group>
      ) : null}
    </>
  )
}
