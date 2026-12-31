'use client'

import { useState } from 'react'
import type { BrowserProblem } from '../lib/browser-problem'
import { TriangleAlert, X } from '../ui/icons'
import { localUrl } from './project'
import { useMountEffect } from './use-mount-effect'
import { useServerDown } from './use-server-status'

const SETUP_URL = 'https://github.com/kafbitai/irsim/blob/main/docs/setup.md#browsers'

let dismissed = false

/** The message under the top bar while irsim serve has no browser to render with. */
export function BrowserNotice() {
  const down = useServerDown()
  const [problem, setProblem] = useState<BrowserProblem | null>(null)
  const [hidden, setHidden] = useState(dismissed)

  useMountEffect(() => {
    fetch(localUrl('/browser'), { cache: 'no-store' })
      .then((response) => (response.ok ? (response.json() as Promise<{ problem: BrowserProblem | null }>) : null))
      .then((body) => setProblem(body?.problem ?? null))
      .catch(() => {})
  })

  if (!problem || hidden || down) return null
  return (
    <div
      role="alert"
      className="flex min-h-12 shrink-0 items-start gap-2.5 border-b border-border bg-warning py-2 ps-4 pe-3 text-sm text-foreground max-sm:gap-3 max-sm:pe-2"
    >
      <span className="flex h-8 shrink-0 items-center text-warning-foreground">
        <TriangleAlert aria-hidden="true" className="size-4" />
      </span>
      <p className="m-0 min-w-0 flex-1 py-1.5 text-[13px] leading-5 wrap-anywhere">
        <span className="me-2.5 font-semibold text-warning-foreground max-sm:block">
          {problem.kind === 'override' ? 'IRSIM_BROWSER is not a browser' : 'No browser found'}
        </span>
        Thumbnails, design_canvas check, board pictures and change heatmaps do not work.{' '}
        {problem.kind === 'override' ? (
          <>
            IRSIM_BROWSER is set to <code className="font-mono text-xs">{problem.path}</code>, which is not an
            executable file. Point it at a browser or unset it, then restart irsim serve.{' '}
          </>
        ) : (
          'Install Chrome, Chromium, Brave or Edge, or set IRSIM_BROWSER to the path of one, then restart irsim serve. '
        )}
        <a
          href={SETUP_URL}
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-warning-foreground underline max-sm:block"
        >
          How to set up a browser
        </a>
      </p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => {
          dismissed = true
          setHidden(true)
        }}
        className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  )
}
