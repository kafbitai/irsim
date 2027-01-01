'use client'

import { useServerDown } from '../use-server-status'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeSide } from '../../lib/changes-types'
import { BOARD_FRAME } from '../board-frame'
import { LoaderCircle } from '../../ui/icons'
import { type Box, failureOf, fitScale, type FrameReport, reportOf, type SideNames, stageOf, themedSrc } from './model'

const SETTLE_MS = 15_000
const LATE: FrameReport = { error: 'It did not answer in 15 seconds.', missing: [] }

/** Two frames are alive at most: the versions of the open board. */
function Layer({
  side,
  src,
  label,
  opacity,
  scale,
  grey,
  onFrame,
}: {
  side: ChangeSide
  src: string
  label: string
  opacity: number
  scale: number
  grey: boolean
  onFrame: (src: string, element: HTMLIFrameElement | null) => void
}) {
  const keep = useCallback((element: HTMLIFrameElement | null) => onFrame(src, element), [onFrame, src])
  return (
    <iframe
      ref={keep}
      src={src}
      title={`${side.title}, ${label}`}
      aria-hidden={opacity === 0}
      tabIndex={-1}
      {...BOARD_FRAME}
      className="pointer-events-none absolute top-0 left-0 block origin-top-left border-0 bg-white"
      style={{ width: side.width, height: side.height, transform: `scale(${scale})`, opacity, filter: grey ? 'grayscale(1)' : undefined }}
    />
  )
}

/**
 * Both versions of a board in the same place, at the same scale. The caller sets how much of each one
 * shows; `children` lies on top, in the coordinates of the board. It knows only the addresses in
 * `before` and `after`, so any page that can serve two frames can use it.
 */
