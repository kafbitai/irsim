import type { ReactNode } from 'react'
import { cn } from './cn'

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'agent'

const TONES: Record<StatusTone, string> = {
  neutral: 'text-muted-foreground',
  success: 'text-success-foreground',
  warning: 'text-warning-foreground',
  danger: 'text-destructive',
  info: 'text-info-foreground',
  agent: 'text-agent',
}

const TEXT = 'inline-flex h-5 shrink-0 items-center text-xs font-medium whitespace-nowrap'

/** A status: one colored word, or a dim one when nothing is asked of the reader. It has no fill and no border. */
export function StatusText({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: StatusTone
  children: ReactNode
  className?: string
}) {
  return (
    <span data-slot="status-text" data-tone={tone} className={cn(TEXT, 'gap-1.5', TONES[tone], className)}>
      {children}
    </span>
  )
}

/** A fact about an item, such as its size or how many are queued: a dim icon, then dim text. */
export function MetaText({
  icon,
  title,
  children,
  className,
}: {
  icon?: ReactNode
  title?: string
  children: ReactNode
  className?: string
}) {
  return (
    <span
      data-slot="meta-text"
      title={title}
      className={cn(TEXT, 'gap-1.5 text-muted-foreground tabular-nums', className)}
    >
      {icon ? (
        <span aria-hidden="true" className="inline-flex shrink-0 [&>svg]:size-3">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  )
}
