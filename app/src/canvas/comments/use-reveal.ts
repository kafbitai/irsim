'use client'

import { useCallback, useEffect, useRef } from 'react'
import { isWholeBoard } from '../../lib/place-text'
import { frameOf, postToFrame } from '../board-frame'
import type { Camera } from '../camera'
import { type Edges, type PlacedBoard, type Rect, revealView, type Size, type View } from '../geometry'
import { sameView } from '../navigation'
import { useMountEffect } from '../use-mount-effect'
import { parseRevealed, revealMessage, shownPart, storedPart } from './model'
import type { Comment } from './types'

/** A frame that cannot answer, such as one that reloads, leaves the camera at the stored place. */
const ANSWER_MS = 800
/** A frame that is not live by then is not asked: a later scroll or notice would answer no click. */
const LOAD_MS = 10_000

/** Where the element of a comment was found, in the coordinates of a pin: across in the frame, down in the whole content. It holds for the version `hash` of the board. */
export type FoundAt = { id: string; hash: string; rect: Rect }

type Pending = {
  comment: Comment
  board: PlacedBoard
  /** Where the camera was headed when this started. The camera stays put once the user moves it elsewhere. */
  from: View
  asked: boolean
  since: number
}

type Options = {
  camera: Camera
  /** Whether the frame of a board is drawn and live, so it can answer. */
  isLive: (board: string) => boolean
  /** The screen space the bars and the drawer over the canvas take. */
  edges: Edges
  onFound: (found: FoundAt) => void
  /** The board no longer draws the element. */
  onMissing: (comment: Comment) => void
}

const iframeOf = (board: string) =>
  document.querySelector<HTMLIFrameElement>(`[data-board="${CSS.escape(board)}"] iframe`)

/**
 * Brings the element of a comment into view: its frame scrolls to it, then the camera moves to where the
 * frame says the element is. The camera goes to a frame that is not live first, which loads it. A call
 * with no board only ends the one before.
 */
export function useReveal(options: Options) {
  const latest = useRef(options)
  latest.current = options
  const pending = useRef<Pending | null>(null)
  const timer = useRef(0)

  const moveTo = useCallback((board: Rect, target: Rect, kind?: { whole?: boolean; rtl?: boolean }) => {
    const { camera, edges } = latest.current
    camera.go(revealView({ frame: board, target, view: camera.target, size: camera.size, edges, ...kind }))
  }, [])

  const moveToStored = useCallback(
    ({ comment, board }: Pending) => moveTo(board, storedPart(comment.rect, board)),
    [moveTo],
  )

  const ask = useCallback(
    (current: Pending) => {
      current.asked = true
      postToFrame(iframeOf(current.board.name)?.contentWindow, revealMessage(current.comment))
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        if (pending.current !== current) return
        pending.current = null
        if (sameView(latest.current.camera.target, current.from)) moveToStored(current)
      }, ANSWER_MS)
    },
    [moveToStored],
  )

  const reveal = useCallback(
    (comment: Comment, board: PlacedBoard | null) => {
      const { camera, isLive } = latest.current
      pending.current = null
      if (!board) return
      if (isWholeBoard(comment)) return moveTo(board, board, { whole: true })
      const next: Pending = { comment, board, from: camera.target, asked: false, since: performance.now() }
      pending.current = next
      if (isLive(board.name)) return ask(next)
      moveToStored(next)
      next.from = camera.target
    },
    [ask, moveTo, moveToStored],
  )

  // Runs after the effects of the frames, so a saved scroll position is applied before the frame is asked.
  useEffect(() => {
    const current = pending.current
    if (!current || current.asked) return
    if (performance.now() - current.since > LOAD_MS) pending.current = null
    else if (options.isLive(current.board.name)) ask(current)
  })

  useMountEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const current = pending.current
      const answer = current && parseRevealed(event.data)
      if (!answer || answer.id !== current.comment.id) return
      const frame = frameOf(event)
      if (!frame || frame !== iframeOf(current.board.name)) return
      window.clearTimeout(timer.current)
      pending.current = null
      const { camera, onFound, onMissing } = latest.current
      if (sameView(camera.target, current.from)) {
        const shown: Size = { width: current.board.width, height: answer.screen.height }
        moveTo({ ...current.board, ...shown }, shownPart(answer.rect, current.board, shown), { rtl: answer.rtl })
      }
      if (!answer.found) return onMissing(current.comment)
      const { x, y, width, height } = answer.rect
      onFound({ id: answer.id, hash: current.board.hash, rect: { x, y: y + answer.offset.y, width, height } })
    }
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
      window.clearTimeout(timer.current)
    }
  })

  return reveal
}
