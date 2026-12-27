'use client'

import { type FocusEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GAP } from '../lib/board-placement.mjs'
import { deviceBodyOf } from '../lib/device-frame'
import type { ApprovalState } from './approvals/use-approvals'
import { BOARD_FRAME, postToFrame } from './board-frame'
import { isTouchDevice } from './touch'
import { storageName } from './board-storage'
import { CLUSTER_NAME_ROOM } from './clusters'
import { applyScreenColor, DeviceBody } from './device-body'
import { FramePlay } from './frame-play'
import { labelMaxInline, type PlacedBoard } from './geometry'
import type { Report } from './mount-policy'
import { frameUrl } from './project'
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
  room,
  shared,
  named,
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
  /** The free height above the frame, in world units. The name is hidden while it does not fit. */
  room: number
  /** That height when the name of a cluster takes the top of it. The name then shows with those of the other rows. */
  shared: number | undefined
  /** Shows a name that does not fit, as a label over the canvas. */
  named: boolean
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
  const bodyRef = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState(false)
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
  useEffect(() => {
    if (!ready || !isTouchDevice(board.device)) return
    postToFrame(frame.current?.contentWindow, {
      type: 'touch',
      on: playing && !commenting,
      drag: playing && !commenting,
    })
  }, [playing, commenting, ready, board.device])
  const body = useMemo(
    () => deviceBodyOf(board.device, board.width, board.height, board.turn),
    [board.device, board.width, board.height, board.turn],
  )
  const sampleEdge: 'top' | 'left' = body?.slim ? 'left' : 'top'
  const onThumbLoaded = useCallback(
    (image: HTMLImageElement) => {
      applyScreenColor(bodyRef.current, board.name, board.hash, sampleEdge, image)
    },
    [board.name, board.hash, sampleEdge],
  )
  useEffect(() => {
    if (body) applyScreenColor(bodyRef.current, board.name, board.hash, sampleEdge)
  }, [body, board.name, board.hash, sampleEdge])
  const screen = (
    <div
      className={`relative size-full overflow-clip ${
        body
          ? ''
          : playing
            ? 'rounded-xl outline outline-2 outline-play-solid'
            : 'rounded-xl outline outline-1 outline-border'
      }`}
    >
      <Thumbnail
        name={board.name}
        hash={board.hash}
        width={board.width}
        height={board.height}
        rev={thumbRev}
        opens={thumbOpens}
        live={mounted && ready && !hidden}
        sample={body !== null}
        onStale={onStale}
        onQueued={onThumbQueued}
        onCopyError={onCopyThumbError}
        onImageLoaded={onThumbLoaded}
      />
      {mounted ? (
        <iframe
          ref={frame}
          key={reload}
          src={frameUrl(board.name, { canvas: '1' })}
          title={board.name}
          name={storageName()}
          {...BOARD_FRAME}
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
  const pressName = (event: { shiftKey: boolean }) =>
    commenting ? onComment(board.name) : onSelect(board.name, event.shiftKey)
  const onNameBlur = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
  }
  const above = body?.titleOffset ?? 0
  const clear = Math.max(0, room - above)
  const nameBox = {
    bottom: body ? `calc(100% + ${above}px)` : '100%',
    blockSize:
      shared === undefined
        ? `calc(var(--k, 1) * ${clear}px)`
        : `min(var(--k, 1) * ${GAP}px, var(--k, 1) * ${Math.max(0, shared - above)}px - ${CLUSTER_NAME_ROOM}px)`,
    inlineSize: 'calc(var(--k, 1) * 100%)',
    transform: 'scale(var(--inv, 1))',
  }
  return (
    <div
      data-board={board.name}
      data-keep={selected || playing || commenting || mounted ? '' : undefined}
      className="absolute [&[data-culled]:not([data-keep])]:[content-visibility:hidden]"
      style={{ left: board.x, top: board.y, width: board.width, height: board.height }}
    >
      {/* The menu of the Play button is a portal, and its focus events reach this element. */}
      <div className="contents peer" onFocus={() => setFocused(true)} onBlur={onNameBlur}>
      <div
        className="frame-name pointer-events-none absolute start-0 flex origin-bottom-left items-end"
        style={nameBox}
      >
        <button
          type="button"
          data-frame-title=""
          onClick={pressName}
          className={`pointer-events-auto flex min-w-0 items-baseline gap-2 overflow-hidden pb-1.5 text-start text-xs whitespace-nowrap text-foreground -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring frame-name-cramped:pointer-events-none frame-name-cramped:opacity-0 ${
            commenting ? 'cursor-crosshair' : 'cursor-pointer'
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
            className="pb-1 frame-name-cramped:invisible"
          />
        ) : null}
        {approval === 'changed' || approval === 'new' ? (
          <span
            role="img"
            aria-label={approval === 'changed' ? 'Changed' : 'New'}
            className={`absolute end-0 bottom-0 hidden size-2.5 translate-x-1/2 translate-y-1/2 rounded-full border border-card frame-name-cramped:block @max-[40px]:hidden! ${
              approval === 'changed' ? 'bg-highlight' : 'bg-info-foreground'
            }`}
          />
        ) : null}
      </div>
      {named || focused ? (
        <div
          className="frame-name pointer-events-none absolute start-0 z-60 flex w-100 origin-bottom-left items-end"
          style={{ ...nameBox, inlineSize: undefined }}
        >
          <div className="pointer-events-auto hidden shrink-0 pb-1.5 frame-name-cramped:block">
            <div className="flex h-8 items-center gap-2 rounded-lg border border-border bg-card px-2.5 text-xs whitespace-nowrap text-foreground shadow-[0_14px_36px_rgba(20,22,26,0.14)]">
              <button
                type="button"
                tabIndex={-1}
                data-frame-title=""
                onClick={pressName}
                className={`flex items-center gap-2 border-0 bg-transparent p-0 ${commenting ? 'cursor-crosshair' : 'cursor-pointer'}`}
              >
                <span dir="auto" className="max-w-60 truncate font-medium">
                  {board.title}
                </span>
                <span className="max-w-40 truncate text-muted-foreground">{board.name}</span>
              </button>
              {board.interactive || playing ? (
                <FramePlay
                  name={board.name}
                  title={board.title}
                  playing={playing}
                  onPlay={onPlay}
                  onStop={onStop}
                  className="-me-1.5"
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      </div>
      <DeviceBody
        bodyRef={bodyRef}
        body={body}
        width={board.width}
        height={board.height}
        playing={playing}
        aura={
          notChanged ? (
            <div
              className="aura"
              style={
                body
                  ? {
                      inset: 'auto',
                      left: body.outer.x - 4,
                      top: body.outer.y - 4,
                      width: body.outer.width + 8,
                      height: body.outer.height + 8,
                      borderRadius: body.outer.radius + 4,
                    }
                  : undefined
              }
              role="status"
              aria-label="The agent is generating this variant"
            />
          ) : null
        }
      >
        {screen}
      </DeviceBody>
      {commenting ? (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute hidden outline-pick peer-has-[[data-frame-title]:hover]:block peer-has-[[data-frame-title]:focus-visible]:block ${
            body ? '' : 'inset-0 rounded-xl'
          }`}
          style={{
            ...(body
              ? {
                  left: body.outer.x,
                  top: body.outer.y,
                  width: body.outer.width,
                  height: body.outer.height,
                  borderRadius: body.outer.radius,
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
