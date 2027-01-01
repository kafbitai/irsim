'use client'

import { useServerDown } from './use-server-status'
import { Dialog as DialogPrimitive } from 'radix-ui'
import type { ConvertCandidate, ConvertProjectSummary } from '../lib/device-convert'
import { Button } from '../ui'

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`

const deviceBreakdown = (phoneCount: number, tabletCount: number): string => {
  const parts: string[] = []
  if (phoneCount > 0) parts.push(`${phoneCount} phone`)
  if (tabletCount > 0) parts.push(`${tabletCount} tablet`)
  return parts.join(', ')
}

function projectScopeText(summary: ConvertProjectSummary | null | undefined, currentCount: number): string {
  if (!summary) {
    return `Resize all updates eligible phone and tablet boards across every page, then auto-layouts all pages as one undoable action.`
  }
  if (summary.totalPages <= 1) {
    return `Resize all resizes ${plural(currentCount, 'tall board', 'tall boards')} and auto-layouts this page as one undoable action.`
  }
  const breakdown = deviceBreakdown(summary.phoneCount, summary.tabletCount)
  const detail = breakdown ? ` (${breakdown})` : ''
  return `Resize all covers ${plural(summary.totalBoards, 'tall board', 'tall boards')} on ${plural(summary.affectedPages, 'page', 'pages')}${detail}, then auto-layouts all ${summary.totalPages} pages as one undoable action.`
}

/**
 * One-time per-project prompt asking whether to resize old phone and tablet boards
 * that are taller than their device screen height so they scroll inside the device.
 * Offers resizing just the current page's detected tall boards, or resizing all eligible
 * boards across every page followed by algorithmic auto layout on all pages.
 */
export function DeviceConvertDialog({
  candidates,
  projectSummary,
  resizingAll = false,
  error = null,
  onConfirm,
  onResizeAll,
  onDismiss,
}: {
  candidates: readonly ConvertCandidate[]
  projectSummary?: ConvertProjectSummary | null | undefined
  resizingAll?: boolean
  error?: string | null
  onConfirm: () => void
  onResizeAll?: (() => void) | undefined
  onDismiss: () => void
}) {
  const serverDown = useServerDown()
  if (candidates.length === 0) return null
  const count = candidates.length
  const heading =
    count === 1
      ? 'Resize 1 tall board to its device?'
      : `Resize ${count} tall boards to their device?`
  const busy = resizingAll
  const disabled = serverDown || busy
  const resizeAllCount = projectSummary ? projectSummary.totalBoards : count
  const resizeAllLabel = busy
    ? 'Resizing…'
    : projectSummary && projectSummary.totalPages > 1
      ? `Resize all (${resizeAllCount})`
      : 'Resize all'

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onDismiss()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-dialog bg-black/35" />
        <DialogPrimitive.Content
          dir="ltr"
          lang="en"
          aria-labelledby="dc-title"
          aria-describedby="dc-desc"
          className="fixed left-1/2 top-1/2 z-dialog flex w-[calc(100%-32px)] max-w-[520px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-border bg-card text-foreground shadow-[0_24px_60px_rgba(20,22,26,0.18)] outline-none"
        >
          <div className="px-5 pt-5 pb-3">
            <DialogPrimitive.Title
              id="dc-title"
              className="m-0 text-[17px] leading-6 font-semibold"
            >
              {heading}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description
              id="dc-desc"
              className="mt-1.5 mb-0 text-[13px] leading-[19px] text-muted-foreground"
            >
              These phone and tablet boards are taller than their device screen. Resizing them lets
              each page scroll inside the device. Nothing in the boards is deleted, and you can undo
              this change.
            </DialogPrimitive.Description>
          </div>
          <div
            role="list"
            aria-label="Boards to resize"
            className="mx-5 flex max-h-60 flex-col overflow-y-auto rounded-[10px] border border-border bg-surface"
          >
            {candidates.map((item, index) => (
              <div
                key={item.name}
                role="listitem"
                className={`flex items-center justify-between gap-3 px-3 py-2.5 ${
                  index < candidates.length - 1 ? 'border-b border-border' : ''
                }`}
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span dir="auto" className="truncate text-[13px] font-medium">
                    {item.title}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{item.deviceLabel}</span>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {item.from.width} × {item.from.height} →{' '}
                  <strong className="font-semibold text-foreground">
                    {item.to.width} × {item.to.height}
                  </strong>
                </span>
              </div>
            ))}
          </div>
          {onResizeAll ? (
            <p className="mx-5 mt-3 mb-0 text-xs leading-[17px] text-muted-foreground">
              {projectScopeText(projectSummary, count)}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="mx-5 mt-2 mb-0 text-xs leading-[17px] text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-5">
            <span className="text-xs text-muted-foreground">Asked once for this project.</span>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={onDismiss} disabled={busy}>
                Not now
              </Button>
              <Button
                type="button"
                variant={onResizeAll ? 'secondary' : 'primary'}
                size="sm"
                onClick={onConfirm}
                disabled={disabled}
              >
                Resize boards
              </Button>
              {onResizeAll ? (
                <Button type="button" size="sm" onClick={onResizeAll} disabled={disabled}>
                  {resizeAllLabel}
                </Button>
              ) : null}
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
