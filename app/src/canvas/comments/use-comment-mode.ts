'use client'

import { useEffect } from 'react'
import { frameOf, postToFrame } from '../board-frame'
import type { Camera } from '../camera'
import { frameInput } from './frame-input'
import { parsePick } from './model'
import type { PickedElement } from './types'

const FRAMES = '[data-board] iframe'

const pickColor = () => getComputedStyle(document.documentElement).getPropertyValue('--pick').trim()

/** The scale of a frame on the screen, and the color of the box around a picked element: a board cannot read either. */
const postLook = (frame: HTMLIFrameElement) => {
  const scale = frame.offsetWidth ? frame.getBoundingClientRect().width / frame.offsetWidth : 1
  postToFrame(frame.contentWindow, { type: 'pick-look', scale, color: pickColor() })
}

/**
 * While `active`, every mounted frame is told to run its comment mode, and so is each frame that
 * boots later (it announces `ready`). A `pick` from a frame goes to `onPick`, which must be stable.
 * The frames send their wheel, middle-drag and tool keys to the camera, see `frameInput`.
 * With no camera (full screen Play) the frame keeps its own scrolling and only the mode is posted.
 */
export function useCommentMode(
  active: boolean,
  camera: Camera | null,
  onPick: (pick: PickedElement) => void,
) {
  // Syncs with the frame windows, an external system: the mode is posted to them, and removed on exit.
  useEffect(() => {
    if (!active) return
    const input = camera && frameInput(camera)
    const enter = (frame: HTMLIFrameElement) => {
      postLook(frame)
      postToFrame(frame.contentWindow, { type: 'comment-mode', on: true, forward: camera !== null })
    }
    for (const frame of document.querySelectorAll<HTMLIFrameElement>(FRAMES)) enter(frame)
    const onMessage = (event: MessageEvent<{ type?: unknown; details?: unknown }>) => {
      const frame = frameOf(event)
      if (!frame) return
      if (event.data?.type === 'ready') {
        if (frame.matches(FRAMES)) enter(frame)
      } else if (event.data?.type === 'pick') {
        const pick = parsePick(event.data)
        if (pick) onPick(pick)
      } else if (event.data?.type === 'pick-enter') postLook(frame)
      else input?.(event.data, frame)
    }
    let scale = 0
    const unsubscribe = camera?.subscribe(({ k }) => {
      if (k === scale) return
      scale = k
      for (const frame of document.querySelectorAll<HTMLIFrameElement>(FRAMES)) postLook(frame)
    })
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
      unsubscribe?.()
      for (const frame of document.querySelectorAll<HTMLIFrameElement>(FRAMES)) {
        postToFrame(frame.contentWindow, { type: 'comment-mode', on: false })
      }
    }
  }, [active, camera, onPick])
}