export function Stage({
  before,
  after,
  labels,
  names,
  theme,
  opacity,
  corner,
  grey = false,
  waiting = false,
  onReady,
  children,
}: {
  before: ChangeSide | null
  after: ChangeSide | null
  labels: { before: string; after: string }
  /** How the messages name the sides, when they are not two versions of one board. */
  names?: SideNames | undefined
  theme: string
  opacity: { before: number; after: number }
  corner: string | null
  /** Draws the versions without color, so what lies on top stands out. */
  grey?: boolean
  /** What lies on top is not there yet. */
  waiting?: boolean
  onReady: (ready: boolean) => void
  children?: ReactNode | ((scale: number) => ReactNode)
}) {
  const serverDown = useServerDown()
  const [space, setSpace] = useState<Box>({ width: 0, height: 0 })
  const [attempt, setAttempt] = useState(0)
  const [reports, setReports] = useState<Record<string, FrameReport>>({})
  const frames = useRef(new Map<string, HTMLIFrameElement>())
  const onFrame = useCallback((src: string, element: HTMLIFrameElement | null) => {
    if (element) frames.current.set(src, element)
    else frames.current.delete(src)
  }, [])
  const srcOf = (side: ChangeSide | null) =>
    side && `${themedSrc(side.src, theme)}${attempt === 0 ? '' : `&try=${attempt}`}`
  const oldSrc = srcOf(before)
  const newSrc = srcOf(after)

  // Syncs with the frame windows, an external system: each one posts `ready` once its board is drawn.
  useEffect(() => {
    const settle = (src: string, report: FrameReport) =>
      setReports((current) => (current[src] ? current : { ...current, [src]: report }))
    const onMessage = (event: MessageEvent) => {
      const report = reportOf(event.data)
      if (!report) return
      for (const [src, element] of frames.current) {
        if (element.contentWindow === event.source) settle(src, report)
      }
    }
    window.addEventListener('message', onMessage)
    const timer = window.setTimeout(() => {
      for (const src of [oldSrc, newSrc]) if (src) settle(src, LATE)
    }, SETTLE_MS)
    return () => {
      window.removeEventListener('message', onMessage)
      window.clearTimeout(timer)
    }
  }, [oldSrc, newSrc])

  // Syncs with the size of the free space, an external system.
  const measure = useCallback((element: HTMLDivElement | null) => {
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSpace({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const oldReport = oldSrc ? reports[oldSrc] : undefined
  const newReport = newSrc ? reports[newSrc] : undefined
  const settled = (!oldSrc || oldReport !== undefined) && (!newSrc || newReport !== undefined)
  const failure = settled ? failureOf(oldReport, newReport, names) : null
  const ready = settled && failure === null
  useEffect(() => onReady(ready), [onReady, ready])

  const stage = stageOf(before, after, names)
  const scale = fitScale(stage, space)

  return (
    <div
      ref={measure}
      className="flex w-full items-center justify-center max-lg:max-h-[50dvh] max-lg:shrink-0 lg:min-h-0"
      // The height the stage has at the full width. The layout shrinks it when the window is lower.
      style={failure ? undefined : { height: stage.height * Math.min(1, space.width / stage.width) }}
    >
      {failure ? (
        <Message title={failure.title} text={failure.text}>
          <button type="button" className={`${ACTION} mt-2 disabled:opacity-50`} disabled={serverDown} onClick={() => setAttempt((count) => count + 1)}>
            Try again
          </button>
        </Message>
      ) : (
        <div
          className="relative shrink-0 overflow-hidden rounded-xl bg-card ring-1 ring-border-strong"
          style={{ width: stage.width * scale, height: stage.height * scale }}
        >
          {stage.strips.map(({ edge, size, text }) => (
            <div
              key={edge}
              title={text}
              className={`absolute flex items-center justify-center overflow-hidden border-dashed border-border-strong bg-[repeating-linear-gradient(135deg,var(--secondary)_0_8px,var(--card)_8px_16px)] text-center text-xs font-medium ${
                edge === 'bottom' ? 'inset-x-0 bottom-0 border-t' : 'inset-y-0 right-0 border-l'
              }`}
              style={edge === 'bottom' ? { height: size * scale } : { width: size * scale }}
            >
              {size * scale >= (edge === 'bottom' ? 20 : 120) ? text : null}
            </div>
          ))}
          {scale > 0 && before && oldSrc ? (
            <Layer key={oldSrc} side={before} src={oldSrc} label={labels.before} opacity={opacity.before} scale={scale} grey={grey} onFrame={onFrame} />
          ) : null}
          {scale > 0 && after && newSrc ? (
            <Layer key={newSrc} side={after} src={newSrc} label={labels.after} opacity={opacity.after} scale={scale} grey={grey} onFrame={onFrame} />
          ) : null}
          {ready && !waiting ? (
            <div
              className="pointer-events-none absolute top-0 left-0 origin-top-left"
              style={{ width: stage.width, height: stage.height, transform: `scale(${scale})` }}
            >
              {typeof children === 'function' ? children(scale) : children}
            </div>
          ) : (
            <div role="status" className="absolute inset-0 flex items-center justify-center bg-card text-sm text-muted-foreground">
              <span className="flex items-center gap-2">
                <LoaderCircle aria-hidden="true" className="size-4 shrink-0 animate-spin motion-reduce:animate-none" />
                <span>
                  {before && after ? names ? 'Rendering both boards' : 'Rendering both versions' : 'Rendering'}
                </span>
              </span>
            </div>
          )}
          {ready && !waiting && corner ? (
            <span className="absolute bottom-3 left-3 rounded-lg bg-primary px-2 py-[3px] text-xs font-semibold text-primary-foreground">
              {corner}
            </span>
          ) : null}
        </div>
      )}
    </div>
  )
}

export const ACTION =
  'inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-border-strong bg-card px-3 text-sm font-medium whitespace-nowrap hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:h-[34px]'

export function Message({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div role="status" className="flex max-w-[420px] flex-col items-center gap-2 py-6 text-center">
      <span className="text-base font-semibold">{title}</span>
      <span className="text-sm leading-5 text-muted-foreground">{text}</span>
      {children}
    </div>
  )
}
