'use client'

import { useCallback, useEffect, useState } from 'react'
import type { Entry } from './history'

const NOTICE_MS = 4000
const UNDO_NOTICE_MS = 8000

export type Tone = 'error' | 'info'
/** `entry` is the history entry that the Undo button of the notice reverts. */
export type Notice = { message: string; tone: Tone; entry?: Entry | undefined }

/** A message for `Toast` that clears itself after four seconds, or eight with an Undo button. The tone defaults to `error`. */
export function useNotice() {
  const [notice, setNotice] = useState<Notice | null>(null)
  // Clears the message on a timer, an external system.
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), notice.entry ? UNDO_NOTICE_MS : NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [notice])
  const show = useCallback(
    (message: string | null, tone: Tone = 'error', entry?: Entry) =>
      setNotice(message === null ? null : { message, tone, entry }),
    [],
  )
  return [notice, show] as const
}

/** A short line at the bottom centre of the viewport, red for an error and plain for information. Only its Undo button takes the pointer. `raised` keeps it above the toolbar of a phone. It is drawn over the zoom bar and the narrow drawers, which can reach under it. */
export function Toast({
  message,
  tone = 'error',
  onUndo,
  raised = false,
}: {
  message: string | null
  tone?: Tone
  onUndo?: (() => void) | undefined
  raised?: boolean
}) {
  if (!message) return null
  return (
    <div
      role="alert"
      className={`pointer-events-none absolute z-toast mx-auto flex w-fit max-w-md items-center gap-3 rounded-xl border border-border bg-card text-sm shadow-[0_14px_36px_rgba(20,22,26,0.14)] ${
        raised ? 'inset-x-3 bottom-20' : 'inset-x-0 bottom-4'
      } ${onUndo ? 'py-1 ps-3 pe-1' : 'px-3 py-2'} ${
        tone === 'info' ? 'text-foreground' : 'text-destructive'
      }`}
    >
      <span>{message}</span>
      {onUndo ? (
        <button
          type="button"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onUndo}
          className="pointer-events-auto inline-flex h-7 shrink-0 cursor-pointer items-center rounded-lg border border-border-strong bg-background px-2.5 text-[13px] font-medium text-foreground hover:bg-accent"
        >
          Undo
        </button>
      ) : null}
    </div>
  )
}
