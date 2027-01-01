'use client'

import { OfflineNote } from '../offline-note'
import { useServerDown } from '../use-server-status'
import Link from 'next/link'
import { Button, StatusText, Textarea } from '../../ui'
import { Check } from '../../ui/icons'
import { useState } from 'react'
import { SessionRow } from '../comments/session-row'
import { useSession } from '../comments/use-session'
import type { ApproveInput, ApprovalState, BoardApproval } from './use-approvals'

/**
 * Approve a board: the chosen agent session gets a turn that says the user confirmed the board,
 * so it can build it. The note is optional, for anything to add. The host shows it only for a New
 * or Changed board; an approved board shows its `Approved` status in the frame title.
 */
export function ApproveBox({
  board,
  state,
  approval,
  changesHref,
  onApprove,
}: {
  board: string
  state: ApprovalState | undefined
  approval: BoardApproval | undefined
  /** The address that shows what changed in a Changed board. */
  changesHref: string
  onApprove: (input: ApproveInput) => Promise<void>
}) {
  const { sessions, loaded, sessionId, pick } = useSession()
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const serverDown = useServerDown()

  const approve = async () => {
    if (!sessionId) return
    setPending(true)
    setError(null)
    try {
      await onApprove({ board, sessionId, note })
      setNote('')
      setSent(true)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <section aria-label="Approve" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 text-xs text-muted-foreground">Approval</h3>
        {state === 'new' ? (
          <StatusText tone="info">
            New
          </StatusText>
        ) : state === 'changed' ? (
          <span className="inline-flex items-center gap-2">
            <Link
              href={changesHref}
              inert={serverDown}
              className="text-xs font-medium text-foreground underline focus-visible:outline-2 focus-visible:outline-ring inert:opacity-50"
            >
              Show changes
            </Link>
            <StatusText tone="warning">
              Changed
            </StatusText>
          </span>
        ) : null}
      </div>
      <Textarea
        aria-label="Note for the agent (optional)"
        placeholder="Note for the agent (optional)"
        className="min-h-16 text-sm"
        maxLength={2000}
        value={note}
        onChange={(event) => {
          setNote(event.target.value)
          setSent(false)
        }}
      />
      <SessionRow sessions={sessions} loaded={loaded} sessionId={sessionId} onPick={pick} />
      <Button
        size="sm"
        icon={<Check className="size-4" />}
        disabled={!sessionId || serverDown}
        pending={pending}
        onClick={() => void approve()}
      >
        Approve and build
      </Button>
      <OfflineNote>irsim is not answering, so the board cannot be approved.</OfflineNote>
      {approval?.status === 'queued' ? (
        <p role="status" className="m-0 text-xs text-muted-foreground">
          Waiting for the agent to receive it.
        </p>
      ) : sent ? (
        <p role="status" className="m-0 text-xs text-muted-foreground">
          Sent. The agent will build {board}.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  )
}
