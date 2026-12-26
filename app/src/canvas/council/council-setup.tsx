'use client'

import Link from 'next/link'
import { useState } from 'react'
import { type Council, CRITERIA, type Criterion, MAX_CRITERIA, MAX_ROUNDS, MAX_SEATS, MIN_CRITERIA, type SeatSetup } from '../../lib/council/council-types'
import type { FoundAgent } from '../../lib/council/find-agents'
import { cn } from '../../ui'
import { ChevronDown, Plus, X } from '../../ui/icons'
import { AGENT_NAMES } from '../../lib/agents'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../ui'
import { SessionRow } from '../comments/session-row'
import { useSession } from '../comments/use-session'
import { postCouncil } from './api'
import { mostRuns } from './climb-model'
import { agentNames, firstSeats, plural } from './model'
import { Action, actionClass, AgentDisc, ICON_BUTTON } from './parts'
import { FIELD, MENU_BUTTON, SeatFields } from './seat-fields'
import { localUrl } from '../project'

const TITLE = 'm-0 text-[13px] font-semibold'
const NOTE = 'm-0 text-xs leading-[18px] text-muted-foreground'
const SECTION = 'flex flex-col gap-2'

export type CouncilMode = 'review' | 'climb'
const MODES: { mode: CouncilMode; label: string; text: string }[] = [
  { mode: 'review', label: 'Council review', text: 'Each seat scores the board once. Nothing changes.' },
  { mode: 'climb', label: 'Full climb', text: 'An agent improves a copy of the board in rounds. Only better versions stay.' },
]

/** An id for a row, so removing one keeps the text in the others. */
let rows = 0
const row = <T,>(value: T) => ({ id: (rows += 1), value })

