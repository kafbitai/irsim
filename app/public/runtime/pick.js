// @ts-check
/**
 * Comment mode inside a frame: outline the stamped element under the pointer and report a click on
 * it to the parent. Stamps come from `stampLines` in stamp.js.
 */

import { placeOf, textOf } from './anchor.js'

const BASE = 'position:fixed;pointer-events:none;z-index:2147483647;outline-offset:0'
const FALLBACK_PICK = '#14161a'
const SWALLOWED = ['pointerdown', 'mousedown', 'mouseup']
const HOVER = [
  'mouseover',
  'mouseout',
  'mouseenter',
  'mouseleave',
  'pointerover',
  'pointerout',
  'pointerenter',
  'pointerleave',
]
const MAX_PATH = 4

/**
 * @param {EventTarget | null} target
 * @returns {Element | null}
 */
const stampedAt = (target) => (target instanceof Element ? target.closest('[data-irsim-at]') : null)

/**
 * @param {Element} el
 * @returns {boolean}
 */
const isOverlay = (el) => el.localName === 'canvas' || el.getAttribute('aria-hidden') === 'true'

/**
 * @param {DOMRect} box
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
const containsPoint = (box, x, y) =>
  box.width > 0 &&
  box.height > 0 &&
  x >= box.left &&
  x <= box.left + box.width &&
  y >= box.top &&
  y <= box.top + box.height

/**
 * When a runtime-injected overlay (for example a `<canvas>` effect) covers stamped elements,
 * look through it via `elementsFromPoint` first, and if it sits over a `visibility: hidden`
 * stamped sibling it replaced, pick the deepest hidden element under the pointer.
 *
 * @param {Event} event
 * @returns {Element | null}
 */
const targetAt = (event) => {
  const target = event.target
  if (!(target instanceof Element)) return null
  if (target.hasAttribute('data-irsim-at')) return target
  const fallback = stampedAt(target)
  const { clientX, clientY } = /** @type {MouseEvent} */ (event)
  if (typeof clientX !== 'number' || typeof clientY !== 'number') return fallback
  if (typeof document.elementsFromPoint === 'function') {
    for (const node of document.elementsFromPoint(clientX, clientY)) {
      if (node === target) continue
      if (node === fallback) break
      if (node.hasAttribute('data-irsim-at') && (!fallback || fallback.contains(node))) return node
    }
  }
  const parent = target.parentElement
  if (
    parent &&
    isOverlay(target) &&
    typeof getComputedStyle === 'function' &&
    getComputedStyle(parent).visibility !== 'hidden'
  ) {
    /** @type {Element | null} */
    let best = null
    for (const candidate of parent.querySelectorAll('[data-irsim-at]')) {
      if (candidate === target || (fallback && !fallback.contains(candidate))) continue
      if (getComputedStyle(candidate).visibility !== 'hidden') continue
      if (!containsPoint(candidate.getBoundingClientRect(), clientX, clientY)) continue
      if (!best || best.contains(candidate)) best = candidate
    }
    if (best) return best
  }
  return fallback
}

/**
 * @param {Element} element
 * @returns {string}
 */
const pathOf = (element) => {
  /** @type {string[]} */
  const steps = []
  for (
    let node = /** @type {Element | null} */ (element);
    node && steps.length < MAX_PATH;
    node = node.parentElement
  ) {
    const tag = node.localName
    if (tag === 'body' || tag === 'html' || tag === 'board' || tag === 'x-dc') break
    const first = node.classList[0]
    steps.unshift(first ? `${tag}.${first}` : tag)
  }
  return steps.join(' > ')
}

/** @typedef {{ x: number, y: number }} Offset */

/**
 * `scroll` is how far the main scroller of the board is scrolled, and `rect` is in the coordinates of
 * its whole content.
 *
 * @param {Element} element
 * @param {Offset} scroll
 * @returns {{ file: string, line: number, element: { tag: string, path: string, text: string }, rect: { x: number, y: number, width: number, height: number }, scroll: Offset }}
 */
