// @ts-check
import { hasRoom } from './scroll.js'

export const MOVE_THRESHOLD = 10
export const LONG_PRESS_MS = 500
export const DOUBLE_TAP_MS = 300
export const DOUBLE_TAP_SLOP = 40
export const VELOCITY_WINDOW_MS = 100
export const DECAY_TIME_CONSTANT_MS = 325
export const MIN_VELOCITY = 0.02
export const MIN_ZOOM = 1
export const MAX_ZOOM = 4
export const PULL_REFRESH_THRESHOLD = 80

/** @typedef {{ t: number, pos: number }} VelocitySample */
/** @typedef {'x' | 'y'} Axis */
/** @typedef {'top' | 'bottom' | 'left' | 'right'} Edge */
/** @typedef {import('./scroll.js').Scroller} Scroller */
/** @typedef {import('./scroll.js').ScrollStyle & { touchAction?: string, scrollSnapType?: string }} TouchScrollStyle */

/**
 * Whether pointer movement from the press origin exceeds the drag threshold.
 * @param {number} dx
 * @param {number} dy
 * @param {number} [threshold]
 * @returns {boolean}
 */
export const pastThreshold = (dx, dy, threshold = MOVE_THRESHOLD) =>
  Math.hypot(dx, dy) >= threshold

/**
 * Locks a gesture to the dominant axis once past the drag threshold.
 * @param {number} dx
 * @param {number} dy
 * @returns {Axis}
 */
