'use client'

import { useState } from 'react'
import { Button } from '../../ui'
import { Send, Sparkles } from '../../ui/icons'
import type { ScopeNames } from '../composer-model'
import { ScopeLabel } from '../scope-names'
import { CommentSession } from './comment-actions'
import type { Comment, Session } from './types'

/** The head of a prompt thread: its number and what it was about, where a comment shows its pin and place. */
export function PromptPlace({ number, scope }: { number: number; scope: ScopeNames }) {
  const rest = scope.names.length - 1
  return (
    <>
      <span
        title={`Prompt P${number}`}
        className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-muted px-1.5 text-xs font-semibold tabular-nums"
      >
        <Sparkles aria-hidden="true" className="size-3" />P{number}
      </span>
      <span
        title={scope.names.join(', ')}
        className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
      >
        <ScopeLabel scope={scope} max={1} />
        {rest > 0 ? <span className="shrink-0">+{rest}</span> : null}
      </span>
    </>
  )
}

/** Shown on a prompt whose session ended before it took the prompt, or the last reply to it. */
export function NotSent({
  comment,
  sessions,
  sessionId,
  busy,
  onSend,
  onDiscard,
}: {
  comment: Comment
  sessions: Session[]
  /** The session new messages go to, offered first. */
  sessionId: string | null
  busy: boolean
  onSend: (sessionId: string) => void
  onDiscard: () => void
}) {
  const [picked, setPicked] = useState<string | null>(null)
  const live = (id: string | null) => sessions.some((session) => session.id === id)
  const target = live(picked) ? picked : live(sessionId) ? sessionId : null
  const first = comment.replies.length === 0
  return (
    <>
      <p role="alert" className="m-0 rounded-lg bg-destructive-tint px-2.5 py-2 text-xs text-destructive">
        The session ended before it received this {first ? 'prompt' : 'reply'}. Pick a session and send it
        again.
      </p>
      <CommentSession sessions={sessions} sessionId={target} disabled={busy} onPick={setPicked} />
      <div className="flex items-center justify-between gap-2">
        {first ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onDiscard}
            className="-ms-2 px-2 font-normal text-muted-foreground"
          >
            Discard
          </Button>
        ) : (
          <span />
        )}
        <Button
          size="sm"
          icon={<Send className="size-3.5" />}
          disabled={target === null}
          pending={busy}
          onClick={() => {
            if (target) onSend(target)
          }}
        >
          Send again
        </Button>
      </div>
    </>
  )
}
