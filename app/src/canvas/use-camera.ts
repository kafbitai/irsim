'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Camera } from './camera'
import {
  boardRegion,
  fitPage,
  fitRect,
  focusRect,
  type Layout,
  ORIGIN,
  type Rect,
  type Size,
  type View,
  zoomAtCenter,
} from './geometry'
import { stepZoom } from './navigation'
import { readStoredView, writeStoredView } from './view-storage'

export const FOCUS_PADDING = 80

type Options = {
  layout: Layout
  pageId: string
  focus: string | null
  phone: boolean
  onCommit: (view: View, size: Size) => void
}

/**
 * Owns the `Camera`, the committed view React renders from, and the first fit: the focused board,
 * else the view stored for this page, else the whole page. Every action animates.
 */
export function useCamera({ layout, pageId, focus, phone, onCommit }: Options) {
  const [view, setView] = useState<View>(ORIGIN)
  const [camera] = useState(
    () =>
      new Camera((next, size) => {
        setView(next)
        if (first.current.layout.boards.length > 0) writeStoredView(pageId, next)
        onCommit(next, size)
      }),
  )
  const fitted = useRef(false)
  const first = useRef({ layout, focus, pageId, phone })
  first.current = { layout, focus, pageId, phone }

  const viewportRef = useCallback(
    (element: HTMLDivElement | null) => {
      camera.setViewport(element)
      if (!element) return
      const measure = () => {
        camera.size = { width: element.clientWidth, height: element.clientHeight }
        if (camera.size.width === 0 || camera.size.height === 0) return
        if (fitted.current) return camera.resized()
        fitted.current = true
        const { layout, focus, pageId, phone } = first.current
        const board = layout.boards.find((candidate) => candidate.name === focus)
        camera.jump(
          (board && fitRect(boardRegion(board), camera.size, FOCUS_PADDING)) ||
            (layout.boards.length > 0 && readStoredView(pageId)) ||
            fitPage(layout, camera.size, phone),
        )
      }
      measure()
      const observer = new ResizeObserver(measure)
      observer.observe(element)
      return () => {
        observer.disconnect()
        camera.detach()
      }
    },
    [camera],
  )

  // An empty page has no view of its own, so the first boards are shown whole.
  const empty = layout.boards.length === 0
  const wasEmpty = useRef(empty)
  useEffect(() => {
    const viewport = camera.viewportElement()
    if (wasEmpty.current && !empty && viewport) {
      // The inspector comes back with the first board, and the observer has not measured that yet.
      camera.size = { width: viewport.clientWidth, height: viewport.clientHeight }
      camera.jump(fitPage(layout, camera.size, phone))
    }
    wasEmpty.current = empty
  }, [camera, empty, layout, phone])

  const worldRef = useCallback(
    (element: HTMLDivElement | null) => camera.setWorld(element),
    [camera],
  )

  const actions = useMemo(() => {
    const zoomTo = (k: number) => camera.go(zoomAtCenter(camera.target, k, camera.size))
    const focusBoard = (name: string) => {
      const board = layout.boards.find((candidate) => candidate.name === name)
      if (board) camera.go(fitRect(boardRegion(board), camera.size, FOCUS_PADDING))
    }
    return {
      zoomTo,
      zoomStep: (direction: 1 | -1) => zoomTo(stepZoom(camera.target.k, direction)),
      actualSize: () => zoomTo(1),
      fit: () => camera.go(fitPage(layout, camera.size, phone)),
      focusBoard,
      focusRect: (rect: Rect) => camera.go(focusRect(rect, camera.size, camera.target.k)),
    }
  }, [camera, layout, phone])

  return { camera, view, viewportRef, worldRef, actions }
}