export const lockAxis = (dx, dy) => (Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y')

/**
 * Drops samples older than `windowMs` before `now`.
 * @param {VelocitySample[]} samples
 * @param {number} now
 * @param {number} [windowMs]
 * @returns {VelocitySample[]}
 */
export const pruneSamples = (samples, now, windowMs = VELOCITY_WINDOW_MS) => {
  const cutoff = now - windowMs
  let first = 0
  while (first < samples.length && samples[first].t < cutoff) first++
  return first > 0 ? samples.slice(first) : samples
}

/**
 * Computes scroll velocity (px/ms) from the moves within the last `windowMs`.
 * @param {VelocitySample[]} samples
 * @param {number} now
 * @param {number} [windowMs]
 * @returns {number}
 */
export const computeVelocity = (samples, now, windowMs = VELOCITY_WINDOW_MS) => {
  const recent = pruneSamples(samples, now, windowMs)
  if (recent.length < 2) return 0
  const first = recent[0]
  const last = recent[recent.length - 1]
  const dt = last.t - first.t
  if (dt <= 0) return 0
  return (last.pos - first.pos) / dt
}

/**
 * Advances exponential momentum deceleration by `dt` milliseconds.
 * Returns the scroll step to apply this frame and the remaining velocity.
 * @param {number} velocity px/ms
 * @param {number} dt ms
 * @param {number} [tau] decay time constant in ms
 * @param {number} [minVelocity] stop threshold in px/ms
 * @returns {{ step: number, velocity: number, done: boolean }}
 */
export const stepMomentum = (
  velocity,
  dt,
  tau = DECAY_TIME_CONSTANT_MS,
  minVelocity = MIN_VELOCITY,
) => {
  if (Math.abs(velocity) < minVelocity || dt <= 0) {
    return { step: 0, velocity: 0, done: true }
  }
  const decay = Math.exp(-dt / tau)
  const step = velocity * tau * (1 - decay)
  const next = velocity * decay
  if (Math.abs(next) < minVelocity) {
    return { step, velocity: 0, done: true }
  }
  return { step, velocity: next, done: false }
}

/**
 * Whether CSS `touch-action` declarations along the ancestor chain allow scrolling
 * on `axis` in the direction of `delta` (scroll delta: positive = scroll down/right).
 * @param {string[]} touchActions
 * @param {Axis} axis
 * @param {number} delta
 * @returns {boolean}
 */
export const allowsScroll = (touchActions, axis, delta) => {
  for (const raw of touchActions) {
    const value = raw.trim().toLowerCase()
    if (!value || value === 'auto' || value === 'manipulation') continue
    if (value === 'none') return false
    const tokens = value.split(/\s+/)
    if (axis === 'x') {
      const canX =
        tokens.includes('pan-x') ||
        (delta < 0 && tokens.includes('pan-left')) ||
        (delta > 0 && tokens.includes('pan-right'))
      if (!canX) return false
    } else {
      const canY =
        tokens.includes('pan-y') ||
        (delta < 0 && tokens.includes('pan-up')) ||
        (delta > 0 && tokens.includes('pan-down'))
      if (!canY) return false
    }
  }
  return true
}

const SCROLLS = /^(auto|scroll|overlay)$/

/**
 * Picks the innermost container with room to scroll on `axis` in the direction of `delta`.
 * Returns `null` when nothing in the ancestor chain (including `root`) can scroll that way.
 * @param {Scroller | null} target
 * @param {Scroller} root
 * @param {Axis} axis
 * @param {number} delta scroll delta (positive = down / right)
 * @param {(node: Scroller) => TouchScrollStyle} styleOf
 * @returns {Scroller | null}
 */
export const findScroller = (target, root, axis, delta, styleOf) => {
  if (delta === 0) return null
  for (let node = target; node; node = node.parentElement) {
    const style = styleOf(node)
    const overflow = axis === 'x' ? style.overflowX : style.overflowY
    const isRoot = node === root
    if (isRoot ? overflow === 'hidden' : !SCROLLS.test(overflow)) continue
    const room =
      axis === 'x'
        ? hasRoom(node.scrollLeft, node.scrollWidth, node.clientWidth, delta, style.direction === 'rtl')
        : hasRoom(node.scrollTop, node.scrollHeight, node.clientHeight, delta, false)
    if (room) return node
  }
  return null
}

/**
 * Whether a container uses CSS scroll snapping on the given axis.
 * @param {string | undefined} scrollSnapType
 * @param {Axis} axis
 * @returns {boolean}
 */
export const hasSnap = (scrollSnapType, axis) => {
  if (!scrollSnapType) return false
  const value = scrollSnapType.trim().toLowerCase()
  if (!value || value === 'none') return false
  if (value.startsWith('both')) return true
  return axis === 'x' ? value.startsWith('x') || value.startsWith('inline') : value.startsWith('y') || value.startsWith('block')
}

/**
 * Returns which edge glow to show when trying to scroll past the start or end.
 * @param {Axis} axis
 * @param {number} delta scroll delta
 * @returns {Edge}
 */
export const edgeFor = (axis, delta) => {
  if (axis === 'y') return delta < 0 ? 'top' : 'bottom'
  return delta < 0 ? 'left' : 'right'
}

/**
 * Whether a tap emits mouse events (`mousedown`/`mouseup`) and a `click`.
 * Preventing `touchstart` or `touchend` cancels both; preventing `pointerdown`
 * cancels only the mouse events and keeps the `click`.
 * @param {{ pointerPrevented: boolean, touchPrevented: boolean }} flags
 * @returns {{ mouse: boolean, click: boolean }}
 */
export const tapActions = ({ pointerPrevented, touchPrevented }) => {
  if (touchPrevented) return { mouse: false, click: false }
  return { mouse: !pointerPrevented, click: true }
}

/**
 * Splits a fractional scroll step into an integer pixel delta plus the leftover
 * fraction to carry into the next momentum frame.
 * @param {number} remainder
 * @param {number} step
 * @returns {{ whole: number, remainder: number }}
 */
export const accumulateScroll = (remainder, step) => {
  const total = remainder + step
  const whole = Math.trunc(total)
  return { whole, remainder: total - whole }
}

/**
 * Clamps preview pinch zoom between 100% and 400%.
 * @param {number} scale
 * @returns {number}
 */
export const clampZoom = (scale) => {
  if (!Number.isFinite(scale)) return MIN_ZOOM
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale))
}

/**
 * Clamps pan translation so a zoomed preview stays inside the viewport bounds.
 * @param {{ panX: number, panY: number, scale: number, width: number, height: number }} state
 * @returns {{ panX: number, panY: number }}
 */
export const clampPan = ({ panX, panY, scale, width, height }) => {
  if (scale <= 1) return { panX: 0, panY: 0 }
  const minX = width * (1 - scale)
  const minY = height * (1 - scale)
  return {
    panX: Math.min(0, Math.max(minX, panX)),
    panY: Math.min(0, Math.max(minY, panY)),
  }
}

/**
 * Converts viewport-space pan into the document-space translate needed when
 * `transform-origin: 0 0` is applied to `document.documentElement` while scrolled.
 * @param {{ panX: number, panY: number, scale: number, scrollX: number, scrollY: number }} state
 * @returns {{ tx: number, ty: number }}
 */
