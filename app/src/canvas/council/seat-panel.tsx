'use client'

import { useState } from 'react'
import { AGENT_NAMES } from '../../lib/agents'
import { comparedWith, isDropped, isSkipped, seatJob } from '../../lib/council/climb-rule'
import type { Council, Pick, SeatSetup } from '../../lib/council/council-types'
import type { FoundAgent } from '../../lib/council/find-agents'
import type { Finding, Verdict } from '../../lib/council/verdict'
import { cn, StatusText } from '../../ui'
import { X } from '../../ui/icons'
import { climbSeat, roundOf, signed, versionName, waysOutFor, type WaysOut } from './climb-model'
import { clock, limitText, modelText, plural, SEVERITY } from './model'
import { Action, actionClass, AgentDisc, HEADING, ICON_BUTTON } from './parts'
import { SeatFields } from './seat-fields'
import { localUrl } from '../project'

export const SECTION = 'flex flex-col gap-2'
export const FINDING = 'flex flex-col gap-1 rounded-[10px] border border-border px-3 py-2.5 text-[13px] leading-[18px]'

export function FindingText({ defect, fix }: Finding) {
  return (
    <>
      <span dir="auto" className="font-medium">
        {defect}
      </span>
      <span dir="auto" className="text-muted-foreground">
        Fix: {fix}
      </span>
    </>
  )
}

const PICKED: Record<Pick['choice'], string> = {
  new: 'Picked the new version.',
  kept: 'Picked the last kept version.',
  same: 'No difference that matters.',
}

/** `old` is the verdict of the same seat on the version `since`, which the scores are compared with. */
function VerdictText({ verdict, criteria, old, since, pick }: { verdict: Verdict; criteria: readonly string[]; old?: Verdict; since?: string; pick?: Pick }) {
  const scores = [
    ...criteria.map((name) => [name, verdict.scores[name] ?? 0, old?.scores[name]] as const),
    ['Overall', verdict.overall, old?.overall] as const,
  ]
  return (
    <>
      <p dir="auto" className="m-0 text-[15px] leading-[22px] font-medium">
        &quot;{verdict.sentence}&quot;
      </p>
      <section className={SECTION}>
        <h2 className={HEADING}>{old ? `Scores, and the change from ${since}` : 'Scores'}</h2>
        {scores.map(([name, score, before], index) => (
          <div key={name} className="flex items-center gap-2.5 text-[13px]">
            <span title={name} className={cn('w-20 truncate', index === scores.length - 1 && 'font-semibold')}>
              {name}
            </span>
            <span className="relative h-1.5 flex-1 overflow-hidden rounded-[3px] bg-muted">
              <span className="absolute inset-y-0 start-0 rounded-[3px] bg-foreground" style={{ width: `${score * 10}%` }} />
            </span>
            <span className="w-[18px] text-end font-semibold tabular-nums">{score}</span>
            {before === undefined ? null : <span className="w-6 text-xs text-muted-foreground tabular-nums">{signed(score - before)}</span>}
          </div>
        ))}
      </section>
      {pick ? (
        <section className={SECTION}>
          <h2 className={HEADING}>Blind pick</h2>
          <p dir="auto" className="m-0 text-[13px] leading-5">
            {PICKED[pick.choice]} &quot;{pick.reason}&quot;
          </p>
        </section>
      ) : null}
      <section className={SECTION}>
        <h2 className={HEADING}>{plural(verdict.findings.length, 'finding')}</h2>
        {verdict.findings.map((finding, index) => (
          <div key={index} className={FINDING}>
            <span className="flex items-center gap-2">
              <StatusText tone={SEVERITY[finding.severity].tone}>
                {SEVERITY[finding.severity].label}
              </StatusText>
              <span dir="auto" className="min-w-0 text-xs text-muted-foreground">
                {finding.criterion}, {finding.evidence}
              </span>
            </span>
            <FindingText {...finding} />
          </div>
        ))}
      </section>
      {verdict.strengths.length > 0 ? (
        <section className={SECTION}>
          <h2 className={HEADING}>Keep</h2>
          {verdict.strengths.map((strength) => (
            <p key={strength} dir="auto" className="m-0 text-[13px] leading-5">
              {strength}
            </p>
          ))}
        </section>
      ) : null}
    </>
  )
}

