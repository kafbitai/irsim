import { memo, useEffect, useRef } from 'react'
import { deviceBodyOf } from '../../lib/device-frame'
import { isWholeBoard } from '../../lib/place-text'
import {
  type DeviceScrollState,
  getDeviceScroll,
  isPinVisible,
  subscribeDeviceScroll,
} from '../device-scroll'
import type { PlacedBoard } from '../geometry'
import { placedRect } from './model'
import type { Comment } from './types'

/** Draft pins are muted, sent ones primary. A reply adds a saffron dot. */
const TONE = {
  draft: 'bg-muted-foreground',
  queued: 'bg-primary',
  delivered: 'bg-primary',
} as const

function CommentPin({
  frame,
  comment,
  number,
  active,
  fullPage,
  onOpen,
}: {
  frame: PlacedBoard
  comment: Comment
  number: number
  active: boolean
  fullPage: boolean
  onOpen: (id: string) => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  const whole = isWholeBoard(comment)
  const rect = placedRect(frame, comment)
  const hasDevice = deviceBodyOf(frame.device, frame.width, frame.height, frame.turn) !== null

  useEffect(() => {
    if (!hasDevice || whole) return
    const apply = (state: DeviceScrollState) => {
      const node = ref.current
      if (!node) return
      const visible = isPinVisible(rect.y, state.top, state.screen, fullPage)
      node.style.display = visible ? '' : 'none'
      node.style.top = `${frame.y + rect.y - (fullPage ? 0 : state.top)}px`
    }
    const current = getDeviceScroll(frame.name, frame.hash)
    if (current) apply(current)
    return subscribeDeviceScroll(frame.name, apply)
  }, [hasDevice, whole, frame.name, frame.hash, frame.y, rect.y, fullPage])

  const initial = hasDevice && !whole ? getDeviceScroll(frame.name, frame.hash) : undefined
  const initialVisible = initial ? isPinVisible(rect.y, initial.top, initial.screen, fullPage) : true
  const initialTop = frame.y + rect.y - (initial && !fullPage ? initial.top : 0)

  return (
    <button
      ref={ref}
      type="button"
      data-pin=""
      aria-label={`Comment ${number}`}
      onClick={() => onOpen(comment.id)}
      className={`pointer-events-auto absolute grid size-6 cursor-pointer place-items-center rounded-full text-xs font-semibold text-primary-foreground tabular-nums in-data-blocked:pointer-events-none ${TONE[comment.status === 'resolved' ? 'delivered' : comment.status]} ${
        active ? 'outline-2 outline-offset-2 outline-ring' : ''
      }`}
      style={{
        left: frame.x + rect.x + rect.width,
        top: initialTop,
        display: initialVisible ? undefined : 'none',
        transform: `${
          whole ? 'translate(calc(-20px * var(--inv, 1)), calc(20px * var(--inv, 1))) ' : ''
        }translate(-50%, -50%) scale(var(--inv, 1))`,
      }}
    >
      {number}
      {comment.replies.length > 0 ? (
        <span
          aria-hidden="true"
          className="absolute -end-0.5 -top-0.5 size-2 rounded-full bg-highlight"
        />
      ) : null}
    </button>
  )
}

/**
 * Numbered pins at the top-end corner of each open comment's rect. They sit in the scaled world,
 * so they follow pan and zoom, and counter-scale by `--inv` to keep their screen size.
 * Pins on boards with a device follow the board's scroll via ref and hide when outside the screen.
 */
export const CommentLayer = memo(function CommentLayer({
  boards,
  comments,
  numbers,
  activeId,
  onOpen,
  viewport = null,
  fullPageBoard = null,
}: {
  boards: PlacedBoard[]
  comments: Comment[]
  numbers: ReadonlyMap<string, number>
  activeId: string | null
  onOpen: (id: string) => void
  viewport?: { width: number; height: number } | null
  fullPageBoard?: string | null
}) {
  return (
    <div className="pointer-events-none absolute start-0 top-0">
      {comments.map((comment) => {
        const frame = boards.find((board) => board.name === comment.board)
        if (!frame || comment.status === 'resolved') return null
        const { view } = comment
        if (view && !(viewport && view.width === viewport.width && view.height === viewport.height)) {
          return null
        }
        return (
          <CommentPin
            key={comment.id}
            frame={frame}
            comment={comment}
            number={numbers.get(comment.id) ?? 0}
            active={activeId === comment.id}
            fullPage={fullPageBoard === frame.name}
            onOpen={onOpen}
          />
        )
      })}
    </div>
  )
})
