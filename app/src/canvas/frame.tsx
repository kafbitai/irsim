'use client'

import { type FocusEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GAP } from '../lib/board-placement.mjs'
import { deviceBodyOf } from '../lib/device-frame'
import { AgentDots } from '../ui/agent-dots'
import { AgentLogo } from '../ui/agent-logo'
import type { BoardAgentState } from './agent-state'
import type { ApprovalState } from './approvals/use-approvals'
import { BOARD_FRAME, postToFrame } from './board-frame'
import { isTouchDevice } from './touch'
import { storageName } from './board-storage'
import { CLUSTER_NAME_ROOM } from './clusters'
import { applyScreenColor, DeviceBody } from './device-body'
import {
  type DeviceScrollState,
  deviceThumbStyle,
  fullPageStep,
  furtherDownCount,
  getDeviceScroll,
  hasDeviceScroll,
  MAX_FULL_SCREENS,
  subscribeDeviceLength,
  subscribeDeviceScroll,
  thumbMetrics,
} from './device-scroll'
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
  fullPage = false,
  onFullPage,
  commentPinYs = [],
  onJumpComment,
  reload,
  approval,
  agentState = null,
  changesHref,
  onSeeChanges,
  onRetryLimit,
  offline = false,
  linkRole = 'no',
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
  fullPage?: boolean
  onFullPage?: (name: string, open: boolean) => void
  commentPinYs?: readonly number[]
  onJumpComment?: (name: string, targetY: number) => void
  reload: number
  approval?: ApprovalState | undefined
  agentState?: BoardAgentState | null
  changesHref?: string | undefined
  onSeeChanges?: ((name: string) => void) | undefined
  onRetryLimit?: ((sessionId: string) => void) | undefined
  offline?: boolean
  linkRole?: 'no' | 'yes' | 'other'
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
  const railRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)
  const footLabelRef = useRef<HTMLSpanElement>(null)
  const downBtnRef = useRef<HTMLButtonElement>(null)
  const downTextRef = useRef<HTMLSpanElement>(null)
  const dragScroll = useRef<{ pointerId: number; startY: number; startTop: number; span: number; track: number } | null>(null)
  const [focused, setFocused] = useState(false)
  const [staleRev, setStaleRev] = useState<number | null>(null)
  const [, bumpLength] = useState(0)
  const [fullHeight, setFullHeight] = useState(board.height)
  const [fullCapped, setFullCapped] = useState(false)
  const fullStepRef = useRef(0)
  const fullRawTotalRef = useRef(1)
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
  const hasDevice = body !== null
  // The pins on a board follow its scroll, with a device or without. A reload gives a new `report`.
  useEffect(() => {
    if (!ready) return
    postToFrame(frame.current?.contentWindow, { type: 'device-scroll', on: true })
  }, [ready, report])
  // Apply saved default scroll position on load (or reset), never when full page is open.
  const appliedScrollRef = useRef<string>('')
  useEffect(() => {
    if (!ready || fullPage) return
    const targetScroll = board.scroll && board.scroll > 0 ? board.scroll : 0
    const prev = appliedScrollRef.current
    if (targetScroll === 0 && (prev === '' || prev === `${reload}\x000`)) return
    const key = `${reload}\x00${targetScroll}`
    if (prev === key) return
    appliedScrollRef.current = key
    postToFrame(frame.current?.contentWindow, {
      type: 'scroll-set',
      top: targetScroll,
      instant: true,
    })
  }, [ready, reload, board.scroll, fullPage])
  // Re-render this Frame only when length crosses known/unknown, long/short, or total screen count.
  useEffect(() => {
    if (!hasDevice) return
    return subscribeDeviceLength(board.name, () => bumpLength((n) => n + 1))
  }, [hasDevice, board.name])
  // Bounded full-page expansion so 100vh boards cannot grow forever.
  useEffect(() => {
    if (!fullPage) {
      setFullHeight(board.height)
      setFullCapped(false)
      fullStepRef.current = 0
      return
    }
    fullStepRef.current = 0
    setFullHeight(board.height)
    setFullCapped(false)
    if (!ready) return
    postToFrame(frame.current?.contentWindow, { type: 'scroll-set', top: 0, instant: true })
    const timer = window.requestAnimationFrame(() => {
      postToFrame(frame.current?.contentWindow, { type: 'measure-scroll', step: 0 })
    })
    return () => window.cancelAnimationFrame(timer)
  }, [fullPage, ready, board.height])
  useEffect(() => {
    if (!fullPage || !ready) return
    const onMeasured = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const data = event.data as {
        type?: string
        details?: { length?: number; screen?: number; step?: number }
      } | null
      if (data?.type !== 'scroll-measured' || !data.details) return
      const measured = Number(data.details.length) || board.height
      const step = typeof data.details.step === 'number' ? data.details.step : fullStepRef.current
      fullRawTotalRef.current = Math.max(1, Math.ceil(measured / Math.max(1, board.height)))
      setFullHeight((current) => {
        const next = fullPageStep(current, measured, board.height, step)
        setFullCapped(next.capped)
        if (!next.done) {
          fullStepRef.current = step + 1
          window.requestAnimationFrame(() => {
            postToFrame(frame.current?.contentWindow, {
              type: 'measure-scroll',
              step: step + 1,
            })
          })
        }
        return next.height
      })
    }
    window.addEventListener('message', onMeasured)
    return () => window.removeEventListener('message', onMeasured)
  }, [fullPage, ready, board.height])
  const scrollState = hasDevice ? getDeviceScroll(board.name, board.hash) : undefined
  const isLong = hasDevice && hasDeviceScroll(scrollState)
  const applyScrollRefs = useCallback(
    (state: DeviceScrollState) => {
      const rail = railRef.current
      const thumb = thumbRef.current
      const metrics = thumbMetrics(state.top, state.length, state.screen, board.height)
      if (rail) rail.setAttribute('aria-valuenow', String(metrics.percent))
      if (thumb) {
        const style = deviceThumbStyle(state.top, state.length, state.screen)
        thumb.style.top = style.top
        thumb.style.height = style.height
      }
      if (footLabelRef.current) {
        if (commenting) footLabelRef.current.textContent = ''
        else if (selected || state.top > 0) footLabelRef.current.textContent = metrics.activeLabel
        else footLabelRef.current.textContent = metrics.restLabel
      }
      if (downBtnRef.current && downTextRef.current) {
        const count = commenting ? furtherDownCount(commentPinYs, state.top, state.screen) : 0
        downBtnRef.current.style.display = count > 0 ? 'inline-flex' : 'none'
        downTextRef.current.textContent =
          count === 1 ? '1 comment further down' : `${count} comments further down`
      }
    },
    [board.height, commenting, selected, commentPinYs],
  )
  useEffect(() => {
    if (!hasDevice) return
    if (scrollState) applyScrollRefs(scrollState)
    return subscribeDeviceScroll(board.name, applyScrollRefs)
  }, [hasDevice, board.name, scrollState, applyScrollRefs])
  const scrollFrameTo = useCallback((top: number) => {
    postToFrame(frame.current?.contentWindow, { type: 'scroll-set', top, instant: true })
  }, [])
  const onRailKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const current = getDeviceScroll(board.name, board.hash)
      if (!current) return
      const max = Math.max(0, current.length - current.screen)
      let next: number | null = null
      if (event.key === 'ArrowDown') next = Math.min(max, current.top + 80)
      else if (event.key === 'ArrowUp') next = Math.max(0, current.top - 80)
      else if (event.key === 'PageDown') next = Math.min(max, current.top + Math.round(current.screen * 0.9))
      else if (event.key === 'PageUp') next = Math.max(0, current.top - Math.round(current.screen * 0.9))
      else if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = max
      if (next === null) return
      event.preventDefault()
      event.stopPropagation()
      scrollFrameTo(next)
    },
    [board.name, board.hash, scrollFrameTo],
  )
  const onRailPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      const current = getDeviceScroll(board.name, board.hash)
      const rail = railRef.current
      if (!current || !rail) return
      event.preventDefault()
      event.stopPropagation()
      const rect = rail.getBoundingClientRect()
      const track = Math.max(1, rect.height)
      const span = Math.max(0, current.length - current.screen)
      if (event.target === thumbRef.current) {
        const thumbHeight = thumbRef.current.getBoundingClientRect().height
        dragScroll.current = {
          pointerId: event.pointerId,
          startY: event.clientY,
          startTop: current.top,
          span,
          track: Math.max(1, rect.height - thumbHeight),
        }
        rail.setPointerCapture(event.pointerId)
      } else {
        const ratio = Math.min(1, Math.max(0, (event.clientY - rect.top) / track))
        scrollFrameTo(ratio * span)
      }
    },
    [board.name, board.hash, scrollFrameTo],
  )
  const onRailPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragScroll.current
      if (!drag || drag.pointerId !== event.pointerId) return
      event.preventDefault()
      event.stopPropagation()
      const dy = event.clientY - drag.startY
      const next = Math.max(0, Math.min(drag.span, drag.startTop + (dy / drag.track) * drag.span))
      scrollFrameTo(next)
    },
    [scrollFrameTo],
  )
  const onRailPointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragScroll.current?.pointerId === event.pointerId) {
      dragScroll.current = null
      if (railRef.current?.hasPointerCapture(event.pointerId)) {
        railRef.current.releasePointerCapture(event.pointerId)
      }
    }
  }, [])
  const onJumpFurtherDown = useCallback(() => {
    const current = getDeviceScroll(board.name, board.hash)
    if (!current) return
    const next = [...commentPinYs]
      .filter((y) => y >= current.top + current.screen - 2)
      .sort((a, b) => a - b)[0]
    if (next === undefined) return
    if (onJumpComment) onJumpComment(board.name, next)
    else scrollFrameTo(Math.max(0, next - Math.round(current.screen * 0.25)))
  }, [board.name, board.hash, commentPinYs, onJumpComment, scrollFrameTo])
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
          className={`absolute inset-x-0 top-0 block w-full border-0 bg-white transition-opacity duration-120 ease-out ${
            interacting || commenting
              ? 'pointer-events-auto in-data-blocked:pointer-events-none in-data-hand:pointer-events-none'
              : 'pointer-events-none'
          }`}
          style={{
            height: fullPage ? fullHeight : '100%',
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
  const isEditing = agentState?.kind === 'editing'
  const isStopped = agentState?.kind === 'stopped'
  const isUpdated = agentState?.kind === 'updated'
  const isOfflineUpdated = agentState?.kind === 'offline'
  const isQueued = agentState?.kind === 'queued'
  const isSent = agentState?.kind === 'sent'
  const workingAgents = isEditing
    ? agentState.agents
    : (isSent || isQueued) && agentState.active
      ? [agentState.agent]
      : []
  const isWorking = workingAgents.length > 0
  const agentRingStyle = (() => {
    if (!agentState) return null
    const inset = selected && isEditing ? -4 : -2
    const border = isEditing
      ? '1.5px solid var(--agent)'
      : isStopped
        ? '1.5px solid var(--highlight)'
        : isUpdated
          ? '1px solid color-mix(in srgb, var(--agent) 65%, transparent)'
          : isQueued
            ? '1px dashed var(--muted-foreground)'
            : null
    if (!border) return null
    return { inset, border }
  })()
  const agentNoteColor = isEditing || (isSent && agentState.active)
    ? 'text-agent'
    : isStopped
      ? 'text-warning-foreground'
      : 'text-muted-foreground'
  const pressName = (event: { shiftKey: boolean }) => {
    if (isUpdated && !commenting) onSeeChanges?.(board.name)
    if (commenting) onComment(board.name)
    else onSelect(board.name, event.shiftKey)
  }
  const onNameBlur = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
  }
  const above = fullPage ? 0 : (body?.titleOffset ?? 0)
  const clear = Math.max(0, room - above)
  const nameBox = {
    bottom: body && !fullPage ? `calc(100% + ${above}px)` : '100%',
    blockSize:
      shared === undefined
        ? `calc(var(--k, 1) * ${clear}px)`
        : `min(var(--k, 1) * ${GAP}px, var(--k, 1) * ${Math.max(0, shared - above)}px - ${CLUSTER_NAME_ROOM}px)`,
    inlineSize: 'calc(var(--k, 1) * 100%)',
    transform: 'scale(var(--inv, 1))',
  }
  const fullScreens = fullPage ? Math.max(1, Math.ceil(fullHeight / Math.max(1, board.height))) : 0
  const railLeft = body ? body.outer.x + body.outer.width + (selected ? 12 : 8) : board.width + 8
  const footTop = body ? body.outer.y + body.outer.height + 10 : board.height + 10
  const initMetrics = scrollState
    ? thumbMetrics(scrollState.top, scrollState.length, scrollState.screen, board.height)
    : null
  const initThumbStyle = scrollState
    ? deviceThumbStyle(scrollState.top, scrollState.length, scrollState.screen)
    : null
  const barStyle = {
    left: 5,
    width: selected ? 6 : 4,
    borderRadius: selected
      ? '3px / calc(3px * var(--inv, 1))'
      : '2px / calc(2px * var(--inv, 1))',
  }
  const initDown =
    scrollState && commenting
      ? furtherDownCount(commentPinYs, scrollState.top, scrollState.screen)
      : 0
  return (
    <div
      data-board={board.name}
      data-keep={selected || playing || commenting || mounted || fullPage ? '' : undefined}
      data-full-page={fullPage ? '1' : undefined}
      className={`absolute [&[data-culled]:not([data-keep])]:[content-visibility:hidden] ${
        fullPage ? 'z-50' : ''
      }`}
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
          className={`pointer-events-auto flex min-w-0 items-center gap-2 overflow-hidden pb-1.5 text-start text-xs whitespace-nowrap text-foreground -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring frame-name-cramped:pointer-events-none frame-name-cramped:opacity-0 ${
            commenting ? 'cursor-crosshair' : 'cursor-pointer'
          } ${board.interactive && !playing ? '@max-[200px]:max-w-[calc(100%-32px)]! @max-[119.99px]:max-w-full!' : ''}`}
          style={{ maxInlineSize: labelMaxInline(board.width) }}
        >
          {isWorking ? (
            <span className={`flex shrink-0 items-center gap-1.5 ${agentNoteColor}`} title={agentState?.label} aria-hidden="true">
              <span className="flex items-center">
                {workingAgents.map((agent, idx) => (
                  <span
                    key={agent}
                    className={`inline-flex size-[22px] items-center justify-center rounded-full bg-panel ${
                      idx > 0 ? '-ms-[7px] ring-[1.5px] ring-canvas' : workingAgents.length > 1 ? 'ring-[1.5px] ring-canvas' : ''
                    }`}
                  >
                    <AgentLogo agent={agent} size={14} />
                  </span>
                ))}
              </span>
              <span className="@max-[200px]:hidden">
                <AgentDots seed={board.name} />
              </span>
            </span>
          ) : null}
          {board.interactive && !isWorking ? (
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
          {linkRole === 'other' && body ? (
            <span className="shrink-0 font-medium">{body.spec.label}</span>
          ) : null}
          <span
            dir="auto"
            className={`truncate ${linkRole === 'other' ? 'text-muted-foreground' : 'font-medium'}`}
          >
            {board.title}
          </span>
          {agentState ? (
            <span
              title={agentState.label}
              data-agent-state={agentState.kind}
              className={`flex min-w-0 items-center gap-1 overflow-hidden text-xs whitespace-nowrap tabular-nums ${agentNoteColor} @max-[200px]:hidden`}
            >
              <span role="status" className={isWorking ? 'sr-only' : 'min-w-0 truncate'}>
                {agentState.label}
              </span>
              {isEditing && agentState.extraCount > 0 ? (
                <span aria-hidden="true" className="shrink-0">
                  +{agentState.extraCount}
                </span>
              ) : null}
              {isEditing ? <span className="shrink-0">{agentState.elapsed}</span> : null}
            </span>
          ) : linkRole === 'yes' && body ? (
            <span className="shrink-0 text-muted-foreground">{body.spec.label}</span>
          ) : (
            <span className="min-w-0 shrink-[10000] truncate text-muted-foreground">
              {board.name}
            </span>
          )}
        </button>
        {isUpdated && changesHref ? (
          <a
            href={changesHref}
            onClick={(event) => {
              event.stopPropagation()
              onSeeChanges?.(board.name)
            }}
            onPointerDown={(event) => event.stopPropagation()}
            className="pointer-events-auto ms-auto mb-1 inline-flex h-6 shrink-0 items-center rounded-md border border-border-strong bg-panel px-2 text-xs font-medium whitespace-nowrap text-foreground no-underline hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring frame-name-cramped:invisible"
          >
            See changes
          </a>
        ) : isOfflineUpdated ? (
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="pointer-events-auto ms-auto mb-1 inline-flex h-6 shrink-0 cursor-not-allowed items-center rounded-md border border-border bg-control px-2 text-xs font-medium whitespace-nowrap text-muted-foreground opacity-50 frame-name-cramped:invisible"
          >
            See changes
          </button>
        ) : isStopped ? (
          <button
            type="button"
            disabled={offline}
            aria-disabled={offline || undefined}
            onClick={(event) => {
              event.stopPropagation()
              if (!offline) onRetryLimit?.(agentState.sessionId)
            }}
            onPointerDown={(event) => event.stopPropagation()}
            className={`pointer-events-auto ms-auto mb-1 inline-flex h-6 shrink-0 items-center rounded-md border px-2 text-xs font-medium whitespace-nowrap frame-name-cramped:invisible ${
              offline
                ? 'cursor-not-allowed border-border bg-control text-muted-foreground opacity-50'
                : 'cursor-pointer border-border-strong bg-panel text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring'
            }`}
          >
            Try again
          </button>
        ) : board.interactive || playing ? (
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
        body={fullPage ? null : body}
        width={board.width}
        height={fullPage ? fullHeight : board.height}
        playing={playing}
        aura={
          isEditing ? (
            <>
              <div
                aria-hidden="true"
                className="agent-glow"
                style={
                  body && !fullPage
                    ? {
                        inset: 'auto',
                        left: body.outer.x,
                        top: body.outer.y,
                        width: body.outer.width,
                        height: body.outer.height,
                        borderRadius: body.outer.radius,
                      }
                    : undefined
                }
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute rounded-[14px]"
                style={{
                  inset: selected ? -4 : -2,
                  border: '1.5px solid var(--agent)',
                }}
              />
              <span
                role="img"
                aria-label={`${agentState.label} ${agentState.elapsed}`}
                className="device-outline pointer-events-none absolute -top-[7px] -right-[7px] size-2.5 rounded-full border-2 border-canvas bg-agent"
              />
            </>
          ) : agentRingStyle ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute rounded-[14px]"
              style={{
                inset: agentRingStyle.inset,
                border: agentRingStyle.border,
              }}
            />
          ) : notChanged ? (
            <div
              className="aura"
              style={
                body && !fullPage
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
        <div
          className={fullPage ? 'relative z-50 rounded-xl bg-card outline-2 outline-ring shadow-[0_24px_60px_rgba(20,22,26,0.28)]' : 'contents'}
          style={fullPage ? { width: board.width, height: fullHeight } : undefined}
        >
          {screen}
          {fullPage ? (
            <>
              {Array.from({ length: Math.max(0, fullScreens - 1) }, (_, idx) => (
                <div
                  key={idx}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 z-[6] border-t border-dashed border-muted-foreground"
                  style={{ top: (idx + 1) * board.height }}
                />
              ))}
              {Array.from({ length: fullScreens }, (_, idx) => (
                <span
                  key={idx}
                  className="pointer-events-none absolute z-[6] origin-top-left whitespace-nowrap text-xs text-muted-foreground tabular-nums"
                  style={{
                    left: board.width + 14,
                    top: idx * board.height + 6,
                    transform: 'scale(var(--inv, 1))',
                  }}
                >
                  Screen {idx + 1}
                </span>
              ))}
              <div
                data-full-page-bar=""
                className="pointer-events-auto absolute end-0 bottom-full z-[6] mb-2 flex origin-bottom-right items-center gap-2 whitespace-nowrap"
                style={{ transform: 'scale(var(--inv, 1))' }}
              >
                {fullCapped ? (
                  <span className="rounded-md border border-border bg-card px-2 py-1 text-xs text-muted-foreground tabular-nums">
                    Showing first {MAX_FULL_SCREENS} of {fullRawTotalRef.current} screens
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => onFullPage?.(board.name, false)}
                  className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-card px-2.5 text-xs font-medium text-foreground shadow-sm hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 18h2" />
                  </svg>
                  Back to device
                </button>
              </div>
            </>
          ) : null}
        </div>
      </DeviceBody>
      {hasDevice && isLong && initMetrics && initThumbStyle && !fullPage ? (
        <>
          <div
            ref={railRef}
            role="scrollbar"
            aria-label="Scroll the board"
            aria-orientation="vertical"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={initMetrics.percent}
            tabIndex={0}
            data-device-rail=""
            onKeyDown={onRailKeyDown}
            onPointerDown={onRailPointerDown}
            onPointerMove={onRailPointerMove}
            onPointerUp={onRailPointerUp}
            onPointerCancel={onRailPointerUp}
            className="device-full group pointer-events-auto absolute top-0 z-[6] w-4 origin-top-left cursor-pointer focus-visible:outline-none"
            style={{
              left: railLeft,
              height: '100%',
              transform: 'scaleX(var(--inv, 1))',
            }}
          >
            <div className="absolute inset-y-0 bg-border-strong" style={barStyle} />
            <div
              ref={thumbRef}
              className={`absolute ${selected ? 'bg-ring' : 'bg-muted-foreground'}`}
              style={{
                ...barStyle,
                top: initThumbStyle.top,
                height: initThumbStyle.height,
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 hidden border-solid border-ring group-focus-visible:block"
              style={{
                borderLeftWidth: 2,
                borderRightWidth: 2,
                borderTopWidth: 'calc(2px * var(--inv, 1))',
                borderBottomWidth: 'calc(2px * var(--inv, 1))',
              }}
            />
          </div>
          <div
            data-device-foot=""
            className="device-full pointer-events-none absolute left-1/2 z-[6] flex min-h-7 origin-top items-center gap-2.5 whitespace-nowrap text-xs"
            style={{
              top: footTop,
              transform: 'translateX(-50%) scale(var(--inv, 1))',
            }}
          >
            <span
              ref={footLabelRef}
              className="text-muted-foreground tabular-nums"
            >
              {commenting
                ? ''
                : selected || (scrollState?.top ?? 0) > 0
                  ? initMetrics?.activeLabel
                  : initMetrics?.restLabel}
            </span>
            {selected && !commenting && onFullPage ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onFullPage(board.name, true)
                }}
                className="pointer-events-auto inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-card px-2.5 text-xs font-medium text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4" />
                </svg>
                Show full page
              </button>
            ) : null}
            <button
              ref={downBtnRef}
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onJumpFurtherDown()
              }}
              style={{ display: initDown > 0 ? 'inline-flex' : 'none' }}
              className="pointer-events-auto h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-card px-2.5 text-xs font-medium text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span ref={downTextRef}>
                {initDown === 1 ? '1 comment further down' : `${initDown} comments further down`}
              </span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 5v14M6 13l6 6 6-6" />
              </svg>
            </button>
          </div>
        </>
      ) : null}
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