export const zoomTranslate = ({ panX, panY, scale, scrollX, scrollY }) => ({
  tx: panX - (scale - 1) * scrollX,
  ty: panY - (scale - 1) * scrollY,
})

/**
 * Splits a pan step into the clamped viewport pan and the leftover scroll delta
 * to pass through to a scroller once the pan limit is reached.
 * @param {{ panX: number, panY: number, dx: number, dy: number, scale: number, width: number, height: number }} state
 * @returns {{ panX: number, panY: number, scrollX: number, scrollY: number }}
 */
export const panWithOverflow = ({ panX, panY, dx, dy, scale, width, height }) => {
  const nextX = panX + dx
  const nextY = panY + dy
  const clamped = clampPan({ panX: nextX, panY: nextY, scale, width, height })
  return {
    panX: clamped.panX,
    panY: clamped.panY,
    scrollX: scale > 1 ? (clamped.panX - nextX) / scale : 0,
    scrollY: scale > 1 ? (clamped.panY - nextY) / scale : 0,
  }
}

/**
 * Computes next pinch scale and pan anchored around the midpoint of the two touch points.
 * @param {{
 *   startDist: number,
 *   currentDist: number,
 *   startScale: number,
 *   startPan: { x: number, y: number },
 *   startMid: { x: number, y: number },
 *   currentMid: { x: number, y: number },
 *   width: number,
 *   height: number,
 * }} input
 * @returns {{ scale: number, panX: number, panY: number }}
 */
export const pinchZoom = ({
  startDist,
  currentDist,
  startScale,
  startPan,
  startMid,
  currentMid,
  width,
  height,
}) => {
  if (startDist <= 0 || currentDist <= 0) {
    const clamped = clampPan({ panX: startPan.x, panY: startPan.y, scale: startScale, width, height })
    return { scale: startScale, ...clamped }
  }
  const scale = clampZoom(startScale * (currentDist / startDist))
  const ratio = scale / startScale
  const rawX = currentMid.x - (startMid.x - startPan.x) * ratio
  const rawY = currentMid.y - (startMid.y - startPan.y) * ratio
  const clamped = clampPan({ panX: rawX, panY: rawY, scale, width, height })
  return { scale, ...clamped }
}

/**
 * Whether CSS `touch-action` along the ancestor chain permits pinch zooming.
 * `<meta name="viewport" content="user-scalable=no">` is ignored.
 * @param {string[]} touchActions
 * @returns {boolean}
 */
export const allowsPinchZoom = (touchActions) => {
  for (const raw of touchActions) {
    const value = raw.trim().toLowerCase()
    if (!value || value === 'auto' || value === 'manipulation') continue
    if (value === 'none') return false
    const tokens = value.split(/\s+/)
    if (!tokens.includes('pinch-zoom')) return false
  }
  return true
}

/**
 * Evaluates whether a downward drag at the top of the root scroller drives pull-to-refresh
 * and whether releasing it should reload the preview.
 * @param {{
 *   dy: number,
 *   atTop: boolean,
 *   overscrollY: string,
 *   inNestedScroller: boolean,
 *   commenting?: boolean,
 *   hasDirtyField: boolean,
 * }} state
 * @returns {{ allowed: boolean, pull: number, triggered: boolean }}
 */
export const pullRefreshDecision = ({
  dy,
  atTop,
  overscrollY,
  inNestedScroller,
  commenting = false,
  hasDirtyField,
}) => {
  const ov = (overscrollY || '').trim().toLowerCase()
  const blockedByOverscroll = ov === 'contain' || ov === 'none'
  const allowed =
    dy > 0 && atTop && !blockedByOverscroll && !inNestedScroller && !commenting && !hasDirtyField
  if (!allowed) return { allowed: false, pull: 0, triggered: false }
  const pull = Math.min(110, Math.round(dy * 0.7))
  return {
    allowed: true,
    pull,
    triggered: dy >= PULL_REFRESH_THRESHOLD,
  }
}

/**
 * Whether two taps are close enough in time and space to count as a double tap.
 * @param {{ t: number, x: number, y: number } | null} previous
 * @param {{ t: number, x: number, y: number }} current
 * @returns {boolean}
 */
export const isDoubleTap = (previous, current) => {
  if (!previous) return false
  if (current.t - previous.t > DOUBLE_TAP_MS) return false
  return Math.hypot(current.x - previous.x, current.y - previous.y) <= DOUBLE_TAP_SLOP
}
