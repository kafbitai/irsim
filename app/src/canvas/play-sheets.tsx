'use client'

import { type ReactNode, type RefObject, useLayoutEffect, useRef } from 'react'
import { Button, IconButton } from '../ui'
import { Check, ChevronDown, ChevronLeft, MessageSquare, Monitor, RotateIcon, X } from '../ui/icons'
import { cn } from '../ui/cn'
import { CommentForm } from './comments/comment-form'
import type { PickedElement } from './comments/types'
import { useSession } from './comments/use-session'
import { useKeyboardInset } from './use-keyboard-inset'
import { useMountEffect } from './use-mount-effect'
import { type Entry, sizeEntries, ZoomMenu } from './viewport-bar'
import type { PresetId, ViewportState, ZoomMode } from './viewport'

const TOUCH = 'size-11 shrink-0 rounded-[10px] text-foreground'
const SHEET =
  'absolute inset-x-0 bottom-0 z-panel flex flex-col rounded-t-[14px] border-t border-border bg-card text-sm text-foreground shadow-[0_14px_36px_rgba(20,22,26,0.14)] outline-none'

/** The Play header when the full one does not fit: one row of 44 px targets. */
export function CompactPlayHeader({
  title,
  count,
  open,
  commenting,
  commentOff,
  onBack,
  onSize,
  onComment,
  onThreads,
  inert,
}: {
  title: string
  count: number
  open: 'size' | 'threads' | null
  commenting: boolean
  commentOff: boolean
  onBack: () => void
  onSize: () => void
  onComment: () => void
  onThreads: () => void
  inert: boolean
}) {
  return (
    <header
      inert={inert}
      className="relative z-10 flex h-13 shrink-0 items-center gap-1 border-b border-border bg-card px-1"
    >
      <IconButton
        label="Back to canvas"
        icon={<ChevronLeft className="size-5" />}
        className={TOUCH}
        onClick={onBack}
      />
      <span dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
        {title}
      </span>
      <IconButton
        label="Screen size and zoom"
        icon={<Monitor className="size-4.5" />}
        aria-haspopup="dialog"
        aria-expanded={open === 'size'}
        className={cn(TOUCH, open === 'size' && 'bg-secondary')}
        onClick={onSize}
      />
      <IconButton
        label="Comment"
        icon={<MessageSquare className="size-4.5" />}
        aria-pressed={commenting}
        disabled={commentOff}
        className={cn(TOUCH, commenting && 'bg-secondary')}
        onClick={onComment}
      />
      <IconButton
        label={`Show ${count} ${count === 1 ? 'comment' : 'comments'}`}
        icon={
          <span className="inline-grid h-6 min-w-6 place-items-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground tabular-nums">
            {count}
          </span>
        }
        aria-haspopup="dialog"
        aria-expanded={open === 'threads'}
        className={cn(TOUCH, 'w-auto min-w-11 px-2.5', open === 'threads' && 'bg-secondary')}
        onClick={onThreads}
      />
    </header>
  )
}

function Sheet({
  label,
  title,
  className,
  onClose,
  children,
}: {
  label: string
  title: string
  className?: string
  onClose: () => void
  children: ReactNode
}) {
  const box = useRef<HTMLElement>(null)
  useMountEffect(() => {
    const previous = document.activeElement
    box.current?.focus()
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  })
  return (
    <>
      <div
        aria-hidden="true"
        className="absolute inset-0 z-panel bg-[color-mix(in_srgb,var(--pick)_32%,transparent)]"
        onClick={onClose}
      />
      <section
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={cn(SHEET, className)}
      >
        <div className="flex h-11 shrink-0 items-center justify-between px-4">
          <h2 className="m-0 text-base font-semibold">{title}</h2>
          <IconButton
            label="Close"
            icon={<X className="size-4.5" />}
            className={cn(TOUCH, '-me-3')}
            onClick={onClose}
          />
        </div>
        {children}
      </section>
    </>
  )
}

