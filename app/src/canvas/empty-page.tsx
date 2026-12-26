'use client'

import { useState } from 'react'
import { Button } from '../ui'
import { Check, CopyIcon } from '../ui/icons'
import { copyPlainText } from './clipboard'
import { useSession } from './comments/use-session'
import { AgentComposer } from './composer'
import type { ComposerScope } from './composer-model'

const COMMAND = '/irsim'

/** The next step on a page with no boards: a prompt box, and with no agent session how to connect one. */
export function EmptyPage({
  page,
  title,
  scope,
  phone,
  focusSignal,
}: {
  page: string
  title: string
  scope: ComposerScope
  phone: boolean
  focusSignal: number
}) {
  const { loaded, sessions } = useSession()
  const [copied, setCopied] = useState(false)
  return (
    <section
      aria-label="Empty page"
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      className="absolute inset-x-4 top-40 z-controls mx-auto flex max-w-140 cursor-auto touch-auto flex-col gap-4 select-text sm:top-[29%]"
    >
      <div className="flex flex-col gap-1 text-center">
        <h2 className="m-0 text-xl font-semibold">What do you want to design?</h2>
        <p className="m-0 text-[13px] text-muted-foreground">Your agent draws the boards on {title}.</p>
      </div>
      {loaded && sessions.length === 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border-strong bg-card p-3 text-sm">
          <div className="min-w-55 flex-1">
            <div className="font-semibold">Connect an agent first</div>
            <p className="m-0 text-[13px] leading-4.5 text-muted-foreground">
              {phone ? (
                <>
                  Open your coding agent in this project, on its computer, and run{' '}
                  <code className="font-mono text-xs">{COMMAND}</code>.
                </>
              ) : (
                'Open your coding agent in this project and run this command. You can also add a board file to the design folder.'
              )}
            </p>
          </div>
          {phone ? null : (
            <Button
              variant="secondary"
              size="sm"
              aria-label={copied ? 'Copied' : `Copy the command ${COMMAND}`}
              onClick={() => void copyPlainText(COMMAND).then(() => setCopied(true), () => {})}
            >
              <code className="font-mono text-xs">{COMMAND}</code>
              {copied ? <Check className="size-3.5" /> : <CopyIcon className="size-3.5" />}
            </Button>
          )}
        </div>
      ) : null}
      <AgentComposer page={page} scope={scope} narrow={phone} sessionNote={false} focusSignal={focusSignal} />
    </section>
  )
}