const detailsOf = (element, scroll) => {
  const box = element.getBoundingClientRect()
  return {
    ...placeOf(element),
    element: { tag: element.localName, path: pathOf(element), text: textOf(element) },
    rect: {
      x: Math.round(box.x + scroll.x),
      y: Math.round(box.y + scroll.y),
      width: Math.round(box.width),
      height: Math.round(box.height),
    },
    scroll: { x: Math.round(scroll.x), y: Math.round(scroll.y) },
  }
}

/**
 * @param {(type: string, details?: unknown) => void} post
 * @param {() => Offset} scrolled
 * @returns {{ setOn: (on: boolean) => void, setLook: (look: { scale?: unknown, color?: unknown }) => void }}
 */
export const createPicker = (post, scrolled) => {
  // The canvas's own `--pick`, so the hover outline matches the box around a picked element.
  let color = FALLBACK_PICK
  // Reads as 2 screen pixels: the canvas scales the frame, and draws the picked box outside it.
  let lineWidth = 2
  /** @type {HTMLDivElement | null} */
  let outline = null
  /** @type {HTMLStyleElement | null} */
  let cursor = null
  /** @type {Element | null} */
  let hovered = null

  /** @param {Element | null} element */
  const showOutline = (element) => {
    hovered = element
    if (!outline) return
    if (!element) {
      outline.style.display = 'none'
      return
    }
    const box = element.getBoundingClientRect()
    const css = (/** @type {number} */ left, /** @type {number} */ top) =>
      `${BASE};outline:${lineWidth}px solid ${color};left:${left}px;top:${top}px;width:${box.width}px;height:${box.height}px`
    // A fixed box is placed inside the viewport's scrollbars, getBoundingClientRect outside them: an
    // RTL page has its scrollbar on the left, so read the real origin back and subtract it. A
    // scrollbar can appear without a resize, so the origin is measured on every show.
    outline.style.cssText = css(0, 0)
    const origin = outline.getBoundingClientRect()
    outline.style.cssText = css(box.left - origin.left, box.top - origin.top)
  }

  /** @param {Event} event */
  const onMove = (event) => {
    const next = targetAt(event)
    if (next !== hovered) showOutline(next)
  }

  /** @param {Event} event */
  const onClick = (event) => {
    event.preventDefault()
    event.stopPropagation()
    const element = targetAt(event)
    if (element) post('pick', detailsOf(element, scrolled()))
  }

  /** @param {Event} event */
  const swallow = (event) => {
    event.preventDefault()
    event.stopPropagation()
  }

  /** @param {Event} event */
  const stop = (event) => {
    // The pointer comes in from the canvas, which may have another scale or theme by now.
    if (event.type === 'mouseover' && !(/** @type {MouseEvent} */ (event).relatedTarget)) post('pick-enter')
    event.stopPropagation()
  }

  const refresh = () => showOutline(hovered)

  /** @param {boolean} on */
  const setOn = (on) => {
    const action = on ? 'addEventListener' : 'removeEventListener'
    document[action]('mousemove', onMove, true)
    document[action]('click', onClick, true)
    for (const type of SWALLOWED) document[action](type, swallow, true)
    for (const type of HOVER) document[action](type, stop, true)
    window[action]('scroll', refresh, true)
    window[action]('resize', refresh)
    if (on && !outline) {
      outline = document.createElement('div')
      outline.style.cssText = `${BASE};display:none`
      cursor = document.createElement('style')
      cursor.textContent = '*{cursor:crosshair!important}'
      document.documentElement.append(outline, cursor)
    }
    if (!on) {
      outline?.remove()
      cursor?.remove()
      outline = null
      cursor = null
      hovered = null
    }
  }

  /** @param {{ scale?: unknown, color?: unknown }} look */
  const setLook = (look) => {
    if (typeof look.scale === 'number' && look.scale > 0) lineWidth = 2 / look.scale
    color = typeof look.color === 'string' && look.color !== '' ? look.color : FALLBACK_PICK
    refresh()
  }

  return { setOn, setLook }
}
