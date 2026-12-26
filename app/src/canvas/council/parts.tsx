import type { ComponentProps } from 'react'
import type { AgentId } from '../../lib/agents'
import { cn } from '../../ui'
import { AgentLogo } from '../../ui/agent-logo'

const BUTTON =
  'inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border px-3 text-[13px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 lg:h-[34px]'
const PLAIN = 'border-border-strong bg-card text-foreground hover:bg-secondary'
const MAIN = 'border-primary bg-primary font-semibold text-primary-foreground hover:bg-primary/90'

export const actionClass = (main = false): string => cn(BUTTON, main ? MAIN : PLAIN)

export function Action({ main = false, className, ...props }: ComponentProps<'button'> & { main?: boolean }) {
  return <button type="button" {...props} className={cn(actionClass(main), className)} />
}

export const HEADING = 'm-0 text-xs font-medium text-muted-foreground'
export const ICON_BUTTON =
  'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-40 lg:size-[34px]'

/** The mark of an agent in a circle, as on the round table. */
export function AgentDisc({ agent, size }: { agent: AgentId; size: 40 | 44 }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full border border-border bg-card"
      style={{ width: size, height: size }}
    >
      <AgentLogo agent={agent} size={16} />
    </span>
  )
}
