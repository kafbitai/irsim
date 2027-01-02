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
  hideSession = false,
  onPick,
}: {
  sessions: Session[]
  loaded: boolean
  sessionId: string | null
  composer?: ReactNode
  /** Omit the separate "Sends to" row when the composer displays the inline session pill. */
  hideSession?: boolean
  onPick: (id: string) => void
}) {
  return (
    <footer
      className={
        hideSession
          ? 'flex shrink-0 flex-col gap-2 border-t border-border px-3 py-2'
          : 'flex shrink-0 flex-col gap-2.5 border-t border-border px-4 py-3'
      }
    >
      {composer}
      {hideSession ? null : (
        <div className="flex flex-col gap-1">
          <span className="text-xs leading-4 font-medium text-muted-foreground">Sends to</span>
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
      )}
    </footer>
  )
}
