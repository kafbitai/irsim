'use client'

import { type RefObject, useCallback } from 'react'
import type { Layout, Rect, Size, View } from './geometry'
import { useCamera } from './use-camera'
import { useGestures } from './use-gestures'

type Options = {
  layout: Layout
  pageId: string
  focus: string | null
  phone: boolean
  hand: boolean
  marquee: boolean
  marqueeRef: RefObject<HTMLDivElement | null>
  onCommit: (view: View, size: Size) => void
  onTap: (board: string | null, double: boolean, additive: boolean) => void
  onMarquee: (rect: Rect | null, additive: boolean, start: boolean) => void
}

/**
 * The viewport's camera and gestures as one hook. `viewportRef` attaches the camera and the wheel
 * listener; `worldRef` is the scaled layer that holds the frames.
 */
export function useViewport({
  layout,
  pageId,
  focus,
  phone,
  hand,
  marquee,
  marqueeRef,
  onCommit,
  onTap,
  onMarquee,
}: Options) {
  const {
    camera,
    view,
    viewportRef: attachCamera,
    worldRef,
    actions,
  } = useCamera({
    layout,
    pageId,
    focus,
    phone,
    onCommit,
  })
  const { wheelRef, setSpace, handlers } = useGestures({
    camera,
    hand,
    marquee,
    marqueeRef,
    onTap,
    onMarquee,
  })

  const viewportRef = useCallback(
    (element: HTMLDivElement | null) => {
      const detachCamera = attachCamera(element)
      const detachWheel = wheelRef(element)
      return () => {
        detachCamera?.()
        detachWheel?.()
      }
    },
    [attachCamera, wheelRef],
  )

  return { camera, view, viewportRef, worldRef, handlers, actions, setSpace }
}