export function SizeSheet({
  state,
  scale,
  zoom,
  zoomDisabled,
  boardSize,
  touch,
  onPreset,
  onRotate,
  onZoom,
  onTouch,
  onClose,
}: {
  state: ViewportState
  scale: number
  zoom: ZoomMode
  zoomDisabled: boolean
  boardSize: { width: number; height: number }
  touch: boolean
  onPreset: (id: PresetId) => void
  onRotate: () => void
  onZoom: (mode: ZoomMode) => void
  onTouch: () => void
  onClose: () => void
}) {
  const row = (entry: Entry) => {
    const on = state.preset === entry.id
    return (
      <button
        key={entry.id}
        type="button"
        role="radio"
        aria-checked={on}
        onClick={() => onPreset(entry.id)}
        className={cn(
          'flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-[10px] px-3 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
          on && 'bg-secondary',
        )}
      >
        <span className="inline-flex w-4 shrink-0">{on ? <Check className="size-3.5" /> : null}</span>
        <span className="flex-1">{entry.label}</span>
        <span className="text-[13px] text-muted-foreground tabular-nums">{entry.hint}</span>
      </button>
    )
  }
  return (
    <Sheet
      label="Screen size and zoom"
      title="Screen size"
      className="max-h-full overflow-y-auto pt-2 pb-5"
      onClose={onClose}
    >
      <div role="radiogroup" aria-label="Screen size" className="flex flex-col gap-1 px-4 pt-1">
        {sizeEntries(boardSize).map(row)}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={touch}
        onClick={onTouch}
        className="mx-4 my-1 flex h-12 shrink-0 cursor-pointer items-center justify-between border-t border-border px-3 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        Touch input
        <span
          aria-hidden="true"
          className={cn('relative h-6 w-10 rounded-full', touch ? 'bg-primary' : 'bg-input')}
        >
          <span
            className={cn(
              'absolute top-[3px] size-4.5 rounded-full',
              touch ? 'end-[3px] bg-primary-foreground' : 'start-[3px] bg-card',
            )}
          />
        </span>
      </button>
      <div className="flex shrink-0 gap-2 px-4">
        <Button
          variant="secondary"
          icon={<RotateIcon className="size-4" />}
          disabled={state.preset === 'fit'}
          className="h-11 flex-1 text-[13px]"
          onClick={onRotate}
        >
          Rotate
        </Button>
        <ZoomMenu zoom={zoom} onZoom={onZoom}>
          <Button
            variant="secondary"
            disabled={zoomDisabled}
            className="h-11 flex-1 text-[13px] tabular-nums"
          >
            {`Zoom ${Math.round(scale * 100)}%`}
            <ChevronDown className="size-3.5" />
          </Button>
        </ZoomMenu>
      </div>
    </Sheet>
  )
}

export function ThreadSheet({
  count,
  onClose,
  children,
}: {
  count: number
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Sheet
      label="Comments"
      title={`Comments (${count})`}
      className="h-160 max-h-[88%] overflow-hidden pt-2"
      onClose={onClose}
    >
      {children}
    </Sheet>
  )
}

const MARGIN = 16

export type Shift = { x: number; y: number }

/**
 * A new comment on a narrow window. The sheet sits above the phone keyboard, and `onShift` moves the
 * board so that the picked part, `target`, stays in view next to it.
 */
export function CommentSheet({
  pick,
  side,
  target,
  stage,
  shift,
  onShift,
  keepAs,
  onSave,
  onClose,
}: {
  pick: PickedElement
  /** The sheet takes the end half of the window, for a phone held sideways. */
  side: boolean
  target: RefObject<HTMLElement | null>
  stage: RefObject<HTMLElement | null>
  shift: Shift
  onShift: (next: Shift) => void
  keepAs: string
  onSave: (body: string, images: string[], sendTo: string | null) => Promise<void>
  onClose: () => void
}) {
  const box = useRef<HTMLElement>(null)
  const inset = useKeyboardInset()
  const { sessions, loaded, sessionId, pick: onPick } = useSession()
  const place = () => {
    const part = target.current?.getBoundingClientRect()
    const area = stage.current?.getBoundingClientRect()
    const sheet = box.current?.getBoundingClientRect()
    if (!part || !area || !sheet) return
    const clear = (start: number, end: number, from: number, to: number) =>
      Math.max(0, Math.min(end + MARGIN - to, start - from - MARGIN / 2))
    const next = {
      x: side ? clear(part.left + shift.x, part.right + shift.x, area.left, sheet.left) : 0,
      y: clear(
        part.top + shift.y,
        part.bottom + shift.y,
        area.top,
        side ? sheet.bottom : sheet.top,
      ),
    }
    if (Math.abs(next.x - shift.x) >= 1 || Math.abs(next.y - shift.y) >= 1) onShift(next)
  }
  const latest = useRef(place)
  useLayoutEffect(() => {
    latest.current = place
    place()
  })
  useMountEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(() => latest.current())
    observer.observe(element)
    return () => {
      observer.disconnect()
      onShift({ x: 0, y: 0 })
    }
  })
  return (
    <section
      ref={box}
      role="dialog"
      aria-label="New comment"
      className={cn(SHEET, 'gap-2 ps-1 pe-4 pt-2 pb-3', side && 'start-[45%]')}
      style={{ bottom: inset }}
    >
      <CommentForm
        pick={pick}
        sheet
        keepAs={keepAs}
        session={{ sessions, loaded, sessionId, onPick }}
        onSave={onSave}
        onCancel={onClose}
      />
    </section>
  )
}
