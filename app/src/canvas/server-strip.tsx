'use client'

import { useState } from 'react'
import { Check, CopyIcon, Unplug } from '../ui/icons'
import { copyPlainText } from './clipboard'
import { useServerDown } from './use-server-status'

const COMMAND = 'irsim serve'

/** The message under the top bar while the server does not answer. It leaves by itself. */
export function ServerStrip() {
  const down = useServerDown()
  const [copied, setCopied] = useState(false)
  if (!down) return null
  return (
    <div
      role="alert"
      className="flex min-h-21 shrink-0 items-center gap-3 border-b border-border bg-destructive-tint px-4 py-2 text-sm text-foreground sm:h-12 sm:min-h-0 sm:py-0"
    >
      <Unplug aria-hidden="true" className="size-4 shrink-0 text-destructive max-sm:size-4.5" />
      <p className="m-0 flex min-w-0 flex-1 gap-2.5 max-sm:flex-col max-sm:gap-0">
        <span className="shrink-0 font-semibold text-destructive">irsim is not answering</span>
        <span className="min-w-0 truncate text-[13px] leading-5 max-sm:hidden">
          Changes are not saved. If it stopped, start it again. This page reconnects by itself.
        </span>
        <span className="text-[13px] leading-4.5 sm:hidden">
          Changes are not saved. If it stopped, run <code className="font-mono text-xs">{COMMAND}</code>{' '}
          on its computer.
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
