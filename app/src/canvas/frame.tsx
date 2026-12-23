'use client'

import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { BEZEL } from '../lib/device-frame'
import type { ApprovalState } from './approvals/use-approvals'
import { FramePlay } from './frame-play'
import { labelMaxInline, type PlacedBoard } from './geometry'
import type { Report } from './mount-policy'
import { Thumbnail } from './thumb'
import type { PlayMode } from './use-play-links'

function Status({
  label,
  hint,
  text,
  dot,
  dotShown,
}: {
  label: string
  hint?: string
  text: string
  dot: string
  dotShown: boolean
}) {
  return (
    <>
      <span title={hint} className={`shrink-0 font-medium @max-[200px]:hidden ${text}`}>
        {label}
      </span>
      {dotShown ? (
        <span
          role="img"
          aria-label={label}
          title={label}
          className={`hidden size-2 shrink-0 self-center rounded-full @max-[200px]:block ${dot}`}
        />
      ) : null}
    </>
  )
}

export const Frame = memo(function Frame({
  board,
  mounted,
  hidden,
  report,
  interacting,
  commenting,
  selected,
  reload,
  approval,
  thumbRev,
  thumbOpens,
  onThumbQueued,
  onCopyThumbError,
  onSelect,
  onComment,
  onPlay,
  onStop,
}: {
  board: PlacedBoard & { unchanged?: boolean | undefined }
  mounted: boolean
  hidden: boolean
  report: Report | undefined
  interacting: boolean
  commenting: boolean
  selected: boolean
  reload: number
  approval?: ApprovalState | undefined
  thumbRev: number
  thumbOpens: number
  onThumbQueued: (name: string, waiting: boolean) => void
  onCopyThumbError: (name: string, reason: string) => void
  onSelect: (name: string, additive: boolean) => void
  onComment: (name: string) => void
  onPlay: (name: string, mode: PlayMode) => void
  onStop: (name: string) => void
}) {
  const failed = report?.state === 'error'
  const ready = report?.state === 'ready'
  // Interacting is Play on the canvas: the frame is live, outlined in blue, and has a Stop chip.
  const playing = interacting
  const frame = useRef<HTMLIFrameElement>(null)
  const [staleRev, setStaleRev] = useState<number | null>(null)
  const onStale = useCallback(
    (rev: number, stale: boolean) => setStaleRev(stale ? rev : null),
    [],
  )
  const outdated = staleRev !== null && staleRev === thumbRev && !ready
  const notChanged = board.unchanged === true
  const topStatus =
    approval === 'changed'
      ? 'Changed'
      : approval === 'new'
        ? 'New'
        : outdated
          ? 'Outdated'
          : notChanged
            ? 'Not changed yet'
            : approval === 'approved'
              ? 'Approved'
              : null
  // Gives the keyboard to the board once it plays and has loaded, so its inputs and Esc work even
  // when Play reached it through a link and the frame was not mounted yet. The frame is the
  // external system.
  useEffect(() => {
    if (playing && ready) frame.current?.contentWindow?.focus()
  }, [playing, ready])
  const device = board.device === 'phone' || board.device === 'tablet' ? board.device : 'none'
  const bezel = device === 'none' ? null : BEZEL[device]
  const screen = (
    <div
      className={`relative size-full overflow-clip ${
        bezel
          ? ''
          : playing
            ? 'rounded-xl outline outline-2 outline-play-solid'
            : 'rounded-xl outline outline-1 outline-border'
      }`}
      style={bezel ? { borderRadius: bezel.screen } : undefined}
    >
      <Thumbnail
        name={board.name}
        hash={board.hash}
        width={board.width}
        height={board.height}
        rev={thumbRev}
        opens={thumbOpens}
        live={mounted && ready && !hidden}
        onStale={onStale}
        onQueued={onThumbQueued}
        onCopyError={onCopyThumbError}
      />
      {mounted ? (
        <iframe
          ref={frame}
          key={reload}
          src={`/b/${encodeURIComponent(board.name)}?canvas=1`}
          title={board.name}
          sandbox="allow-scripts allow-same-origin"
          className={`absolute inset-0 block size-full border-0 bg-white transition-opacity duration-120 ease-out ${
            interacting || commenting
              ? 'pointer-events-auto in-data-blocked:pointer-events-none in-data-hand:pointer-events-none'
              : 'pointer-events-none'
          }`}
          style={{
            opacity: ready ? 1 : 0,
            visibility: hidden || failed ? 'hidden' : 'visible',
            contentVisibility: hidden ? 'hidden' : 'visible',
          }}
        />
      ) : null}
      {report?.state === 'error' ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 bg-destructive p-6 text-xl text-destructive-foreground">
          {report.message}
        </div>
      ) : null}
    </div>
  )
  return (
    <div
      data-board={board.name}
      data-keep={selected || playing || commenting || mounted ? '' : undefined}
      className="absolute [&[data-culled]:not([data-keep])]:[content-visibility:hidden]"
      style={{ left: board.x, top: board.y, width: board.width, height: board.height }}
    >
      <div
        className="peer pointer-events-none absolute start-0 flex origin-bottom-left items-end @container"
        style={{
          bottom: bezel ? `calc(100% + ${bezel.top + 1}px)` : '100%',
          inlineSize: 'calc(var(--k, 1) * 100%)',
          transform: 'scale(var(--inv, 1))',
        }}
      >
        <button
          type="button"
          data-frame-title=""
          onClick={(event) =>
            commenting ? onComment(board.name) : onSelect(board.name, event.shiftKey)
          }
          className={`pointer-events-auto flex min-w-0 items-baseline gap-2 overflow-hidden pb-1.5 text-start text-xs whitespace-nowrap text-foreground -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring ${
            commenting
              ? 'cursor-crosshair in-data-labels-off:invisible'
              : 'cursor-pointer in-data-labels-off:invisible'
          } ${board.interactive && !playing ? '@max-[200px]:max-w-[calc(100%-32px)]! @max-[119.99px]:max-w-full!' : ''}`}
          style={{ maxInlineSize: labelMaxInline(board.width) }}
        >
          {board.interactive ? (
            <span
              role="img"
              aria-label="Prototype"
              className={`size-2 shrink-0 self-center rounded-full bg-play-solid ${topStatus ? '@max-[200px]:hidden' : ''}`}
            />
          ) : null}
          {/* Before the title, so a narrow board truncates the title and keeps the approval state. */}
          {outdated ? (
            <Status
              label="Outdated"
              text="text-warning-foreground"
              dot="bg-warning-foreground"
              dotShown={topStatus === 'Outdated'}
            />
          ) : null}
          {notChanged ? (
            <Status
              label="Not changed yet"
              text="text-muted-foreground"
              dot="bg-muted-foreground"
              dotShown={topStatus === 'Not changed yet'}
            />
          ) : null}
          {approval === 'approved' ? (
            <Status
              label="Approved"
              text="text-success-foreground"
              dot="bg-success-foreground"
              dotShown={topStatus === 'Approved'}
            />
          ) : approval === 'changed' ? (
            <Status
              label="Changed"
              hint="Changed since approval"
              text="text-warning-foreground"
              dot="bg-warning-foreground"
              dotShown={topStatus === 'Changed'}
            />
          ) : approval === 'new' ? (
            <Status
              label="New"
              text="text-info-foreground"
              dot="bg-info-foreground"
              dotShown={topStatus === 'New'}
            />
          ) : null}
          <span dir="auto" className="truncate font-medium">
            {board.title}
          </span>
          <span className="min-w-0 shrink-[10000] truncate text-muted-foreground">
            {board.name}
          </span>
        </button>
        {board.interactive || playing ? (
          <FramePlay
            name={board.name}
            title={board.title}
            playing={playing}
            onPlay={onPlay}
            onStop={onStop}
          />
        ) : null}
      </div>
      {bezel ? (
        <div
          className={`absolute box-content border border-device-edge bg-device ${
            playing ? 'outline-2 outline-play-solid outline-solid' : ''
          }`}
          style={{
            left: -(bezel.side + 1),
            top: -(bezel.top + 1),
            width: board.width,
            height: board.height,
            padding: `${bezel.top}px ${bezel.side}px ${bezel.bottom}px ${bezel.side}px`,
            borderRadius: bezel.outer,
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 start-0 @container"
            style={{ width: `calc(var(--k, 1) * ${board.width}px)` }}
          >
            <div
              className="relative h-full @max-[200px]:hidden"
              style={{ width: board.width + bezel.side * 2 }}
            >
              {device === 'phone' ? (
                <>
                  <div className="absolute top-[10px] left-1/2 h-2 w-[72px] -translate-x-1/2 rounded-[4px] bg-border-strong" />
                  <div className="absolute bottom-2 left-1/2 h-1 w-[120px] -translate-x-1/2 rounded-[2px] bg-border-strong" />
                </>
              ) : board.width <= board.height ? (
                <div className="absolute top-1.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-border-strong" />
              ) : (
                <div className="absolute top-1/2 left-1.5 size-1.5 -translate-y-1/2 rounded-full bg-border-strong" />
              )}
            </div>
          </div>
          {screen}
          {notChanged ? (
            <div
              className="aura"
              style={{ borderRadius: bezel.outer + 4 }}
              role="status"
              aria-label="The agent is generating this variant"
            />
          ) : null}
        </div>
      ) : (
        <>
          {screen}
          {notChanged ? (
            <div className="aura" role="status" aria-label="The agent is generating this variant" />
          ) : null}
        </>
      )}
      {commenting ? (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute hidden outline-pick peer-has-[[data-frame-title]:hover]:block peer-has-[[data-frame-title]:focus-visible]:block ${
            bezel ? '' : 'inset-0 rounded-xl'
          }`}
          style={{
            ...(bezel
              ? {
                  left: -(bezel.side + 1),
                  top: -(bezel.top + 1),
                  width: board.width + (bezel.side + 1) * 2,
                  height: board.height + bezel.top + bezel.bottom + 2,
                  borderRadius: bezel.outer,
                }
              : {}),
            outlineWidth: 'calc(2px * var(--inv, 1))',
            outlineOffset: 'calc(-2px * var(--inv, 1))',
            outlineStyle: 'solid',
          }}
        />
      ) : null}
    </div>
  )
})
