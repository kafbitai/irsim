'use client'

import { useState } from 'react'
import { AlertCircle, RefreshCw } from 'lucide-react'
import { Check, CopyIcon, Unplug } from '../ui/icons'
import { copyPlainText } from './clipboard'
import { offlineCounts, useOfflineQueue } from './use-offline-queue'
import { useServerDown } from './use-server-status'

const COMMAND = 'irsim serve'

/** The message under the top bar while the server does not answer or saved items are syncing or failed. */
export function ServerStrip({ onOpenThreads }: { onOpenThreads?: (() => void) | undefined } = {}) {
  const down = useServerDown()
  const { ops, storageError } = useOfflineQueue()
  const counts = offlineCounts(ops)
  const [copied, setCopied] = useState(false)

  if (down) {
    return (
      <div
        role="alert"
        className="flex min-h-21 shrink-0 items-center gap-3 border-b border-border bg-destructive-tint px-4 py-2 text-sm text-foreground sm:h-12 sm:min-h-0 sm:py-0"
      >
        <Unplug aria-hidden="true" className="size-4 shrink-0 text-destructive max-sm:size-4.5" />
        <p className="m-0 flex min-w-0 flex-1 gap-2.5 max-sm:flex-col max-sm:gap-0">
          <span className="shrink-0 font-semibold text-destructive">irsim is not answering</span>
          <span className="min-w-0 truncate text-[13px] leading-5 max-sm:hidden">
            Comments and replies are kept in this browser and sent when irsim runs again.
          </span>
          <span className="text-[13px] leading-4.5 sm:hidden">
            Comments and replies are kept in this browser and sent when irsim runs again.
          </span>
        </p>
        <button
          type="button"
          aria-label={copied ? 'Copied' : `Copy the command ${COMMAND}`}
          onClick={() => void copyPlainText(COMMAND).then(() => setCopied(true), () => {})}
          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-background px-2.5 text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring max-sm:hidden"
        >
          <code className="font-mono text-xs">{COMMAND}</code>
          {copied ? <Check className="size-3.5" /> : <CopyIcon className="size-3.5" />}
        </button>
      </div>
    )
  }

  if (counts.sending > 0 || counts.queued > 0) {
    const active = counts.sending + counts.queued
    return (
      <div
        role="status"
        className="flex min-h-12 shrink-0 items-center gap-3 border-b border-border bg-info px-4 py-2 text-sm text-foreground sm:h-12 sm:py-0"
      >
        <RefreshCw aria-hidden="true" className="size-4 shrink-0 animate-spin text-info-foreground" />
        <p className="m-0 flex min-w-0 flex-1 gap-2.5 max-sm:flex-col max-sm:gap-0">
          <span className="shrink-0 font-semibold text-info-foreground">
            {`Sending ${active} saved ${active === 1 ? 'item' : 'items'}...`}
          </span>
          <span className="min-w-0 truncate text-[13px] leading-5 text-foreground">
            Sending comments and replies kept in this browser one at a time.
          </span>
        </p>
      </div>
    )
  }

  if (counts.failed > 0) {
    return (
      <div
        role="alert"
        className="flex min-h-12 shrink-0 items-center gap-3 border-b border-border bg-destructive-tint px-4 py-2 text-sm text-foreground sm:h-12 sm:py-0"
      >
        <AlertCircle aria-hidden="true" className="size-4 shrink-0 text-destructive" />
        <p className="m-0 flex min-w-0 flex-1 gap-2.5 max-sm:flex-col max-sm:gap-0">
          <span className="shrink-0 font-semibold text-destructive">
            {`${counts.failed} saved ${counts.failed === 1 ? 'item' : 'items'} could not be sent`}
          </span>
          <span className="min-w-0 truncate text-[13px] leading-5 text-foreground">
            Open Threads to retry, copy, or discard {counts.failed === 1 ? 'it' : 'them'}.
          </span>
        </p>
        {onOpenThreads ? (
          <button
            type="button"
            onClick={onOpenThreads}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center rounded-lg border border-border-strong bg-background px-2.5 text-[13px] font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring max-sm:h-11 max-sm:px-3"
          >
            <span className="max-sm:hidden">Open Threads</span>
            <span className="sm:hidden">Threads</span>
          </button>
        ) : null}
      </div>
    )
  }

  if (storageError) {
    return (
      <div
        role="status"
        className="flex min-h-12 shrink-0 items-center gap-3 border-b border-border bg-warning px-4 py-2 text-[13px] text-warning-foreground"
      >
        <span className="min-w-0 flex-1">{storageError}</span>
      </div>
    )
  }

  return null
}
