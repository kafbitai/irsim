'use client'

import { useServerDown } from './use-server-status'
import { Dialog as DialogPrimitive } from 'radix-ui'
import type { ConvertCandidate } from '../lib/device-convert'
import { Button } from '../ui'

/**
 * One-time per-project prompt asking whether to resize old phone and tablet boards
 * that are taller than their device screen height so they scroll inside the device.
 */
export function DeviceConvertDialog({
  candidates,
  onConfirm,
  onDismiss,
}: {
  candidates: readonly ConvertCandidate[]
  onConfirm: () => void
  onDismiss: () => void
}) {
  const serverDown = useServerDown()
  if (candidates.length === 0) return null
  const count = candidates.length
  const heading =
    count === 1
      ? 'Resize 1 tall board to its device?'
      : `Resize ${count} tall boards to their device?`

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) onDismiss()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-dialog bg-black/35" />
        <DialogPrimitive.Content
          dir="ltr"
          lang="en"
          aria-labelledby="dc-title"
          aria-describedby="dc-desc"
          className="fixed left-1/2 top-1/2 z-dialog flex w-[calc(100%-32px)] max-w-[480px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-border bg-card text-foreground shadow-[0_24px_60px_rgba(20,22,26,0.18)] outline-none"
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
          <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-5">
            <span className="text-xs text-muted-foreground">Asked once for this project.</span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={onDismiss}>
                Not now
              </Button>
              <Button type="button" size="sm" onClick={onConfirm} disabled={serverDown}>
                Resize boards
              </Button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
