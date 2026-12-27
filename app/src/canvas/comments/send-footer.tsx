'use client'

import { type ReactNode } from 'react'
import { SessionRow } from './session-row'
import type { Session } from './types'

/** The composer and the single "Sends to" row picking the session. */
export function SendFooter({
  sessions,
  loaded,
  sessionId,
  composer,
  onPick,
}: {
  sessions: Session[]
  loaded: boolean
  sessionId: string | null
  composer?: ReactNode
  onPick: (id: string) => void
}) {
  return (
    <footer className="flex shrink-0 flex-col gap-2 border-t border-border px-4 py-3">
      {composer}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="shrink-0">Sends to</span>
        <div className="min-w-0 flex-1">
          <SessionRow
            compact
            opens="up"
            hint
            sessions={sessions}
            loaded={loaded}
            sessionId={sessionId}
            onPick={onPick}
          />
        </div>
      </div>
    </footer>
  )
}
