'use client'

import { type KeyboardEvent, useId, useState } from 'react'
import type { SessionLimit } from '../../lib/comments-types'
import { Badge } from '../../ui'
import { AgentLogo } from '../../ui/agent-logo'
import { Check, ChevronsUpDown, CircleAlert, GitBranch } from '../../ui/icons'
import { useServerDown } from '../use-server-status'
import { sessionLimitText } from './limit'
import type { Session } from './types'

function Branch({
  branch,
  limit,
  listening = false,
}: {
  branch: string | undefined
  limit: SessionLimit | undefined
  listening?: boolean
}) {
  if (limit) {
    return <span className="truncate text-xs text-warning-foreground">{sessionLimitText(limit)}</span>
  }
  return (
    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      {branch ? (
        <>
          <GitBranch aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate font-mono">{branch}</span>
        </>
      ) : null}
      {listening ? <span className="shrink-0">{branch ? '· listening' : 'listening'}</span> : null}
    </span>
  )
}

const sessionTooltip = (session: Session | undefined): string | undefined => {
  if (!session) return undefined
  if (session.limit) return `${session.title} · ${sessionLimitText(session.limit)}`
  return [session.title, session.branch, 'listening'].filter(Boolean).join(' · ')
}

/**
 * The agent session a send goes to: its logo, title and branch, and a listbox to switch when several
 * listen. `compact` is the top bar row, one line high, whose listbox opens downward unless `opens`
 * overrides it.
 */
export function SessionRow({
  sessions,
  loaded,
  sessionId,
  onPick,
  compact = false,
  pill = false,
  opens,
  hint,
}: {
  sessions: Session[]
  loaded: boolean
  sessionId: string | null
  onPick: (id: string) => void
  compact?: boolean
  /** Compact inline pill for narrow phone headers: 44px tap target around a 28px pill. */
  pill?: boolean
  opens?: 'up' | 'down'
  hint?: boolean
}) {
  const [open, setOpen] = useState(false)
  const serverDown = useServerDown()
  const [active, setActive] = useState(0)
  const listId = useId()
  const several = sessions.length > 1
  const current = sessions.find((session) => session.id === sessionId)
  const openUp = (opens ?? (compact ? 'down' : 'up')) === 'up'
  const showHint = hint ?? !compact

  if (sessions.length === 0) {
    if (!loaded) return null
    if (pill) {
      return (
        <span
          role="status"
          title="Run /irsim in your coding agent"
          className="inline-flex h-7 max-w-36 shrink-0 items-center gap-1.5 rounded-full border border-dashed border-border-strong px-2.5 text-xs font-medium text-muted-foreground"
        >
          <span className="truncate">No session</span>
        </span>
      )
    }
    return (
      <div
        role="status"
        title="Run /irsim in your coding agent"
        className={`flex items-center gap-2.5 rounded-md border border-dashed border-border-strong px-2.5 ${compact ? 'py-[5px]' : 'py-2'}`}
      >
        <span
          aria-hidden="true"
          className="box-border size-4 shrink-0 rounded-full border border-dashed border-border-strong"
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[13px] leading-5 font-medium">No agent session listening</span>
          {showHint ? (
            <span className="text-xs text-muted-foreground">
              Run <code className="font-mono">/irsim</code> in your coding agent
            </span>
          ) : null}
        </span>
      </div>
    )
  }

  const choose = (id: string) => {
    onPick(id)
    setOpen(false)
  }
  const openMenu = () => {
    setActive(Math.max(0, sessions.findIndex((session) => session.id === sessionId)))
    setOpen(true)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        setOpen(false)
      }
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) return openMenu()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((index) => (index + step + sessions.length) % sessions.length)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const target = sessions[active]
      if (open && target) choose(target.id)
      else openMenu()
    }
  }

  return (
    <div
      className={pill ? 'relative flex min-w-0 shrink items-center' : 'relative @container'}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        type="button"
        aria-label="Agent session"
        title={sessionTooltip(current)}
        disabled={serverDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
        className={
          pill
            ? 'group inline-flex min-h-11 max-w-40 min-w-0 shrink cursor-pointer items-center border-0 bg-transparent p-0 text-start text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50'
            : `flex w-full items-center gap-2.5 border-0 bg-control px-2.5 text-start rounded-md ${compact ? 'py-[5px]' : 'py-2'} text-foreground focus-visible:outline-2 focus-visible:outline-ring cursor-pointer disabled:cursor-not-allowed disabled:opacity-50`
        }
      >
        {pill ? (
          <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-control px-2.5 group-hover:bg-accent">
            {current ? <AgentLogo agent={current.agent} /> : null}
            <span className="min-w-0 truncate text-xs font-medium">
              {current ? current.title : 'Pick session'}
            </span>
            <ChevronsUpDown aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
          </span>
        ) : (
          <>
            {current ? <AgentLogo agent={current.agent} /> : null}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-[13px] leading-5 font-medium">
                {current ? current.title : 'Pick a session'}
              </span>
              {current && !compact ? <Branch branch={current.branch} limit={current.limit} listening /> : null}
            </span>
            {compact && current?.limit ? (
              <span title={sessionLimitText(current.limit)} className="flex shrink-0">
                <Badge size="sm" tone="warning" className="@max-[219.99px]:hidden">
                  Usage limit
                </Badge>
                <CircleAlert
                  role="img"
                  aria-label="Usage limit"
                  className="hidden size-4 text-warning-foreground @max-[219.99px]:block"
                />
              </span>
            ) : null}
            {several ? (
              <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">
                {sessions.length}
              </span>
            ) : null}
            <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          </>
        )}
      </button>
      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Agent sessions"
          className={`absolute ${pill ? 'end-0 w-64 max-w-[calc(100vw-24px)]' : 'inset-x-0'} z-menu ${openUp ? 'bottom-[calc(100%+6px)]' : 'top-[calc(100%+6px)]'} m-0 flex list-none flex-col gap-0.5 rounded-xl border border-border bg-card p-1 shadow-[0_14px_36px_rgba(20,22,26,0.14)]`}
        >
          {sessions.map((session, index) => (
            <li
              key={session.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={session.id === sessionId}
              tabIndex={-1}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(session.id)}
              className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 ${index === active || session.id === sessionId ? 'bg-control' : ''}`}
            >
              <AgentLogo agent={session.agent} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[13px] font-medium">{session.title}</span>
                <Branch branch={session.branch} limit={session.limit} listening />
              </span>
              <span aria-hidden="true" className="flex w-3.5 shrink-0 justify-center">
                {session.id === sessionId ? <Check className="size-3.5" /> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
