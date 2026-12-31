'use client'

import { ServerStrip } from '../server-strip'
import { useServerDown } from '../use-server-status'
import Link from 'next/link'
import { useState } from 'react'
import { AGENT_NAMES } from '../../lib/agents'
import { AgentLogo } from '../../ui/agent-logo'
import { judgingSeats, tooFewSeats } from '../../lib/council/climb-rule'
import type { Climb, Council, SeatSetup } from '../../lib/council/council-types'
import type { FoundAgent } from '../../lib/council/find-agents'
import { Badge, cn } from '../../ui'
import { Check, ChevronLeft } from '../../ui/icons'
import { SessionRow } from '../comments/session-row'
import { useSession } from '../comments/use-session'
import { sendAsk } from '../page-requests'
import { roundHref } from '../changes/pairs'
import { Segments } from '../segments'
import { postCouncil } from './api'
import { ClimbHistory } from './climb-history'
import { builderName, type ClimbAction, climbSteps, climbSummary, climbTone, limitUntil, mostRuns, roundOf, rulesOf, runsText, waysOutFor } from './climb-model'
import { allFindings, doneCount, findingsPrompt, limitText, openSeat, plural, problemSeats, type SeatFinding, SEVERITY, toneOf } from './model'
import { Action, actionClass, HEADING } from './parts'
import { RoundTable } from './round-table'
import { FINDING, FindingText, SeatPanel, SECTION, WaysSection } from './seat-panel'
import { localUrl } from '../project'

