'use client'

/* oxlint-disable next/no-img-element -- the pictures come from irsim, no optimiser */
import Link from 'next/link'
import { useSyncExternalStore } from 'react'
import { AGENT_NAMES } from '../../lib/agents'
import type { Climb, Council } from '../../lib/council/council-types'
import { cn, StatusText } from '../../ui'
import { roundHref } from '../changes/pairs'
import { localUrl } from '../project'
import { climbGraph, climbRows, noiseText } from './climb-model'

const QUERY = '(min-width: 1024px)'
const isWide = () => window.matchMedia(QUERY).matches
const onWidth = (listener: () => void) => {
  const query = window.matchMedia(QUERY)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

const CARD = 'absolute flex w-[156px] flex-col gap-1.5 rounded-xl border-2 bg-card p-1.5 text-start text-foreground'
const BORDER = { kept: 'border-success-foreground', reverted: 'border-dashed border-destructive', baseline: 'border-border-strong', open: 'border-border-strong', undecided: 'border-border-strong' }
const LINE = { kept: 'var(--success-foreground)', reverted: 'var(--destructive)', open: 'var(--play)', undecided: 'var(--border-strong)' }
const CELL = 'border-b border-border px-3 py-2.5 align-middle'

/** The versions of a climb: a kept round is one step up, and a reverted one drops below the last kept version. */
export function ClimbHistory({ council, climb, theme }: { council: Council; climb: Climb; theme: string }) {
  const wide = useSyncExternalStore(onWidth, isWide, () => true)
  const { width, height, cards, links } = climbGraph(climb, wide ? 214 : 184)
  return (
    <>
      <div role="group" tabIndex={0} aria-label="Versions of the climb" className="shrink-0 overflow-x-auto p-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring lg:p-6">
        <div className="relative mx-auto" style={{ width, height }}>
          <svg width={width} height={height} fill="none" aria-hidden="true" className="absolute inset-0">
            {links.map(({ path, result }) => (
              <path key={path} d={path} stroke={LINE[result]} strokeWidth="3" strokeDasharray={result === 'kept' ? undefined : '6 5'} />
            ))}
          </svg>
          {cards.map(({ round, name, label, tone, result, images, x, y }) => {
            const picture = images.find((image) => image.startsWith(theme)) ?? images[0]
            const content = (
              <>
                <span className="flex h-[104px] w-full items-center justify-center overflow-hidden rounded-md bg-secondary text-xs text-muted-foreground ring-1 ring-border">
                  {picture ? (
                    <img src={localUrl(`/council/${council.id}/image`, { name: picture, version: String(round) })} alt="" className="block size-full object-cover object-top" />
                  ) : (
                    'No picture yet'
                  )}
                </span>
                <span className="flex items-center justify-between gap-1">
                  <span className="text-[13px] font-semibold whitespace-nowrap">{name}</span>
                  <StatusText tone={tone}>
                    {label}
                  </StatusText>
                </span>
              </>
            )
            return round > 0 && picture ? (
              <Link
                key={round}
                href={roundHref(council.page, council.board, council.id, round)}
                aria-label={`${name}: ${label}. Show the change`}
                className={cn(CARD, BORDER[result], 'no-underline hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring')}
                style={{ left: x, top: y }}
              >
                {content}
              </Link>
            ) : (
              <div key={round} className={cn(CARD, BORDER[result])} style={{ left: x, top: y }}>
                {content}
              </div>
            )
          })}
        </div>
      </div>
      <div role="group" tabIndex={0} aria-label="Scores of each version" className="mx-3 shrink-0 overflow-x-auto rounded-xl border border-border bg-card focus-visible:outline-2 focus-visible:outline-ring lg:mx-6">
        <table className="w-full border-collapse text-[13px] leading-4 max-lg:min-w-[640px]">
          <thead>
            <tr>
              {['Version', ...council.seats.map(({ agent }) => AGENT_NAMES[agent]), 'Blind pick', 'Result'].map((title, index) => (
                <th key={index} scope="col" className="border-b border-border px-3 py-2 text-start text-xs font-medium whitespace-nowrap text-muted-foreground">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {climbRows(council, climb).map(({ name, scores, pick, why }) => (
              <tr key={name}>
                <th scope="row" className={cn(CELL, 'text-start font-semibold whitespace-nowrap')}>
                  {name}
                </th>
                {scores.map(({ now, delta }, seat) => (
                  <td key={seat} className={cn(CELL, 'whitespace-nowrap tabular-nums')}>
                    <span className="font-semibold">{now}</span> <span className="text-xs text-muted-foreground">{delta}</span>
                  </td>
                ))}
                <td className={cn(CELL, 'whitespace-nowrap tabular-nums')}>{pick}</td>
                <td className={cn(CELL, 'min-w-60')}>{why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mx-3 mt-2.5 mb-4 shrink-0 text-xs leading-[18px] text-muted-foreground lg:mx-6 lg:mb-5">
        Numbers are each judge's overall score, 0 to 10, and the change from the last kept version. {noiseText(climb)}
      </p>
    </>
  )
}
