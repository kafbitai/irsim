'use client'

import { Button } from '../../ui'
import { Send } from '../../ui/icons'
import { type ReactNode, useState } from 'react'
import { useServerDown } from '../use-server-status'
import { sendLabel } from './model'
import { SessionRow } from './session-row'
import type { Session } from './types'

/** The composer, the session both sends go to, and, while there are drafts, the button that sends them. */
export function SendFooter({
  sessions,
  loaded,
  sessionId,
  draftCount,
  composer,
  onPick,
  onSend,
}: {
  sessions: Session[]
  loaded: boolean
  sessionId: string | null
  draftCount: number
  composer?: ReactNode
  onPick: (id: string) => void
  onSend: (sessionId: string) => Promise<void>
}) {
  const [pending, setPending] = useState(false)
  const serverDown = useServerDown()
  const send = async () => {
    if (!sessionId) return
    setPending(true)
    await onSend(sessionId).catch(() => {})
    setPending(false)
  }

  return (
    <footer className="flex flex-col shrink-0 gap-2 border-t border-border px-4 py-3">
      {composer}
      <SessionRow sessions={sessions} loaded={loaded} sessionId={sessionId} onPick={onPick} />
      {draftCount > 0 ? (
        <Button
          icon={<Send className="size-4" />}
          disabled={!sessionId || serverDown}
          pending={pending}
          onClick={send}
        >
          {sendLabel(draftCount)}
        </Button>
      ) : null}
    </footer>
  )
}
