'use client'

/* oxlint-disable next/no-img-element -- the picture comes from irsim, no optimiser */
import { useSyncExternalStore } from 'react'
import { AGENT_NAMES } from '../../lib/agents'
import type { Council } from '../../lib/council/council-types'
import { cn } from '../../ui'
import { AgentLogo } from '../../ui/agent-logo'
import { climbCenter, climbPicture, climbSeat, pickLabel } from './climb-model'
import { angles, centerOf, ringOf, seatText } from './model'
import { localUrl } from '../project'

const WIDE = { w: 820, h: 620, cx: 410, cy: 350, table: 310, reach: 250, top: 250, wide: 1.12, disc: 76, seat: 190, logo: 24, picture: 180, title: 16 }
const NARROW = { w: 366, h: 384, cx: 183, cy: 232, table: 164, reach: 128, top: 160, wide: 0.95, disc: 52, seat: 124, logo: 16, picture: 72, title: 13 }

/** The wide table and the panel beside it need this much room. */
const ROOM = '(min-width: 1200px)'
const isWide = () => window.matchMedia(ROOM).matches
const onWidth = (listener: () => void) => {
  const query = window.matchMedia(ROOM)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

const COLOR = {
  waiting: 'var(--border-strong)',
  stopped: 'var(--border-strong)',
  working: 'var(--play-solid)',
  done: 'var(--success-foreground)',
  limit: 'var(--warning-foreground)',
  failed: 'var(--destructive)',
  skipped: 'var(--border-strong)',
}
const TEXT = { limit: 'text-warning-foreground', failed: 'text-destructive' } as Record<string, string | undefined>
const PICK = { new: 'bg-success text-success-foreground', kept: 'bg-warning text-warning-foreground', same: 'bg-secondary text-foreground' }
const BADGE = { done: 'bg-success text-success-foreground', limit: 'bg-warning text-warning-foreground', failed: 'bg-destructive-tint text-destructive' } as Record<string, string | undefined>

/** The seats around the picture they judge. A ring fills only with what the agent reports. */
export function RoundTable({
  council,
  theme,
  open,
  onOpen,
}: {
  council: Council
  theme: string
  open: number | null
  onOpen: (seat: number | null) => void
}) {
  const wide = useSyncExternalStore(onWidth, isWide, () => true)
  const g = wide ? WIDE : NARROW
  const { climb } = council
  const center = climb ? climbCenter(council, climb) : centerOf(council)
  const { images, version } = climb ? climbPicture(climb) : { images: council.images, version: undefined }
  const picture = images.find((name) => name.startsWith(theme)) ?? images[0]
  const turns = angles(council.seats.length)
  return (
    <div className="relative shrink-0" style={{ width: g.w, height: g.h }}>
      <div
        className="absolute flex flex-col items-center justify-center gap-1.5 rounded-full border border-border-strong bg-card text-center shadow-[0_14px_36px_rgba(20,22,26,0.14)]"
        style={{ left: g.cx - g.table / 2, top: g.cy - g.table / 2, width: g.table, height: g.table }}
      >
        <span
          className="overflow-hidden rounded-lg bg-secondary ring-1 ring-border"
          style={{ width: g.picture, height: Math.round(g.picture * 0.72) }}
        >
          {picture ? (
            <img
              src={localUrl(`/council/${council.id}/image`, { name: picture, version: version === undefined ? undefined : String(version) })}
              alt={`${council.title}, as the seats see it`}
              className="block h-full w-full object-cover object-top"
            />
          ) : null}
        </span>
        <span className="font-semibold" style={{ fontSize: g.title }}>
          {center.title}
        </span>
        <span className="text-xs leading-4 text-muted-foreground" style={{ maxWidth: g.table * (climb && wide ? 0.6 : 0.75) }}>
          {center.text}
        </span>
      </div>
      {council.seats.map(({ agent, run }, seat) => {
        const angle = ((turns[seat] ?? 0) * Math.PI) / 180
        const x = g.cx + Math.cos(angle) * g.reach * g.wide
        const y = g.cy + Math.sin(angle) * (Math.sin(angle) < 0 ? g.top : g.reach)
        const now = climb
          ? climbSeat(council, climb, seat)
          : { ...ringOf(run, council.images.length), text: seatText(run, council.images.length), score: run.state === 'done' ? run.verdict.overall : undefined, pick: undefined, out: run.state === 'skipped' }
        const out = Boolean(now.out)
        const building = Boolean(climb && (climb.step === 'build' || climb.step === 'capture'))
        const held = !out && !building && (run.state === 'limit' || run.state === 'failed')
        const badge = out ? null : held ? '!' : (now.score ?? null)
        const { text, pick } = now
        return [
          <button
            key={seat}
            type="button"
            aria-pressed={open === seat}
            aria-label={`${AGENT_NAMES[agent]}: ${text}${!climb && now.score !== undefined ? `, overall ${now.score}` : ''}${pick ? `, picked ${pickLabel(pick)}` : ''}`}
            onClick={() => onOpen(open === seat ? null : seat)}
            className={cn(
              'absolute flex cursor-pointer flex-col items-center gap-0.5 rounded-[14px] border-0 bg-transparent p-1.5 text-center text-foreground hover:bg-card/60 focus-visible:outline-2 focus-visible:outline-ring',
              wide && 'aria-pressed:bg-card aria-pressed:ring-1 aria-pressed:ring-border-strong',
            )}
            style={{ left: x - g.seat / 2, top: y - g.disc / 2 - 6, width: g.seat }}
          >
            <span
              className={cn(
                'relative mb-1 inline-flex items-center justify-center rounded-full bg-card',
                !wide && open === seat && 'outline-2 outline-offset-[3px] outline-foreground',
              )}
              style={{ width: g.disc, height: g.disc }}
            >
              <svg
                viewBox="0 0 72 72"
                fill="none"
                aria-hidden="true"
                className={cn('absolute inset-0 size-full -rotate-90', now.turns && 'animate-[spin_1.8s_linear_infinite] motion-reduce:animate-none')}
              >
                <circle cx="36" cy="36" r="33.5" stroke="var(--border-strong)" strokeWidth="2" strokeDasharray={out ? '4 5' : undefined} />
                {now.fill > 0 ? (
                  <circle cx="36" cy="36" r="33.5" stroke={COLOR[run.state]} strokeWidth="5" pathLength="100" strokeDasharray={`${now.fill} 100`} />
                ) : null}
              </svg>
              <span className={cn('inline-flex items-center justify-center', out && 'opacity-45')}>
                <AgentLogo agent={agent} size={g.logo} />
              </span>
              {badge === null ? null : (
                <span
                  className={cn(
                    'absolute -end-1 -bottom-1 inline-flex h-[26px] min-w-[26px] items-center justify-center rounded-full border-2 border-shell px-1.5 text-[13px] font-bold',
                    held ? BADGE[run.state] : BADGE.done,
                  )}
                >
                  {badge}
                </span>
              )}
            </span>
            <span className="text-sm font-semibold">{AGENT_NAMES[agent]}</span>
            <span className={cn('text-xs leading-4', out || building ? 'text-muted-foreground' : (TEXT[run.state] ?? 'text-muted-foreground'))}>{text}</span>
          </button>,
          pick ? (
            <span
              key={`${seat}-pick`}
              aria-hidden="true"
              className={cn('pointer-events-none absolute inline-flex h-6 w-15 items-center justify-center rounded-full text-xs font-semibold', PICK[pick.choice])}
              // On a phone the lower seats reach under the table, so their pick sits above the ring and not on the text.
              style={
                wide || Math.sin(angle) < 0
                  ? { left: g.cx + (Math.cos(angle) * g.table) / 2 - 30, top: g.cy + (Math.sin(angle) * g.table) / 2 - 12 }
                  : { left: x - 30, top: y - g.disc / 2 - 28 }
              }
            >
              {pickLabel(pick)}
            </span>
          ) : null,
        ]
      })}
    </div>
  )
}