export function WaysSection({
  ways,
  busy,
  onWay,
}: {
  ways: WaysOut
  busy: boolean
  onWay: (does: 'skip' | 'drop') => void
}) {
  return (
    <section className={cn(SECTION, 'gap-3')}>
      <h2 className={HEADING}>{ways.title}</h2>
      {ways.list.map((way) => (
        <div key={way.label} className="flex items-start gap-3">
          <Action className="w-[124px] shrink-0 px-2" disabled={busy || way.disabled} onClick={() => onWay(way.does)}>
            {way.label}
          </Action>
          <span className="flex-1 text-[13px] leading-[18px] text-muted-foreground">{way.text}</span>
        </div>
      ))}
      {ways.blocked ? <p className="m-0 text-[13px] leading-[18px]">{ways.blocked}</p> : null}
    </section>
  )
}

/** What one seat is doing or has said, with the ways out when it has no verdict. */
export function SeatPanel({
  council,
  seat,
  agents,
  busy = false,
  onRun,
  onSkip,
  onDrop,
  onClose,
}: {
  council: Council
  seat: number
  agents: readonly FoundAgent[]
  busy?: boolean
  onRun: (seat: number, setup?: SeatSetup) => void
  onSkip: (seat: number) => void
  onDrop: (seat: number) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<SeatSetup | null>(null)
  const shown = council.seats[seat]
  if (!shown) return null
  const { run, ...setup } = shown
  const name = AGENT_NAMES[setup.agent]
  const { climb } = council
  const dropped = Boolean(climb && isDropped(climb, seat))
  const skipped = climb ? isSkipped(climb, seat) : run.state === 'skipped'
  const building = Boolean(climb && (climb.step === 'build' || climb.step === 'capture'))
  const round = climb ? roundOf(climb) : 0
  const droppedFrom = climb?.dropped?.[seat]
  const open = climb
    ? climb.used === undefined && !climb.end && council.state !== 'stopped' && council.state !== 'paused'
    : council.state !== 'done' && council.state !== 'stopped' && council.state !== 'failed'
  const problem = dropped
    ? {
        title: droppedFrom ? `Dropped in round ${droppedFrom}` : 'Dropped',
        text: climb?.end
          ? `This seat did not judge round ${round}.`
          : 'This seat judges no more rounds. When you bring it back, it first scores the last kept version twice, as every seat did at the start.',
        tone: 'bg-secondary text-foreground',
      }
    : skipped
      ? {
          title: climb ? `Skipped in round ${round}` : 'Skipped',
          text: climb
            ? climb.end
              ? `This seat did not count in round ${round}.`
              : `This seat does not count in round ${round} and is back in round ${round + 1}. Run it again to put it back into round ${round}.`
            : 'The review ended without this seat. Run it again to add its verdict and findings.',
          tone: 'bg-secondary text-foreground',
        }
      : building
        ? null
        : run.state === 'limit'
          ? {
              title: limitText(run),
              text: run.resetsAt
                ? `${name} stopped before it wrote a verdict.${run.retryAt ? ` irsim runs this seat again at ${clock(run.retryAt)}.` : ''}`
                : `${name} reached its usage limit. irsim does not know when it ends, so run this seat again yourself.`,
              tone: 'bg-warning text-warning-foreground',
            }
          : run.state === 'failed'
            ? { title: 'No verdict', text: run.message, tone: 'bg-destructive-tint text-destructive' }
            : run.state === 'stopped'
              ? { title: 'Stopped', text: 'This seat was stopped before it wrote a verdict.', tone: 'bg-secondary' }
              : null
  // Without pictures no seat can run.
  const judging = climb ? !building && (climb.step === 'baseline' || climb.versions.at(-1)?.result === 'open') : true
  const canRun = climb
    ? climb.used === undefined && !climb.end && (dropped || (council.state !== 'paused' && judging && (skipped || seatJob(climb, seat) !== null)))
    : council.images.length > 0
  const showWays = !dropped && !skipped && !building && open && (run.state === 'failed' || run.state === 'limit' || run.state === 'stopped')
  const ways = showWays ? waysOutFor(council, seat) : null
  const showLog = !dropped && !skipped && !building && run.startedAt && (run.state === 'failed' || (run.state === 'limit' && !run.resetsAt))
  const now = climb && climbSeat(council, climb, seat)
  const version = climb?.versions.at(-1)
  const against = climb && comparedWith(climb)
  const verdict = climb ? version?.verdicts[seat] : run.state === 'done' ? run.verdict : null
  const old = against?.version.verdicts[seat]
  const pick = version?.picks[seat]
  const waits = !dropped && !skipped && (run.state === 'waiting' || run.state === 'working' || (climb !== undefined && !problem && !verdict))
  return (
    <>
      <div className="flex items-center gap-3">
        <AgentDisc agent={setup.agent} size={44} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-base font-semibold">{name}</span>
          <span className="truncate text-xs text-muted-foreground">{modelText(setup)}</span>
        </span>
        <button type="button" aria-label="Close seat" onClick={onClose} className={ICON_BUTTON}>
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      {problem ? (
        <div className={cn('flex flex-col gap-2.5 rounded-xl p-3 text-[13px] leading-[18px]', problem.tone)}>
          <span className="font-semibold">{problem.title}</span>
          <span className="break-words">{problem.text}</span>
          {canRun || showLog ? (
            <span className="flex flex-wrap gap-2">
              {canRun ? (
                dropped ? (
                  <Action disabled={busy} onClick={() => onRun(seat)}>
                    Bring back
                  </Action>
                ) : (
                  <>
                    <Action disabled={busy} onClick={() => onRun(seat)}>
                      Run again
                    </Action>
                    <Action aria-expanded={draft !== null} disabled={busy} onClick={() => setDraft(draft ? null : setup)}>
                      Change seat
                    </Action>
                  </>
                )
              ) : null}
              {showLog ? (
                <a href={localUrl(`/council/${council.id}/log`, { seat: String(seat) })} target="_blank" rel="noreferrer" className={actionClass()}>
                  Open the log
                </a>
              ) : null}
            </span>
          ) : null}
        </div>
      ) : null}
      {ways ? <WaysSection ways={ways} busy={busy} onWay={(does) => (does === 'skip' ? onSkip(seat) : onDrop(seat))} /> : null}
      {problem && draft ? (
        <section className={SECTION} aria-label="Change seat">
          <SeatFields seat={draft} name="this seat" agents={agents} onChange={setDraft} />
          <Action
            main
            className="self-start"
            onClick={() => {
              onRun(seat, draft)
              setDraft(null)
            }}
          >
            Run this seat
          </Action>
        </section>
      ) : null}
      {waits ? (
        <div className="flex flex-col gap-2.5 rounded-xl bg-secondary p-3 text-[13px] leading-[18px]">
          <span className="font-semibold">
            {now ? (run.state === 'working' ? now.text : 'Not started') : run.state === 'waiting' ? 'Not started' : run.state === 'working' && run.opened ? `Opened ${run.opened} of ${council.images.length} images` : 'Working'}
          </span>
          <span className="text-muted-foreground">
            {run.state !== 'working'
              ? 'Scores and findings show here.'
              : `${run.opened === undefined ? 'This agent does not report its steps. ' : ''}${run.startedAt ? `Started at ${clock(run.startedAt)}. ` : ''}Scores show when the seat is done.`}
          </span>
        </div>
      ) : null}
      {verdict ? (
        <VerdictText
          verdict={verdict}
          criteria={council.criteria.map((criterion) => criterion.name)}
          {...(old && against ? { old, since: versionName(against.index) } : {})}
          {...(pick ? { pick } : {})}
        />
      ) : null}
    </>
  )
}
