'use client'

import { OfflineNote } from '../offline-note'
import { ServerStrip } from '../server-strip'
import { useServerDown } from '../use-server-status'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useState } from 'react'
import type { ResolvedRulesWithDefaults } from '../../lib/rules-file'
import type { RuleException } from '../../lib/design-rules.mjs'
import type {
  ComponentEntry,
  ComponentsOverview,
  DesignRule,
  RemovedSkill,
} from '../../lib/design-system'
import type { Duplicate, DuplicatesOverview } from '../../lib/duplicates'
import { cn } from '../../ui'
import { ArrowLeft } from '../../ui/icons'
import { Shell } from '../canvas'
import { copyPlainText } from '../clipboard'
import { SessionRow } from '../comments/session-row'
import { useSession } from '../comments/use-session'
import { openEventStream } from '../event-stream'
import { sendAsk } from '../page-requests'
import { localUrl } from '../project'
import { SettingsDialog } from '../settings-dialog'
import { ComponentsTab } from './components-tab'
import { DuplicatesTab } from './duplicates-tab'
import { ImportSkillDialog } from './import-skill-dialog'
import { keepFocus } from './keep-focus'
import { duplicatesRequest } from './model'
import { NewComponentDialog } from './new-component-dialog'
import { Btn, LoadError, Loading, type Message, MessageBar } from './parts'
import { ReadSkillDialog } from './read-skill-dialog'
import { RuleDialog } from './rule-dialog'
import { type CheckPatch, type NewException, type RulesData, RulesTab } from './rules-tab'
import { SectionsDialog } from './sections-dialog'
import { type SkillRef, type SkillsData, SkillsTab } from './skills-tab'
import { call, reasonOf, type Resource, useResource } from './use-resource'

const REFRESH_MS = 400
const TOO_LONG = 'The request is too long. Select fewer elements.'

const TABS = [
  { id: 'components', label: 'Components' },
  { id: 'duplicates', label: 'Duplicates' },
  { id: 'rules', label: 'Rules' },
  { id: 'skills', label: 'Skills' },
] as const
type TabId = (typeof TABS)[number]['id']

type Open =
  | { kind: 'new-component' | 'sections' | 'import-skill' }
  | { kind: 'rule'; rule: DesignRule | null }
  | { kind: 'read-skill'; skill: SkillRef }

const without = (ids: ReadonlySet<string>, id: string): ReadonlySet<string> => {
  const next = new Set(ids)
  next.delete(id)
  return next
}

function Loaded<T>({
  what,
  resource,
  children,
}: {
  what: string
  resource: Resource<T>
  children: (data: T) => ReactNode
}) {
  if (resource.error !== null) {
    return <LoadError what={what} reason={resource.error} onRetry={resource.retry} />
  }
  return resource.data === null ? <Loading /> : children(resource.data)
}

