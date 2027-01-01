'use client'

import { useServerDown } from '../use-server-status'
import { type ComponentProps, type ReactNode, useEffect, useRef } from 'react'
import { Button, cn } from '../../ui'
import { DialogLayer } from '../../ui/menu-layer'
import { Check, CircleAlert, X } from '../../ui/icons'
import { useMountEffect } from '../use-mount-effect'
import { focusableIn, keepFocus } from './keep-focus'

const BUTTON =
  'gap-1.5 rounded-[8px] px-3 font-medium max-sm:h-10 [&_svg]:size-4 disabled:border-border disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100'

export function Btn({
  tone = 'plain',
  className,
  ...rest
}: Omit<ComponentProps<typeof Button>, 'variant' | 'size'> & {
  tone?: 'plain' | 'solid' | 'quiet' | 'danger'
}) {
  return (
    <Button
      variant={tone === 'solid' ? 'primary' : tone === 'plain' ? 'secondary' : 'ghost'}
      size="sm"
      className={cn(
        BUTTON,
        tone === 'quiet' && 'text-muted-foreground',
        tone === 'danger' && 'text-destructive hover:bg-destructive-tint hover:text-destructive',
        className,
      )}
      {...rest}
    />
  )
}

export function LinkButton({ className, ...rest }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      className={cn(
        'min-h-6 cursor-pointer rounded-sm border-0 bg-transparent p-0 text-[13px] text-foreground underline underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...rest}
    />
  )
}

export const LIST = 'm-0 list-none overflow-hidden rounded-xl border border-border bg-card p-0'
export const ROW =
  'flex items-center gap-4 border-t border-border px-4 py-3.5 first:border-t-0 max-sm:flex-wrap max-sm:gap-x-3 max-sm:gap-y-2.5 max-sm:px-3'
export const FIELD = 'h-9 rounded-[8px] px-2.5 text-[13px] text-foreground md:text-[13px]'

export function Checkbox({ className, ...rest }: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <span className={cn('relative inline-grid size-4.5 shrink-0 place-items-center', className)}>
      <input
        type="checkbox"
        className="peer absolute inset-0 m-0 size-4.5 cursor-pointer appearance-none rounded-[5px] border-[1.5px] border-input bg-card checked:border-primary checked:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        {...rest}
      />
      <Check
        strokeWidth={2}
        aria-hidden="true"
        className="pointer-events-none relative hidden size-3 text-primary-foreground peer-checked:block"
      />
    </span>
  )
}

export function Blank({
  title,
  children,
  actions,
  role,
}: {
  title: string
  children?: ReactNode
  actions?: ReactNode
  role?: 'alert'
}) {
  return (
    <div
      role={role}
      className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-6 py-18 text-center text-sm leading-5"
    >
      <h3 className="m-0 text-base font-semibold">{title}</h3>
      {children}
      {actions ? <div className="mt-3 flex flex-wrap items-center justify-center gap-2">{actions}</div> : null}
    </div>
  )
}

export const BLANK_TEXT = 'm-0 max-w-110 text-[13px] text-muted-foreground'

const BONE = 'skeleton-pulse rounded-md bg-border-strong'
const BOX = 'flex flex-col gap-3 rounded-xl border border-border bg-card'

/** Only the text bars pulse. The large boxes stand still. */
export function Loading() {
  return (
    <div role="status" aria-label="Loading" className="mt-6">
      <div className={cn(BONE, 'mb-5 h-8.5 w-75 max-w-full')} />
      <div className="grid grid-cols-[minmax(0,1fr)_336px] items-start gap-6 max-[900px]:grid-cols-1">
        <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-2">
          {[1, 2, 3, 4, 5, 6].map((card) => (
            <div key={card} className={cn(BOX, 'h-43 p-3')}>
              <div className="flex-1 rounded-md bg-muted" />
              <div className={cn(BONE, 'h-2.5 w-2/3')} />
            </div>
          ))}
        </div>
        <div className={cn(BOX, 'h-105 p-4 max-[900px]:hidden')}>
          <div className={cn(BONE, 'h-3.5 w-1/2')} />
          <div className={cn(BONE, 'h-2.5 w-5/6')} />
          <div className={cn(BONE, 'h-2.5 w-2/3')} />
        </div>
      </div>
    </div>
  )
}

