'use client'

import { AGENT_NAMES } from '../../lib/agents'
import type { SeatSetup } from '../../lib/council/council-types'
import type { FoundAgent } from '../../lib/council/find-agents'
import type { Effort } from '../../lib/council/judge-agent'
import { cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../ui'
import { AgentLogo } from '../../ui/agent-logo'
import { ChevronDown } from '../../ui/icons'
import { agentNote } from './model'

export const FIELD =
  'h-11 w-full min-w-0 rounded-[10px] border border-border-strong bg-card px-2.5 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring lg:h-9 lg:text-[13px]'
export const MENU_BUTTON = cn(
  FIELD,
  'flex cursor-pointer items-center justify-between gap-1.5 text-start text-sm disabled:cursor-not-allowed disabled:bg-secondary disabled:text-muted-foreground',
)
const EFFORT_LABEL: Record<Effort, string> = { low: 'Low', medium: 'Medium', high: 'High' }

/** The agent, model and effort of one seat. The parent lays the three fields out. */
export function SeatFields({
  seat,
  name,
  agents,
  onChange,
  classes = {},
}: {
  seat: SeatSetup
  /** Names the seat for a screen reader, such as "seat 1". */
  name: string
  agents: readonly FoundAgent[]
  onChange: (seat: SeatSetup) => void
  classes?: { agent?: string; model?: string; effort?: string }
}) {
  const hasEffort = agents.find(({ id }) => id === seat.agent)?.hasEffort ?? true
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`Agent of ${name}: ${AGENT_NAMES[seat.agent]}`} className={cn(MENU_BUTTON, 'font-semibold', classes.agent)}>
            <span className="truncate">{AGENT_NAMES[seat.agent]}</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent lang="en" align="start" className="w-[340px] max-w-[calc(100vw-24px)]">
          {agents.map((agent) => (
            <DropdownMenuItem
              key={agent.id}
              disabled={!agent.installed}
              // A model name belongs to one agent, so another agent starts with its own.
              onSelect={() => onChange({ agent: agent.id, ...(agent.hasEffort ? { effort: seat.effort ?? 'high' } : {}) })}
              className={cn('min-h-11 gap-3', agent.id === seat.agent && 'bg-accent')}
            >
              <AgentLogo agent={agent.id} />
              <span className="flex min-w-0 flex-col">
                <span className="text-[13px] font-semibold">{AGENT_NAMES[agent.id]}</span>
                <span className="text-xs text-muted-foreground">{agentNote(agent)}</span>
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        aria-label={`Model of ${name}`}
        placeholder={`Model set in ${AGENT_NAMES[seat.agent]}`}
        value={seat.model ?? ''}
        autoComplete="off"
        spellCheck={false}
        onChange={({ target }) => {
          const { model: _, ...rest } = seat
          onChange(target.value.trim() ? { ...rest, model: target.value.trim() } : rest)
        }}
        className={cn(FIELD, classes.model)}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={!hasEffort}>
          <button type="button" aria-label={`Effort of ${name}`} className={cn(MENU_BUTTON, classes.effort)}>
            <span className="truncate">{hasEffort ? EFFORT_LABEL[seat.effort ?? 'high'] : 'Set by the model'}</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent lang="en" align="start">
          {(Object.keys(EFFORT_LABEL) as Effort[]).map((effort) => (
            <DropdownMenuItem key={effort} onSelect={() => onChange({ ...seat, effort })} className={cn('text-[13px]', effort === seat.effort && 'bg-accent')}>
              {EFFORT_LABEL[effort]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
