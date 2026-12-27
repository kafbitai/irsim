'use client'

import { type CSSProperties, memo, useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/ui/tooltip'
import { BOTH_NAMES_ROOM, type NamedCluster } from './clusters'

const LEAST_WIDTH = 180
const MIN_CHARS = 6
const MIN_NAME_WIDTH = 56
const minWidthFor = (name: string) =>
  Math.round((MIN_NAME_WIDTH * Math.min(MIN_CHARS, Math.max(1, [...name].length))) / MIN_CHARS)

function ClusterName({
  cluster: { name, boards, bounds, body, room, reach },
  pressed,
  onSelect,
}: {
  cluster: NamedCluster
  pressed: boolean
  onSelect: (names: string[], additive: boolean) => void
}) {
  const text = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const isCut = () => (text.current ? text.current.scrollWidth > text.current.clientWidth : false)
  const beside = Number.isFinite(reach) ? `min(${LEAST_WIDTH}px, var(--k, 1) * ${reach}px - 10px)` : `${LEAST_WIDTH}px`
  const space = Math.max(bounds.width, reach)
  const minWidth = minWidthFor(name)
  return (
    <div
      className="cluster-name pointer-events-none absolute z-40 origin-bottom-left"
      style={{
        left: bounds.x,
        bottom: -bounds.y,
        inlineSize: `calc(var(--k, 1) * ${BOTH_NAMES_ROOM}px)`,
        blockSize: `calc(var(--k, 1) * ${room}px)`,
        transform: 'scale(var(--inv, 1))',
      }}
    >
      <div
        className="cluster-name-fit pointer-events-none absolute inset-y-0 start-0"
        style={{
          inlineSize: Number.isFinite(space)
            ? `calc(var(--k, 1) * ${space}px + ${MIN_NAME_WIDTH - minWidth}px)`
            : `${MIN_NAME_WIDTH}px`,
        }}
      >
        <Tooltip open={open} onOpenChange={(next) => setOpen(next && isCut())}>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-cluster-name={name}
              aria-label={`Select the ${boards.length} ${boards.length === 1 ? 'board' : 'boards'} of ${name}`}
              aria-pressed={pressed}
              onClick={(event) => onSelect(boards, event.shiftKey)}
              className={`pointer-events-auto absolute -start-1 flex h-[18px] cursor-pointer items-center gap-1.5 rounded-sm px-1 text-xs leading-[18px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring cluster-name-narrow:invisible cluster-name-narrow:pointer-events-none pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-top-2.5 pointer-coarse:after:-bottom-1 pointer-coarse:after:content-[''] ${
                pressed
                  ? 'bottom-[10px] bg-primary text-primary-foreground'
                  : 'bottom-[3px] text-foreground cluster-name-crowded:bg-surface'
              } cluster-name-raised:bottom-(--raised)`}
              style={
                {
                  maxInlineSize: `max(var(--k, 1) * ${bounds.width}px + 8px, ${beside})`,
                  '--raised': `calc(var(--k, 1) * ${body}px + 26px)`,
                } as CSSProperties
              }
            >
              <span ref={text} dir="auto" className="min-w-0 truncate font-semibold">
                {name}
              </span>
              <span
                className={`min-w-0 shrink-[10000] truncate ${pressed ? '' : 'text-muted-foreground in-data-zoomed-out:hidden'}`}
              >
                {boards.length} {boards.length === 1 ? 'board' : 'boards'}
              </span>
            </button>
          </TooltipTrigger>
          <TooltipContent align="start" dir="ltr" className="max-w-80">
            <span dir="auto">{name}</span>
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}

/**
 * The name of each cluster above its boards, at one size on the screen at any zoom. A click selects the boards, and
 * Shift adds them. The names of the boards show below it when both fit.
 */
export const ClusterNames = memo(function ClusterNames({
  clusters,
  selected,
  onSelect,
}: {
  clusters: NamedCluster[]
  selected: string[]
  onSelect: (names: string[], additive: boolean) => void
}) {
  const chosen = new Set(selected)
  return clusters.map((cluster) => (
    <ClusterName
      key={cluster.key}
      cluster={cluster}
      pressed={cluster.boards.length === chosen.size && cluster.boards.every((name) => chosen.has(name))}
      onSelect={onSelect}
    />
  ))
})
