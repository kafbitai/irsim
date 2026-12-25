'use client'

import type { FileProblem } from '../lib/json-problem'
import { Button } from '../ui'
import { Check, CopyIcon, TriangleAlert } from '../ui/icons'
import { useState } from 'react'
import { copyPlainText } from './clipboard'

/** The text for an agent. It names the place in the file and holds no text of the file. */
export const loadPrompt = ({
  message,
  address,
  problem,
}: {
  message: string
  address: string
  problem?: FileProblem | undefined
}): string =>
  problem
    ? [
        `irsim cannot open any page, because ${problem.file} is not valid JSON.`,
        `Line ${problem.line}, column ${problem.column}: ${problem.reason}`,
        'Fix the file, then check it: irsim lint',
      ].join('\n')
    : [`irsim could not load ${address}`, `Error: ${message}`].join('\n')

/** In place of a page that did not load: where `canvas.json` is broken, or that the reason is not known. */
export function LoadError({
  message,
  url,
  problem,
  onRetry,
}: {
  message: string
  url: string
  problem?: FileProblem | undefined
  onRetry: () => void
}) {
  const [copied, setCopied] = useState(false)
  const answered = message.startsWith('HTTP ')
  const copy = () =>
    void copyPlainText(loadPrompt({ message, address: new URL(url, window.location.origin).href, problem })).then(
      () => setCopied(true),
      () => {},
    )
  return (
    <div className="flex min-h-screen items-center justify-center p-4 text-sm">
      <section
        role="alert"
        aria-label="Could not load"
        className="flex w-120 max-w-full flex-col gap-4 rounded-[14px] border border-border bg-card p-5"
      >
        <div className="flex flex-col gap-1">
          <h1 className="m-0 flex items-center gap-2 text-base leading-6 font-semibold">
            <TriangleAlert aria-hidden="true" className="size-4.5 shrink-0 text-destructive" />
            {problem ? 'irsim cannot read canvas.json' : 'irsim could not load this page'}
          </h1>
          <p className="m-0 text-[13px] leading-5 text-muted-foreground">
            {problem
              ? 'This file lists the pages. No page can open until it is fixed.'
              : answered
                ? `The server answered with an error (${message}) and gave no reason.`
                : 'The server did not answer.'}
          </p>
        </div>
        {problem ? (
          <div className="overflow-hidden rounded-[10px] border border-border">
            <div className="border-b border-border bg-secondary px-3 py-2 text-xs font-medium break-words">
              {problem.file}, line {problem.line}, column {problem.column}
            </div>
            <pre className="m-0 overflow-x-auto px-3 py-2.5 font-mono text-xs leading-5 text-muted-foreground select-text">
              {problem.lines.map(({ line, text }) => (
                <div key={line} className={line === problem.line ? 'text-destructive' : ''}>
                  {String(line).padEnd(String(problem.line + 1).length)}  {text}
                </div>
              ))}
            </pre>
            <div className="border-t border-border px-3 py-2 text-[13px] leading-4.5">{problem.reason}</div>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            className="pointer-coarse:h-11"
            icon={copied ? <Check className="size-3.5" /> : <CopyIcon className="size-3.5" />}
            onClick={copy}
          >
            {copied ? 'Copied' : 'Copy for agent'}
          </Button>
          <Button variant="secondary" size="sm" className="pointer-coarse:h-11" onClick={onRetry}>
            Try again
          </Button>
        </div>
        <p className="m-0 text-xs leading-4.5 text-muted-foreground">
          {problem
            ? 'This page opens by itself when the file is fixed. Copy for agent takes the file, line and column, not the text of the file.'
            : 'Copy for agent takes the address and the error code.'}
        </p>
      </section>
    </div>
  )
}