function Steps({ council }: { council: Council }) {
  const captured = council.images.length > 0
  const steps = council.climb ? climbSteps(council, council.climb) : [
    { label: 'Capture', done: captured, current: council.state === 'capturing' },
    { label: 'Score', done: council.state === 'done', current: council.state === 'running' || council.state === 'waiting' },
  ]
  return (
    <ol aria-label={council.climb ? 'Steps of this round' : 'Steps of this review'} className="m-0 flex list-none items-center gap-2 px-4 pt-4 text-[13px] text-muted-foreground max-lg:hidden">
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

const RULE_TONE = { Open: 'neutral', Yes: 'success', No: 'danger' } as const

/** What a round needs to be kept, and what the agent says it changed. */
function RoundFacts({ council, climb }: { council: Council; climb: Climb }) {
  const rules = rulesOf(council, climb)
  const version = climb.versions.at(-1)
  const changes = version?.changes ?? []
  return (
    <>
      {rules.length > 0 ? (
        <section className={SECTION}>
          <h2 className={HEADING}>To keep the new version</h2>
          {rules.map(({ state, text }) => (
            <div key={text} className="flex items-start gap-2.5 text-[13px] leading-5">
              <Badge size="sm" tone={RULE_TONE[state]} className="w-16 justify-center">
                {state}
              </Badge>
              <span className="flex-1">{text}</span>
            </div>
          ))}
        </section>
      ) : null}
      {changes.length > 0 ? (
        <section className={SECTION}>
          <h2 className={HEADING}>Changes in round {roundOf(climb)}</h2>
          <ol className="m-0 flex list-none flex-col gap-1 p-0">
            {changes.map((change, index) => (
              <li key={index} className="flex gap-2 text-[13px] leading-5">
                <span aria-hidden="true" className="text-muted-foreground">
                  {index + 1}.
                </span>
                <span dir="auto" className="min-w-0 break-words">
                  {change}
                </span>
              </li>
            ))}
          </ol>
          {version && version.images.length > 0 ? (
            <Link href={roundHref(council.page, council.board, council.id, roundOf(climb))} className={cn(actionClass(), 'mt-1 self-start')}>
              Show the change
            </Link>
          ) : null}
        </section>
      ) : null}
    </>
  )
}

type Tab = 'table' | 'climb'
const TABS: { id: Tab; label: string }[] = [
  { id: 'table', label: 'Round table' },
  { id: 'climb', label: 'Climb' },
]

function summaryOf(council: Council): { title: string; text: string; actions?: ClimbAction[] } {
  if (council.climb) return climbSummary(council, council.climb)
  if (council.state === 'capturing' || council.state === 'running') {
    return { title: 'Council review', text: 'Each seat scores the page once. No seat sees the scores of another, and nothing changes.' }
  }
  if (council.state === 'done') {
    const skipped = council.seats.flatMap((seat) => (seat.run.state === 'skipped' ? [AGENT_NAMES[seat.agent]] : []))
    if (skipped.length > 0) {
      const names = new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(skipped)
      return {
        title: `The council is done with ${doneCount(council)} of ${council.seats.length} verdicts`,
        text: `You skipped ${names}, so ${skipped.length === 1 ? 'its' : 'their'} findings are missing. Send the findings you agree with to an agent session, or start a climb.`,
      }
    }
    return { title: 'The council is done', text: 'The page did not change. Send the findings you agree with to an agent session, or start a climb.' }
  }
  if (council.state === 'stopped') return { title: 'The review is stopped', text: 'Nothing runs. The verdicts that are in stay.' }
  if (council.state === 'failed') return { title: 'The board gave no pictures', text: council.problem ?? 'The board did not render.' }
  const held = problemSeats(council)
  if (doneCount(council) === 0 && held.length > 0) {
    return { title: 'No seat gave a verdict', text: 'The review waits. It needs at least 1 verdict to end.' }
  }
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
  tab,
  onTab,
}: {
  council: Council
  agents: readonly FoundAgent[]
  theme: string
  backHref: string
  newHref: string
  /** A review has only the round table. */
  tab: Tab
  onTab: (tab: Tab) => void
}) {
  const [open, setOpen] = useState<number | null>(null)
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set())
  const [sent, setSent] = useState<{ count: number; to: string } | null>(null)
  const [pending, setBusy] = useState(false)
  const serverDown = useServerDown()
  const busy = pending || serverDown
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
  const stop = () => act(() => postCouncil(localUrl(`/council/${council.id}`), { action: 'stop' }))
  const run = (seat: number, setup?: SeatSetup) =>
    act(() => postCouncil(localUrl(`/council/${council.id}`), { action: 'run', seat, ...(setup ? { setup } : {}) }))
  const skip = (seat: number) => act(() => postCouncil(localUrl(`/council/${council.id}`), { action: 'skip', seat }))
  const dropSeat = (seat: number) => act(() => postCouncil(localUrl(`/council/${council.id}`), { action: 'drop', seat }))

  const post = (body: unknown) => act(() => postCouncil(localUrl(`/council/${council.id}`), body))
  const { climb } = council
  const builder = climb && sessions.find(({ id }) => id === climb.builder.sessionId)
  const builderMissing = Boolean(climb && council.state === 'paused' && climb.problem?.again !== 'capture' && loaded && !builder)
  const builderNote =
    !climb || climb.step !== 'build' || council.state !== 'running' || !loaded
      ? null
      : !builder
        ? `The session "${climb.builder.title}" is closed. Open it again, or move the prompt to another session in Threads on the canvas.`
        : builder.limit
          ? `${builderName(climb)} reached its usage limit${limitUntil(builder.limit)}. The prompt waits.`
          : null
  const decide = ({ does }: ClimbAction) =>
    does === 'run'
      ? run(waitsFor)
      : does === 'seat'
        ? setOpen(waitsFor)
        : typeof does === 'object' && 'runSeat' in does
          ? run(does.runSeat)
          : typeof does === 'string'
            ? post({ action: does, ...(does === 'continue' && builderMissing && sessionId ? { sessionId } : {}) })
            : post({ action: 'use', round: does.use })

  const tabs = climb ? (
    <Segments
      label="View"
      options={TABS}
      value={tab}
      onPick={(next) => {
        setOpen(null)
        onTab(next)
      }}
    />
  ) : null
  const tone = climb ? climbTone(council, climb) : toneOf(council)
  const summary = summaryOf(council)
  const findings = allFindings(council)
  const chosen = findings.filter(({ id }) => !dropped.has(id))
  const done = council.state === 'done' && !climb
  const canStop = council.state === 'paused' || council.state === 'capturing' || council.state === 'running' || council.state === 'waiting'
  const waitsFor = council.state === 'waiting' ? openSeat(council) : -1
  const heldSeats =
    council.state === 'waiting'
      ? problemSeats(council).filter((seat) => !climb || judgingSeats(council, climb).includes(seat))
      : []
  const tooFew = Boolean(climb && tooFewSeats(council, climb))
  const reviewNone = !climb && council.state === 'waiting' && doneCount(council) === 0 && heldSeats.length > 0
  const showOpenList = (Boolean(climb) && heldSeats.length >= 2) || reviewNone
  const ways = council.state === 'waiting' && !showOpenList && waitsFor >= 0 ? waysOutFor(council, tooFew ? heldSeats[0] ?? waitsFor : waitsFor) : null
  const drop = (id: string) =>
    setDropped((old) => {
      const next = new Set(old)
      if (!next.delete(id)) next.add(id)
      return next
    })

  return (
    <main className="flex min-h-dvh flex-col bg-shell text-sm text-foreground lg:h-dvh lg:overflow-hidden">
      <ServerStrip />
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border bg-card px-2 lg:gap-3 lg:px-4">
        <Link href={backHref} inert={serverDown} aria-label="Back to canvas" className={cn(actionClass(), 'border-transparent bg-transparent ps-1.5 pe-2.5 inert:opacity-50')}>
          <ChevronLeft aria-hidden="true" className="size-4" />
          <span className="max-lg:hidden">Back to canvas</span>
        </Link>
        <h1 className="m-0 truncate text-base leading-6 font-semibold">
          <span dir="auto">{council.title}</span>
          <span className="max-lg:hidden">{climb ? ', full climb' : ', council review'}</span>
        </h1>
        <span role="status" className="flex">
          <Badge size="sm" tone={tone.tone}>
            {tone.label}
          </Badge>
        </span>
        <span className="flex-1" />
        {tabs ? (
          <>
            <div className="max-lg:hidden">{tabs}</div>
            <span className="flex-1 max-lg:hidden" />
          </>
        ) : null}
        {canStop ? (
          <Action className="text-destructive" disabled={busy} onClick={() => void stop()}>
            Stop
          </Action>
        ) : (
          <Link href={newHref} inert={serverDown} className={cn(actionClass(), 'inert:opacity-50')}>
            {climb ? 'New council' : 'New review'}
          </Link>
        )}
      </header>
      {error ? (
        <p role="alert" className="m-0 shrink-0 border-b border-border bg-destructive-tint px-4 py-2.5 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {tabs ? <div className="px-3 pt-3 lg:hidden">{tabs}</div> : null}
        {climb && tab === 'climb' ? (
          <div className="flex min-w-0 flex-col lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            <ClimbHistory council={council} climb={climb} theme={theme} />
          </div>
        ) : (
        <div className="flex min-w-0 flex-col items-center lg:min-h-0 lg:flex-1">
          <Steps council={council} />
          <div className="flex max-w-full items-center justify-center overflow-auto lg:min-h-0 lg:flex-1">
            <RoundTable council={council} theme={theme} open={open} onOpen={setOpen} />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 self-stretch border-t border-border bg-card p-3 lg:min-h-16 lg:flex-nowrap lg:px-4">
            <span className="flex min-w-0 flex-1 items-center gap-2.5 max-lg:basis-full">
              {climb ? (
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-border">
                  <AgentLogo agent={climb.builder.agent} size={16} />
                </span>
              ) : null}
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[13px] font-semibold">{climb ? `${builderName(climb)} makes the changes` : 'A review changes nothing'}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {climb ? `Session "${climb.builder.title}". It has no seat.` : 'You choose which findings to send'}
                </span>
              </span>
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-[13px] font-semibold tabular-nums">{climb ? runsText(council.runs, mostRuns(council.seats.length, climb.budget)) : plural(council.runs, 'judge run')}</span>
              <span className="text-xs text-muted-foreground">Each seat uses the plan of its own agent</span>
            </span>
          </div>
        </div>
        )}
        <aside
          aria-label={open !== null ? 'Seat' : climb ? 'This round' : 'This review'}
          className="flex flex-col gap-[18px] border-border bg-card px-3 py-4 max-lg:flex-1 max-lg:border-t lg:w-[372px] lg:shrink-0 lg:overflow-auto lg:border-s lg:p-[18px]"
        >
          {open !== null ? (
            <SeatPanel
              key={open}
              council={council}
              seat={open}
              agents={agents}
              busy={busy}
              onRun={(seat, setup) => void run(seat, setup)}
              onSkip={(seat) => void skip(seat)}
              onDrop={(seat) => void dropSeat(seat)}
              onClose={() => setOpen(null)}
            />
          ) : (
            <>
              <section className={SECTION}>
                <h2 className="m-0 text-base font-semibold">{summary.title}</h2>
                <p className="m-0 text-[13px] leading-5 break-words text-muted-foreground">{summary.text}</p>
                {builderNote ? (
                  <p role="status" className="m-0 rounded-[10px] bg-warning px-3 py-2.5 text-[13px] leading-5 text-warning-foreground">
                    {builderNote}
                  </p>
                ) : null}
                {builderMissing ? <SessionRow sessions={sessions} loaded={loaded} sessionId={sessionId} onPick={pick} compact /> : null}
                {summary.actions && summary.actions.length > 0 ? (
                  <span className="mt-1 flex flex-wrap gap-2">
                    {summary.actions.map((action) => (
                      <Action
                        key={action.label}
                        main={action.main ?? false}
                        disabled={busy || (action.does === 'continue' && builderMissing && !session)}
                        onClick={() => void decide(action)}
                      >
                        {action.label}
                      </Action>
                    ))}
                  </span>
                ) : null}
                {waitsFor >= 0 && !climb && !reviewNone ? (
                  <span className="mt-1 flex flex-wrap gap-2">
                    <Action main disabled={busy} onClick={() => void run(waitsFor)}>
                      Run again
                    </Action>
                    <Action disabled={busy} onClick={() => setOpen(waitsFor)}>
                      Change seat
                    </Action>
                  </span>
                ) : null}
                {done ? (
                  <Link href={`${newHref}=climb`} inert={serverDown} className={cn(actionClass(true), 'mt-1 self-start inert:opacity-50')}>
                    Start a climb
                  </Link>
                ) : null}
                {done && findings.length > 0 ? (
                  <>
                    <Action
                      className="self-start"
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
              {showOpenList ? (
                <section className={SECTION}>
                  <h2 className={HEADING}>Seats without a verdict</h2>
                  {heldSeats.map((index) => {
                    const seat = council.seats[index]
                    if (!seat) return null
                    const name = AGENT_NAMES[seat.agent]
                    const text = seat.run.state === 'failed' ? seat.run.message : seat.run.state === 'limit' ? limitText(seat.run) : 'Stopped before it wrote a verdict.'
                    return (
                      <div key={index} className={cn(FINDING, 'gap-2')}>
                        <span className="flex flex-col gap-0.5">
                          <span className="font-semibold">{name}</span>
                          <span className="text-muted-foreground">{text}</span>
                        </span>
                        <span className="flex flex-wrap gap-2">
                          <Action aria-label={`Run ${name} again`} disabled={busy} onClick={() => void run(index)}>
                            Run again
                          </Action>
                          <Action aria-label={`Open the seat of ${name}`} disabled={busy} onClick={() => setOpen(index)}>
                            Open seat
                          </Action>
                        </span>
                      </div>
                    )
                  })}
                </section>
              ) : null}
              {ways ? <WaysSection ways={ways} busy={busy} onWay={(does) => (does === 'skip' ? void skip(tooFew ? heldSeats[0] ?? waitsFor : waitsFor) : void dropSeat(tooFew ? heldSeats[0] ?? waitsFor : waitsFor))} /> : null}
              {climb ? <RoundFacts council={council} climb={climb} /> : null}
              {findings.length > 0 && !climb ? <Findings findings={findings} dropped={dropped} {...(done ? { onDrop: drop } : {})} /> : null}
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
