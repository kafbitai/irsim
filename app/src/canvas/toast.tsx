'use client'

import { useCallback, useEffect, useState } from 'react'
import type { Entry } from './history'

const NOTICE_MS = 4000
export const UNDO_NOTICE_MS = 8000

export type Tone = 'error' | 'info'
/** `entry` is the history entry that the Undo button of the notice reverts. `undoable` extends the display duration for actions with a custom Undo or Redo button. */
export type Notice = { message: string; tone: Tone; entry?: Entry | undefined; undoable?: boolean | undefined }

/** A message for `Toast` that clears itself after four seconds, or eight with an Undo button. The tone defaults to `error`. */
export function useNotice() {
  const [notice, setNotice] = useState<Notice | null>(null)
  // Clears the message on a timer, an external system.
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(
      () => setNotice(null),
      notice.entry || notice.undoable ? UNDO_NOTICE_MS : NOTICE_MS,
    )
    return () => window.clearTimeout(timer)
  }, [notice])
  const show = useCallback(
    (message: string | null, tone: Tone = 'error', entry?: Entry, undoable?: boolean) =>
      setNotice(message === null ? null : { message, tone, entry, undoable }),
    [],
  )
  return [notice, show] as const
}

const BUTTON =
  'pointer-events-auto inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border-strong bg-background px-2.5 text-[13px] font-medium whitespace-nowrap text-foreground hover:bg-accent'

function ToastButton({ tall = false, onClick, children }: { tall?: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClick}
      className={`${BUTTON} ${tall ? 'h-9' : 'h-7'}`}
    >
      {children}
    </button>
  )
}

const BOX =
  'pointer-events-none absolute z-toast mx-auto flex w-fit max-w-md rounded-xl border border-border bg-card text-sm shadow-[0_14px_36px_rgba(20,22,26,0.14)]'
const placeOf = (raised: boolean) => (raised ? 'inset-x-3 bottom-20' : 'inset-x-0 bottom-4')

/** The message for boards the server kept against an outside write, at the place of `Toast`. On a phone (`raised`) the buttons go below the text. `KeptAnnouncer` reads it out, so the text is a plain label of the group here. */
export function KeptToast({
  message,
  detail,
  accept,
  raised = false,
  onShow,
  onAccept,
}: {
  message: string
  detail: string
  accept: string
  raised?: boolean
  onShow: () => void
  onAccept: () => void
}) {
  return (
    <div
      role="group"
      aria-label={message}
      className={`${BOX} ${placeOf(raised)} text-foreground ${raised ? 'flex-col gap-2 pt-2.5 pe-2 pb-2 ps-3' : 'items-center gap-4 py-2 ps-3 pe-2'}`}
    >
      <div className="min-w-0">
        <div>{message}</div>
        <div className="text-[13px] leading-[18px] text-muted-foreground">{detail}</div>
      </div>
      <div className="flex shrink-0 justify-end gap-1.5">
        <ToastButton tall={raised} onClick={onShow}>
          Show
        </ToastButton>
        <ToastButton tall={raised} onClick={onAccept}>
          {accept}
        </ToastButton>
      </div>
    </div>
  )
}

/** A live region that stays mounted, so a screen reader gets `text` once when it changes. */
export function KeptAnnouncer({ text }: { text: string }) {
  return (
    <div role="status" className="sr-only">
      {text}
    </div>
  )
}

/** A short line at the bottom centre of the viewport, red for an error and plain for information. Only its Undo button takes the pointer. `raised` keeps it above the zoom controls of a phone. It is drawn over the zoom bar and the narrow drawers, which can reach under it. */
export function Toast({
  message,
  tone = 'error',
  onUndo,
  actionLabel = 'Undo',
  raised = false,
}: {
  message: string | null
  tone?: Tone
  onUndo?: (() => void) | undefined
  actionLabel?: string
  raised?: boolean
}) {
  if (!message) return null
  return (
    <div
      role="alert"
      className={`${BOX} ${placeOf(raised)} items-center gap-3 ${onUndo ? 'py-1 ps-3 pe-1' : 'px-3 py-2'} ${
        tone === 'info' ? 'text-foreground' : 'text-destructive'
      }`}
    >
      <span>{message}</span>
      {onUndo ? <ToastButton onClick={onUndo}>{actionLabel}</ToastButton> : null}
    </div>
  )
}
