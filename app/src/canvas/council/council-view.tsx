'use client'

import Link from 'next/link'
import { useState } from 'react'
import { AGENT_NAMES } from '../../lib/agents'
import type { Council, SeatSetup } from '../../lib/council/council-types'
import type { FoundAgent } from '../../lib/council/find-agents'
import { Badge, cn } from '../../ui'
import { Check, ChevronLeft } from '../../ui/icons'
import { SessionRow } from '../comments/session-row'
import { useSession } from '../comments/use-session'
import { sendAsk } from '../page-requests'
import { postCouncil } from './api'
import { allFindings, findingsPrompt, openSeat, plural, type SeatFinding, SEVERITY, toneOf } from './model'
import { Action, actionClass, HEADING } from './parts'
import { RoundTable } from './round-table'
import { FINDING, FindingText, SeatPanel, SECTION } from './seat-panel'

function Steps({ council }: { council: Council }) {
  const captured = council.images.length > 0
  const steps = [
    { label: 'Capture', done: captured, current: council.state === 'capturing' },
    { label: 'Score', done: council.state === 'done', current: council.state === 'running' || council.state === 'waiting' },
  ]
  return (
    <ol aria-label="Steps of this review" className="m-0 flex list-none items-center gap-2 px-4 pt-4 text-[13px] text-muted-foreground max-lg:hidden">
      {steps.map(({ label, done, current }) => (
        <li
          key={label}
          aria-current={current ? 'step' : undefined}
          className="flex h-7 items-center gap-1.5 rounded-full px-2.5 aria-[current=step]:bg-info aria-[current=step]:font-semibold aria-[current=step]:text-info-foreground"
        >
          {done ? <Check aria-hidden="true" className="size-3.5" /> : null}
          {label}
        </li>
      ))}
    </ol>
  )
}

/** The findings of all seats. When the review is done, the user picks the ones that go to a session. */
function Findings({ findings, dropped, onDrop }: { findings: SeatFinding[]; dropped: ReadonlySet<string>; onDrop?: (id: string) => void }) {
  return (
    <section className={SECTION}>
      <h2 className={HEADING}>Findings, most severe first</h2>
      {findings.map((finding) => (
        <label key={finding.id} className={cn(FINDING, onDrop && 'cursor-pointer')}>
          <span className="flex items-center gap-2">
            {onDrop ? (
              <input
                type="checkbox"
                aria-label={`Send this finding: ${finding.defect}`}
                checked={!dropped.has(finding.id)}
                onChange={() => onDrop(finding.id)}
                className="m-0 size-4 accent-primary"
              />
            ) : null}
            <Badge size="sm" tone={SEVERITY[finding.severity].tone}>
              {SEVERITY[finding.severity].label}
            </Badge>
            <span className="text-xs text-muted-foreground">{finding.by}</span>
          </span>
          <FindingText {...finding} />
        </label>
      ))}
    </section>
  )
}

function summaryOf(council: Council): { title: string; text: string } {
  if (council.state === 'capturing' || council.state === 'running') {
    return { title: 'Council review', text: 'Each seat scores the page once. No seat sees the scores of another, and nothing changes.' }
  }
  if (council.state === 'done') {
    return { title: 'The council is done', text: 'The page did not change. Send the findings you agree with to an agent session.' }
  }
  if (council.state === 'stopped') return { title: 'The review is stopped', text: 'Nothing runs. The verdicts that are in stay.' }
  if (council.state === 'failed') return { title: 'The board gave no pictures', text: council.problem ?? 'The board did not render.' }
  const seat = council.seats[openSeat(council)]
  const name = seat ? AGENT_NAMES[seat.agent] : 'A seat'
  const stay = council.seats.some(({ run }) => run.state === 'done') ? 'The review waits, and the verdicts that are in stay.' : 'The review waits.'
  if (seat?.run.state === 'failed') return { title: `${name} gave no verdict`, text: `${seat.run.message} ${stay}` }
  if (seat?.run.state === 'limit') return { title: `${name} reached its usage limit`, text: stay }
  return { title: 'A seat was stopped', text: stay }
}