export function DesignSystemPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const initialTab = searchParams.get('tab')
  const session = useSession()
  const serverDown = useServerDown()
  const components = useResource<ComponentsOverview>(localUrl('/design-system/components'))
  const duplicates = useResource<DuplicatesOverview>(localUrl('/design-system/duplicates'))
  const rules = useResource<RulesData>(localUrl('/design-system/rules'))
  const resolvedRules = useResource<ResolvedRulesWithDefaults>(localUrl('/rules'))
  const skills = useResource<SkillsData>(localUrl('/design-system/skills'))

  const [tab, setTab] = useState<TabId>(
    TABS.some((one) => one.id === initialTab) ? (initialTab as TabId) : 'components',
  )
  useEffect(() => {
    if (initialTab && TABS.some((one) => one.id === initialTab)) {
      setTab(initialTab as TabId)
    }
  }, [initialTab])
  const [pendingRuleWrites, setPendingRuleWrites] = useState(0)
  const [rulesSaveError, setRulesSaveError] = useState(false)
  const rulesSaveState: 'saved' | 'saving' | 'error' = rulesSaveError
    ? 'error'
    : pendingRuleWrites > 0
      ? 'saving'
      : 'saved'
  const [open, setOpen] = useState<Open | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [sent, setSent] = useState<ReadonlySet<string>>(() => new Set())
  const [sending, setSending] = useState(false)
  const [busySkill, setBusySkill] = useState<string | null>(null)
  const close = useCallback(() => setOpen(null), [])
  const clearMessage = useCallback(() => setMessage(null), [])

  const { refresh: refreshComponents } = components
  const { refresh: refreshDuplicates } = duplicates
  const { refresh: refreshRules } = rules
  const { refresh: refreshResolvedRules } = resolvedRules
  useEffect(() => {
    let timer = 0
    let revision: string | null = null
    const changed = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        refreshComponents()
        refreshDuplicates()
        refreshRules()
        refreshResolvedRules()
      }, REFRESH_MS)
    }
    const stop = openEventStream((source) => {
      for (const event of ['board', 'canvas', 'shared']) source.addEventListener(event, changed)
      // A connection after the first one refreshes when the design folder changed in between.
      source.addEventListener('revision', (event) => {
        const next = (JSON.parse((event as MessageEvent<string>).data) as { revision: string }).revision
        if (revision !== null && revision !== next) changed()
        revision = next
      })
    })
    return () => {
      window.clearTimeout(timer)
      stop()
    }
  }, [refreshComponents, refreshDuplicates, refreshRules, refreshResolvedRules])

  const attempt = async (work: () => Promise<void>) => {
    try {
      await work()
    } catch (error) {
      setMessage({ text: reasonOf(error), tone: 'error' })
    }
  }

  const copy = (text: string, done: string) =>
    attempt(async () => {
      await copyPlainText(text).catch(() => {
        throw new Error('The browser did not copy the text.')
      })
      setMessage({ text: done })
    })

  const copyImport = (component: ComponentEntry) => {
    const theme = component.props.some((prop) => prop.name === 'theme') ? ' theme="{{theme}}"' : ''
    void copy(`<import name="${component.name}"${theme}></import>`, 'Import tag copied')
  }

  const chosen = (duplicates.data?.duplicates ?? []).filter(
    (one) => selected.has(one.id) && !sent.has(one.id),
  )
  const request = () => {
    const prompt = duplicatesRequest(chosen, components.data?.sections ?? [])
    if (prompt === null) setMessage({ text: TOO_LONG, tone: 'error' })
    return prompt
  }
  const sendRequest = async () => {
    const prompt = request()
    const { sessionId } = session
    if (prompt === null || !sessionId) return
    setSending(true)
    await attempt(async () => {
      await sendAsk({ sessionId, page: '', scope: 'page', prompt })
      setSent(new Set([...sent, ...chosen.map((one) => one.id)]))
      setSelected(new Set())
    })
    setSending(false)
  }

  const setIgnored = (id: string, ignored: boolean) =>
    call<DuplicatesOverview>(localUrl('/design-system/duplicates'), 'PATCH', { id, ignored }).then(duplicates.set)
  const ignore = (one: Duplicate) =>
    attempt(async () => {
      await setIgnored(one.id, true)
      const wasSelected = selected.has(one.id)
      setSelected((ids) => without(ids, one.id))
      setMessage({
        text: `Ignored ${one.title}`,
        undo: () =>
          void attempt(async () => {
            await setIgnored(one.id, false)
            if (wasSelected) setSelected((ids) => new Set([...ids, one.id]))
          }),
      })
    })

  const runRuleWrite = async (work: () => Promise<void>) => {
    setPendingRuleWrites((count) => count + 1)
    setRulesSaveError(false)
    try {
      await work()
    } catch (error) {
      setRulesSaveError(true)
      throw error
    } finally {
      setPendingRuleWrites((count) => Math.max(0, count - 1))
    }
  }
  const toggleRule = (rule: DesignRule) =>
    attempt(() =>
      runRuleWrite(async () => {
        rules.set(
          await call<RulesData>(localUrl('/design-system/rules'), 'PATCH', { id: rule.id, enabled: !rule.enabled }),
        )
        refreshResolvedRules()
      }),
    )
  const updateCheck = (patch: CheckPatch) =>
    attempt(() =>
      runRuleWrite(async () => {
        resolvedRules.set(await call<ResolvedRulesWithDefaults>(localUrl('/rules'), 'PATCH', patch))
        refreshRules()
      }),
    )
  const addException = (entry: NewException) =>
    runRuleWrite(async () => {
      resolvedRules.set(await call<ResolvedRulesWithDefaults>(localUrl('/rules'), 'POST', entry))
      setMessage({ text: `Exception added for ${entry.check}` })
    })
  const removeException = async (index: number, exception: RuleException) => {
    await attempt(() =>
      runRuleWrite(async () => {
        const params: Record<string, string> = {
          exceptionIndex: String(index),
          check: exception.check,
          board: typeof exception.board === 'string' ? exception.board : '*',
          match: typeof exception.match === 'string' ? exception.match : '',
          reason: typeof exception.reason === 'string' ? exception.reason : '',
        }
        resolvedRules.set(
          await call<ResolvedRulesWithDefaults>(localUrl('/rules', params), 'DELETE'),
        )
        setMessage({ text: 'Exception removed' })
      }),
    )
  }
  const deleteRule = (rule: DesignRule) =>
    attempt(async () => {
      const data = await call<RulesData & { rule: DesignRule; index: number }>(
        localUrl('/design-system/rules', { id: rule.id }),
        'DELETE',
      )
      rules.set(data)
      refreshResolvedRules()
      close()
      setMessage({
        text: `Rule “${data.rule.title}” deleted`,
        undo: () =>
          void attempt(async () => {
            rules.set(
              await call<RulesData>(localUrl('/design-system/rules'), 'POST', {
                action: 'restore',
                rule: data.rule,
                index: data.index,
              }),
            )
            refreshResolvedRules()
          }),
      })
    })

  const installSkill = async (id: string) => {
    if (busySkill !== null) return
    setBusySkill(id)
    await attempt(async () => {
      skills.set(await call<SkillsData>(localUrl('/design-system/skills'), 'POST', { action: 'install-curated', id }))
      close()
    })
    setBusySkill(null)
  }
  const removeSkill = async (name: string) => {
    if (busySkill !== null) return
    setBusySkill(name)
    await attempt(async () => {
      const data = await call<SkillsData & { removed: RemovedSkill | null }>(
        localUrl('/design-system/skills', { name }),
        'DELETE',
      )
      skills.set(data)
      const { removed } = data
      if (!removed) return
      setMessage({
        text: `Skill “${removed.title}” removed`,
        undo: () =>
          void attempt(async () =>
            skills.set(
              await call<SkillsData>(localUrl('/design-system/skills'), 'POST', {
                action: 'restore',
                name: removed.name,
                content: removed.content,
              }),
            ),
          ),
      })
    })
    setBusySkill(null)
  }

  const repeated = duplicates.data?.duplicates.length ?? null
  const counts: Record<TabId, number | undefined> = {
    components: components.data?.components.length,
    duplicates: duplicates.data?.duplicates.length,
    rules: resolvedRules.data ? Object.keys(resolvedRules.data.checks).length : rules.data?.rules.length,
    skills: skills.data?.installed.length,
  }
  const show = (id: TabId) => {
    setTab(id)
    document.getElementById(`tab-${id}`)?.focus()
  }
  const review = () => show('duplicates')

  const moveTab = (event: KeyboardEvent) => {
    const at = TABS.findIndex((one) => one.id === tab)
    const to = {
      ArrowRight: (at + 1) % TABS.length,
      ArrowLeft: (at - 1 + TABS.length) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    }[event.key]
    const next = to === undefined ? undefined : TABS[to]
    if (!next) return
    event.preventDefault()
    show(next.id)
  }

  return (
    <Shell>
      <ServerStrip />
      <main
        ref={keepFocus}
        className={cn(
          'mx-auto max-w-6xl p-8 text-sm leading-5 max-sm:p-4',
          message && 'pb-24 max-sm:pb-24',
        )}
      >
        <div className="mb-5 flex items-center gap-3 max-sm:mb-3 max-sm:flex-wrap max-sm:gap-2">
          <Link
            href="/"
            inert={serverDown}
            aria-label="Back to pages"
            className="inert:opacity-50 -ms-2 inline-flex size-8.5 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ArrowLeft aria-hidden="true" className="size-4.5" />
          </Link>
          <h1 className="m-0 flex-1 text-2xl leading-8 font-semibold max-sm:text-xl max-sm:leading-8">
            Design system
          </h1>
          <div className="w-65 shrink-0 max-sm:order-last max-sm:w-full">
            <SessionRow
              compact
              sessions={session.sessions}
              loaded={session.loaded}
              sessionId={session.sessionId}
              onPick={session.pick}
            />
          </div>
          <Btn disabled={serverDown} onClick={() => setSettingsOpen(true)}>Settings</Btn>
        </div>

        <div
          role="tablist"
          aria-label="Design system"
          onKeyDown={moveTab}
          className="inline-flex gap-0.5 rounded-[10px] border border-border bg-card p-[3px] max-sm:flex max-sm:overflow-x-auto"
        >
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              id={`tab-${id}`}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls="design-system-panel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-3.5 text-[13px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring max-sm:h-10 max-sm:flex-1 max-sm:px-1.5',
                tab === id
                  ? 'bg-secondary font-semibold text-foreground'
                  : 'font-medium text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
              <span className="font-normal text-muted-foreground tabular-nums max-sm:hidden">
                {counts[id]}
              </span>
            </button>
          ))}
        </div>

        <OfflineNote className="mt-3">irsim is not answering. This page is read only until it does.</OfflineNote>
        <div id="design-system-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          <fieldset disabled={serverDown} className="contents">
          {tab === 'components' ? (
            <Loaded what="components" resource={components}>
              {(data) => (
                <ComponentsTab
                  data={data}
                  duplicates={repeated}
                  onCopy={copyImport}
                  onNew={() => setOpen({ kind: 'new-component' })}
                  onChooseSections={() => setOpen({ kind: 'sections' })}
                  onReviewDuplicates={review}
                />
              )}
            </Loaded>
          ) : null}
          {tab === 'duplicates' ? (
            <Loaded what="duplicates" resource={duplicates}>
              {(data) => (
                <DuplicatesTab
                  data={data}
                  components={components.data?.components ?? []}
                  selected={selected}
                  sent={sent}
                  sending={sending}
                  agent={
                    session.sessionId
                      ? 'ready'
                      : session.loaded && session.sessions.length === 0
                        ? 'none'
                        : 'pick'
                  }
                  onToggle={(id) =>
                    setSelected(selected.has(id) ? without(selected, id) : new Set([...selected, id]))
                  }
                  onIgnore={(one) => void ignore(one)}
                  onRestore={(one) => void attempt(() => setIgnored(one.id, false))}
                  onSend={() => void sendRequest()}
                  onCopyRequest={() => {
                    const prompt = request()
                    if (prompt !== null) void copy(prompt, 'Request copied')
                  }}
                />
              )}
            </Loaded>
          ) : null}
          {tab === 'rules' ? (
            <Loaded what="rules" resource={rules}>
              {(data) => (
                <Loaded what="checks" resource={resolvedRules}>
                  {(resolved) => (
                    <RulesTab
                      data={data}
                      resolved={resolved}
                      duplicates={repeated}
                      saveState={rulesSaveState}
                      onToggle={(rule) => void toggleRule(rule)}
                      onEdit={(rule) => setOpen({ kind: 'rule', rule })}
                      onNew={() => setOpen({ kind: 'rule', rule: null })}
                      onAddStarters={() =>
                        void attempt(async () => {
                          rules.set(
                            await call<RulesData>(localUrl('/design-system/rules'), 'POST', { action: 'add-starters' }),
                          )
                          refreshResolvedRules()
                        })
                      }
                      onReviewDuplicates={review}
                      onUpdateCheck={(patch) => void updateCheck(patch)}
                      onAddException={addException}
                      onRemoveException={removeException}
                    />
                  )}
                </Loaded>
              )}
            </Loaded>
          ) : null}
          {tab === 'skills' ? (
            <Loaded what="skills" resource={skills}>
              {(data) => (
                <SkillsTab
                  data={data}
                  onRead={(skill) => setOpen({ kind: 'read-skill', skill })}
                  onInstall={(name) => void installSkill(name)}
                  onRemove={(name) => void removeSkill(name)}
                  onImport={() => setOpen({ kind: 'import-skill' })}
                />
              )}
            </Loaded>
          ) : null}
          </fieldset>
        </div>
      </main>

      <fieldset disabled={serverDown} className="contents">
      {open?.kind === 'new-component' ? (
        <NewComponentDialog
          sections={components.data?.sections ?? []}
          onClose={close}
          onCreated={({ created }) =>
            router.push(`/p/${encodeURIComponent(created.pageId)}?board=${created.name}`)
          }
        />
      ) : null}
      {open?.kind === 'sections' ? (
        <SectionsDialog
          sections={components.data?.sections ?? []}
          onClose={close}
          onSaved={(data) => {
            components.set(data)
            refreshDuplicates()
            close()
          }}
        />
      ) : null}
      {open?.kind === 'rule' ? (
        <RuleDialog
          initial={open.rule}
          onClose={close}
          onSaved={(data) => {
            rules.set(data)
            refreshResolvedRules()
            close()
          }}
          onDelete={(rule) => void deleteRule(rule)}
        />
      ) : null}
      {open?.kind === 'import-skill' ? (
        <ImportSkillDialog
          onClose={close}
          onImported={(data) => {
            skills.set(data)
            close()
          }}
        />
      ) : null}
      {open?.kind === 'read-skill' ? (
        <ReadSkillDialog
          skill={open.skill}
          installing={busySkill === open.skill.name}
          onClose={close}
          onInstall={() => void installSkill(open.skill.name)}
        />
      ) : null}
      </fieldset>
      {message ? <MessageBar message={message} onClose={clearMessage} /> : null}
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </Shell>
  )
}
