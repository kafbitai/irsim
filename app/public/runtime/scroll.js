// @ts-check

/**
 * @typedef {object} Scroller
 * @property {number} scrollTop
 * @property {number} scrollLeft
 * @property {number} scrollHeight
 * @property {number} scrollWidth
 * @property {number} clientHeight
 * @property {number} clientWidth
 * @property {Scroller | null} parentElement
 */

/** @typedef {{ overflowX: string, overflowY: string, direction: string }} ScrollStyle */

const SCROLLS = /^(auto|scroll|overlay)$/

/**
 * Whether one axis can still move by the sign of `delta`. In RTL, `scrollLeft` runs from 0 down to
 * `-(size - client)`.
 *
 * @param {number} position
 * @param {number} size
 * @param {number} client
 * @param {number} delta
 * @param {boolean} rtl
 * @returns {boolean}
 */
export const hasRoom = (position, size, client, delta, rtl) => {
  const max = size - client
  if (max < 1 || delta === 0) return false
  if (rtl) return delta > 0 ? position < -0.5 : position > -max + 0.5
  return delta > 0 ? position < max - 0.5 : position > 0.5
}

/**
 * Picks the main vertical scroller of a board: the document's scrolling element when it has room;
 * otherwise the largest element with vertical scroll that covers at least 60% of the screen.
 *
 * @typedef {Scroller & { getBoundingClientRect: () => { left: number, top: number, right: number, bottom: number } }} MeasuredScroller
 * @param {MeasuredScroller | null} root
 * @param {Iterable<MeasuredScroller>} candidates
 * @param {number} screenWidth
 * @param {number} screenHeight
 * @param {(node: Scroller) => { overflowY: string }} styleOf
 * @returns {MeasuredScroller | null}
 */
export const pickScroller = (root, candidates, screenWidth, screenHeight, styleOf) => {
  const rootOverflow = root ? styleOf(root).overflowY : 'hidden'
  if (root && rootOverflow !== 'hidden' && rootOverflow !== 'clip' && root.scrollHeight - root.clientHeight >= 1) {
    return root
  }
  const minArea = screenWidth * screenHeight * 0.6
  if (minArea <= 0) return root
  /** @type {MeasuredScroller | null} */
  let best = null
  let bestArea = 0
  for (const node of candidates) {
    if (node === root) continue
    if (node.scrollHeight - node.clientHeight < 1) continue
    if (!SCROLLS.test(styleOf(node).overflowY)) continue
    const rect = node.getBoundingClientRect()
    const visibleW = Math.max(0, Math.min(rect.right, screenWidth) - Math.max(rect.left, 0))
    const visibleH = Math.max(0, Math.min(rect.bottom, screenHeight) - Math.max(rect.top, 0))
    const area = visibleW * visibleH
    if (area >= minArea && area > bestArea) {
      best = node
      bestArea = area
    }
  }
  return best ?? root
}

/**
 * Reads `{ top, length, screen }` from a scroller, clamped to non-negative integers.
 *
 * @param {Pick<Scroller, 'scrollTop' | 'scrollHeight' | 'clientHeight'> | null} scroller
 * @param {number} fallbackScreen
 * @returns {{ top: number, length: number, screen: number }}
 */
export const scrollStateOf = (scroller, fallbackScreen) => {
  const screen = Math.max(0, Math.round(scroller ? scroller.clientHeight || fallbackScreen : fallbackScreen))
  if (!scroller) return { top: 0, length: screen, screen }
  const top = Math.max(0, Math.round(scroller.scrollTop))
  const length = Math.max(screen, Math.round(scroller.scrollHeight))
  return { top, length, screen }
}

/**
 * Whether a wheel at `target` scrolls `target`, one of its ancestors, or the page (`root`, the
 * document's scrolling element). Only the dominant axis of the wheel counts.
 *
 * @param {Scroller | null} target
 * @param {Scroller} root
 * @param {number} dx
 * @param {number} dy
 * @param {(node: Scroller) => ScrollStyle} styleOf
 * @returns {boolean}
 */
export const wheelScrolls = (target, root, dx, dy, styleOf) => {
  const vertical = Math.abs(dy) >= Math.abs(dx)
  const delta = vertical ? dy : dx
  for (let node = target; node; node = node.parentElement) {
    const style = styleOf(node)
    const overflow = vertical ? style.overflowY : style.overflowX
    if (node === root ? overflow === 'hidden' : !SCROLLS.test(overflow)) continue
    const room = vertical
      ? hasRoom(node.scrollTop, node.scrollHeight, node.clientHeight, delta, false)
      : hasRoom(node.scrollLeft, node.scrollWidth, node.clientWidth, delta, style.direction === 'rtl')
    if (room) return true
  }
  return false
}