export function LoadError({
  what,
  reason,
  onRetry,
}: {
  what: string
  reason: string
  onRetry: () => void
}) {
  const serverDown = useServerDown()
  return (
    <div className="mt-6">
      <Blank
        role="alert"
        title={`Could not load the ${what}`}
        actions={
          <Btn tone="solid" disabled={serverDown} onClick={onRetry}>
            Try again
          </Btn>
        }
      >
        <p className={BLANK_TEXT}>{reason}</p>
      </Blank>
    </div>
  )
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span
      id={id}
      role="alert"
      className="mt-1.5 flex items-start gap-1.5 text-xs leading-[18px] text-destructive"
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      {children}
    </span>
  )
}

export const LABEL = 'mb-1.5 block text-[13px] font-medium'
export const HELP = 'mt-1.5 block text-xs leading-[18px] text-muted-foreground'
export const CODE =
  'm-0 overflow-y-auto rounded-[8px] border border-border bg-surface px-3 py-2.5 font-mono text-xs leading-[18px] whitespace-pre-wrap wrap-anywhere focus-visible:outline-2 focus-visible:outline-ring'

/**
 * A modal dialog: it focuses its first field, keeps the focus, closes on Escape and gives the focus
 * back. `sheet` fixes it to the bottom of a phone.
 */
export function Dialog({
  title,
  onClose,
  children,
  footer,
  sheet = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  sheet?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  useMountEffect(() => {
    const previous = document.activeElement
    const release = keepFocus(box.current)
    const { overflow } = document.documentElement.style
    document.documentElement.style.overflow = 'hidden'
    const body = box.current?.querySelector<HTMLElement>('[data-dialog-body]')
    const first =
      body?.querySelector<HTMLElement>('input, textarea, select, [role="combobox"]') ?? box.current
    first?.focus()
    return () => {
      release?.()
      document.documentElement.style.overflow = overflow
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
      else document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
    }
  })
  return (
    <div
      className={cn(
        'fixed inset-0 z-dialog flex items-center justify-center bg-[rgba(20,22,26,0.36)] p-6',
        sheet && 'max-sm:items-end max-sm:p-0',
      )}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={(event) => {
          // A list opened from a field renders outside the dialog, and handles its own keys.
          if (!event.currentTarget.contains(event.target as Node)) return
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }
          if (event.key !== 'Tab') return
          const items = focusableIn(event.currentTarget)
          const edge = event.shiftKey ? items[0] : items.at(-1)
          if (event.target !== edge && event.target !== event.currentTarget) return
          event.preventDefault()
          ;(event.shiftKey ? items.at(-1) : items[0])?.focus()
        }}
        className={cn(
          'flex max-h-full w-full max-w-130 flex-col overflow-hidden rounded-xl border border-border bg-card text-sm leading-5 text-foreground shadow-[0_14px_36px_rgba(20,22,26,0.18)] outline-none',
          sheet && 'max-w-105 max-sm:max-w-none max-sm:rounded-b-none max-sm:rounded-t-2xl',
        )}
      >
        <header className="flex h-13 shrink-0 items-center gap-2 border-b border-border ps-4 pe-2.5">
          <h2 className="m-0 min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-[8px] text-muted-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </header>
        <div data-dialog-body className={cn('min-h-0 overflow-y-auto', !sheet && 'flex flex-col gap-4.5 p-4')}>
          <DialogLayer value>{children}</DialogLayer>
        </div>
        {footer ? (
          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-4 py-3">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  )
}

export type Message = { text: string; tone?: 'error'; undo?: () => void }

const MESSAGE_MS = 4000
const UNDO_MS = 10_000

/** A message with an optional Undo. It stays while the pointer or the focus is on it. */
export function MessageBar({ message, onClose }: { message: Message; onClose: () => void }) {
  const timer = useRef(0)
  const start = () => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(onClose, message.undo ? UNDO_MS : MESSAGE_MS)
  }
  const stop = () => window.clearTimeout(timer.current)
  // Closes the message on a timer, an external system.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    start()
    return stop
  }, [message])
  return (
    <div
      role={message.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={stop}
      onMouseLeave={start}
      onFocus={stop}
      onBlur={start}
      className="fixed bottom-6 left-1/2 z-toast flex w-max max-w-[min(calc(100%-32px),40rem)] -translate-x-1/2 items-center gap-3.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-[13px] leading-5 shadow-[0_14px_36px_rgba(20,22,26,0.14)] max-sm:w-[calc(100%-32px)]"
    >
      <span className={cn('min-w-0 wrap-anywhere', message.tone === 'error' && 'text-destructive')}>
        {message.text}
      </span>
      {message.undo ? (
        <LinkButton
          className="shrink-0 font-medium"
          onClick={() => {
            onClose()
            message.undo?.()
          }}
        >
          Undo
        </LinkButton>
      ) : null}
    </div>
  )
}
