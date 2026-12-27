'use client'

import { type PointerEvent, useCallback, useEffect, useMemo, useRef } from 'react'
import type { Camera } from './camera'
import type { Layout, Rect } from './geometry'
import { visibleWorld } from './geometry'
import { centerOn, fromMinimap, minimapMap, toMinimap } from './navigation'

const WIDTH = 200
const MAX_HEIGHT = 140
const FADE_DELAY_MS = 1200
const FADED_OPACITY = '0.35'

/**
 * A 200 px map of the page: every board as a rectangle, the viewport as an outline. Pressing or
 * dragging on it centres the camera on that point. The viewport outline and fade state are updated
 * directly from the camera subscription, not by React.
 */
export function Minimap({
  camera,
  layout,
  sections,
  selected,
}: {
  camera: Camera
  layout: Layout
  sections: Rect[]
  selected: string[]
}) {
  const map = useMemo(() => minimapMap(layout.all, WIDTH, MAX_HEIGHT), [layout])
  const root = useRef<HTMLDivElement>(null)
  const outline = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const interacting = useRef({ hover: false, focus: false })
  const fadeTimer = useRef<number | null>(null)

  const clearFade = useCallback(() => {
    if (fadeTimer.current !== null) {
      window.clearTimeout(fadeTimer.current)
      fadeTimer.current = null
    }
  }, [])

  const reveal = useCallback(() => {
    clearFade()
    if (root.current) root.current.style.opacity = '1'
  }, [clearFade])

  const scheduleFade = useCallback(() => {
    clearFade()
    if (interacting.current.hover || interacting.current.focus) return
    fadeTimer.current = window.setTimeout(() => {
      if (!interacting.current.hover && !interacting.current.focus && root.current) {
        root.current.style.opacity = FADED_OPACITY
      }
    }, FADE_DELAY_MS)
  }, [clearFade])

  // Syncs the outline and idle fade with the camera, an external system.
  useEffect(() => {
    scheduleFade()
    const unsubscribe = camera.subscribe((view, size) => {
      reveal()
      scheduleFade()
      const element = outline.current
      if (!element || size.width === 0) return
      const rect = toMinimap(map, visibleWorld(view, size))
      element.style.width = `${rect.width}px`
      element.style.height = `${rect.height}px`
      element.style.transform = `translate(${rect.x}px, ${rect.y}px)`
    })
    return () => {
      unsubscribe()
      clearFade()
    }
  }, [camera, map, reveal, scheduleFade, clearFade])

  const aim = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const bounds = event.currentTarget.getBoundingClientRect()
      const point = fromMinimap(map, event.clientX - bounds.left, event.clientY - bounds.top)
      camera.move(centerOn(camera.view, camera.size, point.x, point.y))
    },
    [camera, map],
  )

  return (
    <div
      ref={root}
      role="presentation"
      tabIndex={0}
      className="relative cursor-pointer overflow-hidden rounded-xl border border-border bg-card shadow-[0_14px_36px_rgba(20,22,26,0.14)] transition-opacity duration-200 focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
      style={{ width: map.width, height: map.height, opacity: 1 }}
      onPointerEnter={() => {
        interacting.current.hover = true
        reveal()
      }}
      onPointerLeave={() => {
        interacting.current.hover = false
        scheduleFade()
      }}
      onFocus={() => {
        interacting.current.focus = true
        reveal()
      }}
      onBlur={() => {
        interacting.current.focus = false
        scheduleFade()
      }}
      onPointerDown={(event) => {
        event.stopPropagation()
        reveal()
        camera.stop()
        dragging.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        aim(event)
      }}
      onPointerMove={(event) => dragging.current && aim(event)}
      onPointerUp={(event) => {
        dragging.current = false
        event.currentTarget.releasePointerCapture(event.pointerId)
        camera.settle()
        scheduleFade()
      }}
    >
      {sections.map((bounds) => {
        const rect = toMinimap(map, bounds)
        return (
          <div
            key={`${bounds.x}:${bounds.y}`}
            className="absolute start-0 top-0 border border-border"
            style={{
              width: Math.max(1, rect.width),
              height: Math.max(1, rect.height),
              transform: `translate(${rect.x}px, ${rect.y}px)`,
            }}
          />
        )
      })}
      {layout.boards.map((board) => {
        const rect = toMinimap(map, board)
        return (
          <div
            key={board.name}
            className={`absolute start-0 top-0 rounded-xs ${
              selected.includes(board.name) ? 'bg-foreground' : 'bg-muted-foreground/35'
            }`}
            style={{
              width: Math.max(1, rect.width),
              height: Math.max(1, rect.height),
              transform: `translate(${rect.x}px, ${rect.y}px)`,
            }}
          />
        )
      })}
      <div
        ref={outline}
        className="pointer-events-none absolute start-0 top-0 border border-foreground bg-foreground/5"
      />
    </div>
  )
}