export function CouncilSetup({
  page,
  board,
  title,
  width,
  agents,
  mode: firstMode,
  last,
  backHref,
  onStarted,
}: {
  page: string
  board: string
  title: string
  /** The width of the board, which is the first picture the judges see. */
  width: number
  agents: readonly FoundAgent[]
  mode: CouncilMode
  /** The council before this one, whose setup is offered again. */
  last: Council | null
  backHref: string
  onStarted: () => void
}) {
  const installed = agents.filter((agent) => agent.installed)
  const [seats, setSeats] = useState(() => {
    const again = (last?.seats ?? [])
      .filter(({ agent }) => installed.some(({ id }) => id === agent))
      .map(({ agent, model, effort }): SeatSetup => ({ agent, ...(model ? { model } : {}), ...(effort ? { effort } : {}) }))
    return (again.length > 0 ? again : firstSeats(agents)).map(row)
  })
  const [criteria, setCriteria] = useState(() => (last?.criteria ?? CRITERIA).map(row))
  const [decided, setDecided] = useState(last?.decided.join('\n') ?? '')
  const [mode, setMode] = useState(firstMode)
  const [rounds, setRounds] = useState(last?.climb?.budget ?? MAX_ROUNDS)
  const { sessions, loaded, sessionId, pick } = useSession()
  const session = sessions.find(({ id }) => id === sessionId)
  const climb = mode === 'climb'
  const builder = session?.agent ?? 'claude-code'
  // irsim knows the agent of a session but not its model, so it can only warn.
  const judgesItself = climb && session !== undefined && seats.some(({ value }) => value.agent === builder && !value.model)
  const [state, setState] = useState<'ready' | 'starting'>('ready')
  const [error, setError] = useState<string | null>(null)
  const blocked = installed.length === 0
  const names = criteria.map(({ value }) => value.name.trim())
  const complete = criteria.every(({ value }) => value.name.trim() && value.text.trim()) && new Set(names).size === names.length
  const change = (id: number, next: Partial<Criterion>) =>
    setCriteria((list) => list.map((item) => (item.id === id ? { id, value: { ...item.value, ...next } } : item)))

  const start = async () => {
    setState('starting')
    setError(null)
    try {
      await postCouncil(localUrl('/council'), {
        page,
        board,
        seats: seats.map(({ value }) => value),
        criteria: criteria.map(({ value }) => value),
        decided: decided.split('\n').filter((line) => line.trim()),
        ...(climb ? { climb: { sessionId, rounds } } : {}),
      })
      onStarted()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setState('ready')
    }
  }

  return (
    <main className="flex min-h-dvh items-stretch justify-center bg-shell lg:h-dvh lg:items-center">
      <div className="flex w-full flex-col bg-card text-sm lg:max-h-[calc(100dvh-32px)] lg:w-[760px] lg:rounded-2xl lg:border lg:border-border lg:shadow-[0_14px_36px_rgba(20,22,26,0.14)]">
        <div className="flex shrink-0 items-center gap-3 py-2.5 ps-3 pe-2 lg:ps-6 lg:pe-4 lg:pt-[18px] lg:pb-3.5">
          <h1 dir="auto" className="m-0 min-w-0 flex-1 truncate text-lg leading-[26px] font-semibold">
            Council for {title}
          </h1>
          <Link href={backHref} aria-label="Close" className={ICON_BUTTON}>
            <X aria-hidden="true" className="size-4" />
          </Link>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-3 pt-1 pb-5 lg:px-6">
          {blocked ? (
            <div role="alert" className="rounded-xl bg-warning p-3 text-[13px] leading-5 text-warning-foreground">
              <span className="font-semibold">There is no agent for a seat.</span> Install and sign in to {agentNames(agents.map(({ id }) => id))} on
              this machine, then open this page again.
            </div>
          ) : null}
          <div role="group" aria-label="What the council does" className="flex gap-2.5">
            {MODES.map((item) => (
              <button
                key={item.mode}
                type="button"
                aria-pressed={mode === item.mode}
                onClick={() => setMode(item.mode)}
                className="flex flex-1 cursor-pointer flex-col gap-1 rounded-xl border border-border bg-transparent p-3 text-start text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary aria-pressed:ring-inset"
              >
                <span className="font-semibold">{item.label}</span>
                <span className={NOTE}>{item.text}</span>
              </button>
            ))}
          </div>
          <section className={SECTION}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className={TITLE}>Seats</h2>
              <span className={NOTE}>Best with models from 3 different makers</span>
            </div>
            {seats.map(({ id, value }, index) => (
              <div
                key={id}
                className="grid grid-cols-[40px_minmax(0,1.4fr)_minmax(0,1fr)_44px] items-center gap-2.5 max-lg:border-t max-lg:border-border max-lg:py-2.5 lg:grid-cols-[40px_1.2fr_1.3fr_1fr_34px]"
              >
                <AgentDisc agent={value.agent} size={40} />
                <SeatFields
                  seat={value}
                  name={`seat ${index + 1}`}
                  agents={agents}
                  onChange={(seat) => setSeats((list) => list.map((item) => (item.id === id ? { id, value: seat } : item)))}
                  classes={{ agent: 'max-lg:col-span-2', model: 'max-lg:col-start-2 max-lg:row-start-2', effort: 'max-lg:col-start-3 max-lg:row-start-2' }}
                />
                <button
                  type="button"
                  aria-label={`Remove seat ${index + 1}`}
                  onClick={() => setSeats((list) => list.filter((item) => item.id !== id))}
                  className={cn(ICON_BUTTON, 'max-lg:col-start-4 max-lg:row-start-1')}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>
            ))}
            {blocked ? null : (
              <Action
                className="self-start"
                disabled={seats.length >= MAX_SEATS}
                onClick={() =>
                  setSeats((list) => {
                    const free = installed.find(({ id }) => !list.some(({ value }) => value.agent === id)) ?? installed[0]
                    return free ? [...list, ...firstSeats([free]).map(row)] : list
                  })
                }
              >
                <Plus aria-hidden="true" className="size-4" />
                Add a seat
              </Action>
            )}
          </section>
          <section className={SECTION}>
            <h2 className={TITLE}>Criteria</h2>
            <p className={NOTE}>
              {MIN_CRITERIA} to {MAX_CRITERIA}. They cannot change after the start.
            </p>
            {criteria.map(({ id, value }, index) => (
              <div key={id} className="grid grid-cols-[minmax(0,1fr)_44px] items-center gap-2.5 lg:grid-cols-[120px_minmax(0,1fr)_34px]">
                <input
                  aria-label={`Name of criterion ${index + 1}`}
                  value={value.name}
                  maxLength={40}
                  onChange={({ target }) => change(id, { name: target.value })}
                  className={cn(FIELD, 'font-semibold')}
                />
                <input
                  aria-label={`What criterion ${index + 1} means`}
                  value={value.text}
                  maxLength={300}
                  onChange={({ target }) => change(id, { text: target.value })}
                  className={cn(FIELD, 'max-lg:col-span-2 max-lg:row-start-2')}
                />
                <button
                  type="button"
                  aria-label={`Remove criterion ${index + 1}`}
                  disabled={criteria.length <= MIN_CRITERIA}
                  onClick={() => setCriteria((list) => list.filter((item) => item.id !== id))}
                  className={ICON_BUTTON}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>
            ))}
            <Action
              className="self-start"
              disabled={criteria.length >= MAX_CRITERIA}
              onClick={() => setCriteria((list) => [...list, row({ name: '', text: '' })])}
            >
              <Plus aria-hidden="true" className="size-4" />
              Add a criterion
            </Action>
          </section>
          <section className={SECTION}>
            <h2 className={TITLE}>Already decided</h2>
            <p className={NOTE}>Judges take no points off for these.</p>
            <input
              aria-label="Already decided"
              placeholder="For example: The sidebar stays on the left."
              value={decided}
              maxLength={300}
              onChange={({ target }) => setDecided(target.value)}
              className={FIELD}
            />
          </section>
          <section className={SECTION}>
            <h2 className={TITLE}>What the judges see</h2>
            <p className={NOTE}>
              Up to {width > 390 ? `4 images: ${width} px and 390 px` : `2 images: ${width} px`}, light and dark. The images go to the model provider of
              each seat.
            </p>
          </section>
          {climb ? (
            <>
              <section className={SECTION}>
                <h2 className={TITLE}>Who makes the changes</h2>
                <p className={NOTE}>This agent session changes a copy of the board. Your board stays as it is until you choose a round.</p>
                <SessionRow sessions={sessions} loaded={loaded} sessionId={sessionId} onPick={pick} compact />
                {judgesItself ? (
                  <p role="status" className="m-0 rounded-[10px] bg-warning px-3 py-2.5 text-[13px] leading-5 text-warning-foreground">
                    {AGENT_NAMES[builder]} has a seat and makes the changes too. Give the seat another model, so no model judges its own work.
                  </p>
                ) : null}
              </section>
              <section className={SECTION}>
                <h2 className={TITLE}>Rounds</h2>
                <p className={NOTE}>The most rounds to try. It pauses after 2 rounds in a row that keep nothing.</p>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label={`Rounds: ${rounds}`} className={cn(MENU_BUTTON, 'w-[120px]')}>
                      {rounds}
                      <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent lang="en" align="start">
                    {Array.from({ length: MAX_ROUNDS }, (_, index) => index + 1).map((count) => (
                      <DropdownMenuItem key={count} onSelect={() => setRounds(count)} className={cn('text-[13px]', count === rounds && 'bg-accent')}>
                        {count}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </section>
            </>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="m-0 border-t border-border px-3 py-2.5 text-[13px] text-destructive lg:px-6">
            {error}
          </p>
        ) : null}
        <div className="sticky bottom-0 flex shrink-0 flex-wrap items-center gap-3 border-t border-border bg-card p-3 lg:rounded-b-2xl lg:px-6 lg:py-3.5">
          <span className="flex min-w-[200px] flex-1 flex-col gap-0.5 max-lg:basis-full">
            <span className="text-[13px] font-semibold">{seats.length === 0
                ? 'No judge runs yet'
                : climb
                  ? `At most ${mostRuns(seats.length, rounds)} judge runs and ${plural(rounds, 'build turn')}`
                  : plural(seats.length, 'judge run')}</span>
            <span className={NOTE}>{seats.length === 0
                ? 'Add a seat to start'
                : climb
                  ? `${seats.length * 2} for the baseline, then ${seats.length * 2} each round. Retries are extra`
                  : 'One for each seat, from the plan of its agent'}</span>
          </span>
          <Link href={backHref} className={cn(actionClass(), 'max-lg:flex-1')}>
            Cancel
          </Link>
          <Action main className="max-lg:flex-1" disabled={seats.length === 0 || (climb && !session) || !complete || state === 'starting'} onClick={() => void start()}>
            {state === 'starting' ? 'Starting' : climb ? 'Start climb' : 'Start review'}
          </Action>
        </div>
      </div>
    </main>
  )
}