export function CouncilView({
  council,
  agents,
  theme,
  backHref,
  newHref,
}: {
  council: Council
  agents: readonly FoundAgent[]
  theme: string
  backHref: string
  newHref: string
}) {
  const [open, setOpen] = useState<number | null>(null)
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set())
  const [sent, setSent] = useState<{ count: number; to: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { sessions, loaded, sessionId, pick } = useSession()
  const session = sessions.find(({ id }) => id === sessionId)

  const act = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
    setBusy(false)
  }
  const stop = () => act(() => postCouncil(`/api/council/${council.id}`, { action: 'stop' }))
  const run = (seat: number, setup?: SeatSetup) =>
    act(() => postCouncil(`/api/council/${council.id}`, { action: 'run', seat, ...(setup ? { setup } : {}) }))

  const tone = toneOf(council)
  const summary = summaryOf(council)
  const findings = allFindings(council)
  const chosen = findings.filter(({ id }) => !dropped.has(id))
  const done = council.state === 'done'
  const canStop = council.state === 'capturing' || council.state === 'running' || council.state === 'waiting'
  const waitsFor = council.state === 'waiting' ? openSeat(council) : -1
  const drop = (id: string) =>
    setDropped((old) => {
      const next = new Set(old)
      if (!next.delete(id)) next.add(id)
      return next
    })

  return (
    <main className="flex min-h-dvh flex-col bg-shell text-sm text-foreground lg:h-dvh lg:overflow-hidden">
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border bg-card px-2 lg:gap-3 lg:px-4">
        <Link href={backHref} aria-label="Back to canvas" className={cn(actionClass(), 'border-transparent bg-transparent ps-1.5 pe-2.5')}>
          <ChevronLeft aria-hidden="true" className="size-4" />
          <span className="max-lg:hidden">Back to canvas</span>
        </Link>
        <h1 className="m-0 truncate text-base leading-6 font-semibold">
          <span dir="auto">{council.title}</span>
          <span className="max-lg:hidden">, council review</span>
        </h1>
        <span role="status" className="flex">
          <Badge size="sm" tone={tone.tone}>
            {tone.label}
          </Badge>
        </span>
        <span className="flex-1" />
        {canStop ? (
          <Action className="text-destructive" disabled={busy} onClick={() => void stop()}>
            Stop
          </Action>
        ) : (
          <Link href={newHref} className={actionClass()}>
            New review
          </Link>
        )}
      </header>
      {error ? (
        <p role="alert" className="m-0 shrink-0 border-b border-border bg-destructive-tint px-4 py-2.5 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-w-0 flex-col items-center lg:min-h-0 lg:flex-1">
          <Steps council={council} />
          <div className="flex max-w-full items-center justify-center overflow-auto lg:min-h-0 lg:flex-1">
            <RoundTable council={council} theme={theme} open={open} onOpen={setOpen} />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 self-stretch border-t border-border bg-card p-3 lg:min-h-16 lg:flex-nowrap lg:px-4">
            <span className="flex flex-1 flex-col gap-0.5 max-lg:basis-full">
              <span className="text-[13px] font-semibold">A review changes nothing</span>
              <span className="text-xs text-muted-foreground">You choose which findings to send</span>
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-[13px] font-semibold tabular-nums">{plural(council.runs, 'judge run')}</span>
              <span className="text-xs text-muted-foreground">Each seat uses the plan of its own agent</span>
            </span>
          </div>
        </div>
        <aside
          aria-label={open === null ? 'This review' : 'Seat'}
          className="flex flex-col gap-[18px] border-border bg-card px-3 py-4 max-lg:flex-1 max-lg:border-t lg:w-[372px] lg:shrink-0 lg:overflow-auto lg:border-s lg:p-[18px]"
        >
          {open !== null ? (
            <SeatPanel key={open} council={council} seat={open} agents={agents} onRun={(seat, setup) => void run(seat, setup)} onStop={() => void stop()} onClose={() => setOpen(null)} />
          ) : (
            <>
              <section className={SECTION}>
                <h2 className="m-0 text-base font-semibold">{summary.title}</h2>
                <p className="m-0 text-[13px] leading-5 break-words text-muted-foreground">{summary.text}</p>
                {waitsFor >= 0 ? (
                  <span className="mt-1 flex flex-wrap gap-2">
                    <Action main disabled={busy} onClick={() => void run(waitsFor)}>
                      {council.seats[waitsFor]?.run.state === 'limit' ? 'Try now' : 'Run this seat again'}
                    </Action>
                    <Action onClick={() => setOpen(waitsFor)}>Change this seat</Action>
                  </span>
                ) : null}
                {done && findings.length > 0 ? (
                  <>
                    <Action
                      main
                      className="mt-1 self-start"
                      disabled={busy || !session || chosen.length === 0}
                      onClick={() =>
                        void act(async () => {
                          if (!session) return
                          await sendAsk({ sessionId: session.id, page: council.page, scope: 'board', board: council.board, prompt: findingsPrompt(council, chosen) })
                          setSent({ count: chosen.length, to: session.title })
                        })
                      }
                    >
                      Send {plural(chosen.length, 'finding')}
                    </Action>
                    <SessionRow sessions={sessions} loaded={loaded} sessionId={sessionId} onPick={pick} compact />
                    {sent ? (
                      <p role="status" className="m-0 text-[13px] text-success-foreground">
                        Sent {plural(sent.count, 'finding')} to {sent.to}. The answer shows in Threads on the canvas.
                      </p>
                    ) : null}
                  </>
                ) : null}
              </section>
              {findings.length > 0 ? <Findings findings={findings} dropped={dropped} {...(done ? { onDrop: drop } : {})} /> : null}
              <section className={SECTION}>
                <h2 className={HEADING}>Criteria</h2>
                <p dir="auto" className="m-0 text-[13px] leading-5">
                  {new Intl.ListFormat('en-GB').format(council.criteria.map(({ name }) => name))}, each 0 to 10, and one overall score. They do not change after the
                  start.
                </p>
              </section>
            </>
          )}
        </aside>
      </div>
    </main>
  )
}
