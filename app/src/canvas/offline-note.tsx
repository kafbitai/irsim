'use client'

import { cn } from '../ui'
import { useServerDown } from './use-server-status'

/** The reason beside a control that is off while the server does not answer. */
export function OfflineNote({ children, className }: { children: React.ReactNode; className?: string }) {
  if (!useServerDown()) return null
  return (
    <p role="status" className={cn('m-0 text-xs text-muted-foreground', className)}>
      {children}
    </p>
  )
}
