'use client'

import { useServerDown } from '../use-server-status'
import { type ReactNode, useState } from 'react'
import type { ComponentEntry } from '../../lib/design-system'
import type { Duplicate, DuplicatesOverview } from '../../lib/duplicates'
import { cn } from '../../ui'
import { Check, CircleAlert, CopyIcon } from '../../ui/icons'
import { localUrl } from '../project'
import { useTheme } from '../use-theme'
import { boardsText, plural, requestSize } from './model'
import { Blank, BLANK_TEXT, Btn, Checkbox, LinkButton, LIST, ROW } from './parts'

export type AgentState = 'ready' | 'pick' | 'none'

function ElementPreview({ id }: { id: string }) {
  const { theme } = useTheme()
  return (
    <div
      aria-hidden="true"
      className="h-18 w-50 shrink-0 overflow-hidden rounded-[8px] bg-shell max-sm:order-last max-sm:w-full"
    >
      <iframe
        key={theme}
        title="Element preview"
        tabIndex={-1}
        loading="lazy"
        sandbox="allow-scripts"
        src={localUrl('/design-system/duplicates/preview', { id, theme })}
        className="pointer-events-none block size-full border-0"
      />
    </div>
  )
}

function Note({ role, icon, children }: { role?: 'status'; icon: ReactNode; children: ReactNode }) {
  return (
    <div
      role={role}
      className="mb-4 flex items-center gap-2.5 rounded-[10px] border border-border bg-card px-3.5 py-2.5 text-[13px]"
    >
      {icon}
      <span className="min-w-0 flex-1">{children}</span>
    </div>
  )
}

function Text({ duplicate, component }: { duplicate: Duplicate; component: string | undefined }) {
  return (
    <div className="min-w-0 flex-1">
      <span className="block truncate font-medium max-sm:whitespace-normal">{duplicate.title}</span>
      <span className="block text-xs leading-[18px] text-muted-foreground wrap-anywhere">
        {boardsText(duplicate, component)}
      </span>
    </div>
  )
}

export function DuplicatesTab({
  data,
  components,
  selected,
  sent,
  sending,
  agent,
  onToggle,
  onIgnore,
  onRestore,
  onSend,
  onCopyRequest,
}: {
  data: DuplicatesOverview
  components: ComponentEntry[]
  selected: ReadonlySet<string>
  sent: ReadonlySet<string>
  sending: boolean
  agent: AgentState
  onToggle: (id: string) => void
  onIgnore: (duplicate: Duplicate) => void
  onRestore: (duplicate: Duplicate) => void
  onSend: () => void
  onCopyRequest: () => void
}) {
  const serverDown = useServerDown()
  const [showIgnored, setShowIgnored] = useState(false)
  const { duplicates, ignored, scannedBoards } = data
  const titleOf = ({ component }: Duplicate) =>
    components.find((one) => one.name === component)?.title ?? component
  const chosen = duplicates.filter((one) => selected.has(one.id) && !sent.has(one.id))
  const { added, changed, places } = requestSize(chosen)
  const waiting = duplicates.some((one) => sent.has(one.id))
  const adds = added > 0 ? `adds ${plural(added, 'component')} and ` : ''
  const summary =
    chosen.length === 0
      ? 'Select the elements you want as components.'
      : agent === 'none'
        ? `The request names ${plural(chosen.length, 'element')} and the ${plural(places, 'place')} to replace.`
        : agent === 'pick'
          ? 'Pick an agent session at the top of the page first.'
          : `Your agent ${adds}changes ${plural(changed, 'board')}. You review them as Changed.`

  return (
    <>
      {duplicates.length === 0 ? (
        <div className="mt-6">
          <Blank title="No duplicates">
            <p className={BLANK_TEXT}>
              No element is drawn by hand in more than one board. irsim checks again when a board
              changes.
            </p>
          </Blank>
        </div>
      ) : (
        <>
          <div className="mt-6 mb-5 flex min-h-8.5 items-center max-sm:my-4">
            <p className="m-0 text-[13px] text-muted-foreground">
              The same element drawn by hand in two or more boards. Make it a component so one change
              updates every board.
            </p>
          </div>
          {agent === 'none' ? (
            <Note icon={<CircleAlert aria-hidden="true" className="size-4 shrink-0" />}>
              No agent session is listening. You can still copy the request and paste it into your
              agent.
            </Note>
          ) : null}
          {waiting ? (
            <Note role="status" icon={<Check aria-hidden="true" className="size-4 shrink-0" />}>
              Request sent to your agent. Each element leaves this list when its boards import the
              new component.
            </Note>
          ) : null}
          <ul className={LIST}>
            {duplicates.map((one) => {
              const isSent = sent.has(one.id)
              return (
                <li
                  key={one.id}
                  className={cn(ROW, !isSent && 'cursor-pointer')}
                  onClick={(event) => {
                    if (isSent || (event.target as HTMLElement).closest('button, input')) return
                    onToggle(one.id)
                  }}
                >
                  <Checkbox
                    aria-label={`Select ${one.title}`}
                    checked={selected.has(one.id) && !isSent}
                    disabled={isSent}
                    onChange={() => onToggle(one.id)}
                    className={isSent ? 'invisible' : ''}
                  />
                  <ElementPreview id={one.id} />
                  <Text duplicate={one} component={titleOf(one)} />
                  {isSent ? (
                    <span className="text-[13px] text-muted-foreground">Waiting for agent</span>
                  ) : (
                    <Btn tone="quiet" aria-label={`Ignore ${one.title}`} disabled={serverDown} onClick={() => onIgnore(one)}>
                      Ignore
                    </Btn>
                  )}
                </li>
              )
            })}
          </ul>
          <div className="sticky bottom-4 z-10 mt-4 flex items-center gap-3 rounded-xl border border-border-strong bg-card px-4 py-3 max-sm:flex-wrap">
            <div aria-live="polite" className="min-w-0 flex-1">
              <span className="block truncate font-medium">
                {chosen.length === 0 ? 'Nothing selected' : `${chosen.length} selected`}
              </span>
              <span className="block text-xs leading-[18px] text-muted-foreground">{summary}</span>
            </div>
            {agent === 'none' ? (
              <Btn
                tone="solid"
                disabled={chosen.length === 0}
                onClick={onCopyRequest}
                className="max-sm:basis-full"
              >
                <CopyIcon aria-hidden="true" />
                Copy request
              </Btn>
            ) : (
              <Btn
                tone="solid"
                disabled={chosen.length === 0 || agent !== 'ready' || serverDown}
                pending={sending}
                onClick={onSend}
                className="max-sm:basis-full"
              >
                Ask agent to make components
              </Btn>
            )}
          </div>
        </>
      )}
      <p className="m-0 mt-4 text-[13px] text-muted-foreground">
        Checked {plural(scannedBoards, 'board')}.{' '}
        {ignored.length > 0 ? (
          <>
            {ignored.length} ignored.{' '}
            <LinkButton aria-expanded={showIgnored} onClick={() => setShowIgnored((value) => !value)}>
              {showIgnored ? 'Hide ignored' : 'Show ignored'}
            </LinkButton>
          </>
        ) : null}
      </p>
      {showIgnored && ignored.length > 0 ? (
        <ul className={cn(LIST, 'mt-3')}>
          {ignored.map((one) => (
            <li key={one.id} className={ROW}>
              <ElementPreview id={one.id} />
              <Text duplicate={one} component={titleOf(one)} />
              <Btn aria-label={`Restore ${one.title}`} disabled={serverDown} onClick={() => onRestore(one)}>
                Restore
              </Btn>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}
