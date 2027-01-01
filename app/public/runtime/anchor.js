// @ts-check
/** Finds the element a comment was made on and works out the scrolls that bring it into view. */

/** @typedef {{ x: number, y: number, width: number, height: number }} Box */
/** @typedef {{ file: string, line: number, tag: string, text: string }} Anchor */
/** @typedef {{ node: Element, left: number, top: number }} Scroll */

const SCROLLS = /^(auto|scroll|overlay)$/
const MAX_TEXT = 80

/**
 * The source place a stamped element came from, as a comment stores it.
 *
 * @param {Element} element
 * @returns {{ file: string, line: number }}
 */
export const placeOf = (element) => {
  const stamp = element.getAttribute('data-irsim-at') ?? ''
  const cut = stamp.lastIndexOf(':')
  const name = stamp.slice(0, cut)
  const files = /** @type {Record<string, string> | undefined} */ (/** @type {any} */ (window).__CANVAS_ENV__?.files)
  return { file: `design/${files?.[name] ?? `${name}.html`}`, line: Number(stamp.slice(cut + 1)) }
}

/**
 * @param {Element} element
 * @returns {string}
 */
export const textOf = (element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)

/**
 * The drawn element of a comment, or null when the board no longer draws it. The line and the text
 * agree first, then the text alone (an edit moved the line), then the line alone (an edit changed the
 * text). Of several, as in a list, the one nearest to `near` is taken.
 *
 * @param {Iterable<Element>} stamped
 * @param {Anchor} anchor
 * @param {{ x: number, y: number } | null} near
 * @returns {Element | null}
 */
export const findAnchor = (stamped, anchor, near) => {
  let best = null
  let bestRank = 0
  let bestDistance = Infinity
  for (const element of stamped) {
    if (element.localName !== anchor.tag) continue
    const place = placeOf(element)
    if (place.file !== anchor.file) continue
    const sameLine = place.line === anchor.line
    const sameText = textOf(element) === anchor.text
    const rank = sameLine && sameText ? 3 : sameText && anchor.text !== '' ? 2 : sameLine ? 1 : 0
    if (rank === 0 || rank < bestRank || element.getClientRects().length === 0) continue
    const box = element.getBoundingClientRect()
    const distance = near ? Math.hypot(box.x - near.x, box.y - near.y) : 0
    if (rank === bestRank && distance >= bestDistance) continue
    best = element
    bestRank = rank
    bestDistance = distance
  }
  return best
}

/**
 * How far one axis scrolls to show `start`..`start + size` in `from`..`from + room`: 0 when it shows
 * already, the middle when it fits, else its near edge. The result stays in `min`..`max`.
 *
 * @param {number} start
 * @param {number} size
 * @param {number} from
 * @param {number} room
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export const shiftFor = (start, size, from, room, min, max) => {
  const end = start + size
  const to = from + room
  const shown = size <= room ? start >= from - 1 && end <= to + 1 : start <= from + 1 && end >= to - 1
  if (shown) return 0
  const wanted = size <= room ? start + size / 2 - (from + room / 2) : start - from
  return Math.max(min, Math.min(max, wanted))
}

/**
 * The scrolls that bring `box` into view, from its closest scroller out to the page, and where the box
 * is after them. `from` is the element of the box, or null for a box of the main scroller. The
 * caller scrolls: `Element.scrollIntoView` could also move the canvas around the frame.
 *
 * @param {Box} box
 * @param {Element | null} from
 * @param {Element | null} main
 * @returns {{ box: Box, scrolls: Scroll[] }}
 */
export const planReveal = (box, from, main) => {
  const root = document.scrollingElement
  const moved = { x: box.x, y: box.y, width: box.width, height: box.height }
  /** @type {Scroll[]} */
  const scrolls = []
  /**
   * @param {Element} node
   * @param {Box} clip
   * @param {boolean} across
   * @param {boolean} down
   */
  const add = (node, clip, across, down) => {
    const spanX = Math.max(0, node.scrollWidth - node.clientWidth)
    const spanY = Math.max(0, node.scrollHeight - node.clientHeight)
    const rtl = getComputedStyle(node).direction === 'rtl'
    const [minX, maxX] = rtl ? [-spanX, 0] : [0, spanX]
    const left = across
      ? shiftFor(moved.x, moved.width, clip.x, clip.width, minX - node.scrollLeft, maxX - node.scrollLeft)
      : 0
    const top = down
      ? shiftFor(moved.y, moved.height, clip.y, clip.height, -node.scrollTop, spanY - node.scrollTop)
      : 0
    if (left === 0 && top === 0) return
    moved.x -= left
    moved.y -= top
    scrolls.push({ node, left: node.scrollLeft + left, top: node.scrollTop + top })
  }
  const page = getComputedStyle(document.documentElement)
  // The overflow of the body is the overflow of the page while the html element has none.
  const bodyIsPage = page.overflowX === 'visible' && page.overflowY === 'visible'
  let fixed = from !== null && getComputedStyle(from).position === 'fixed'
  for (let node = from ? from.parentElement : main; node && !fixed; node = node.parentElement) {
    if (node === root || node === document.documentElement) break
    const style = getComputedStyle(node)
    const across = SCROLLS.test(style.overflowX)
    const down = SCROLLS.test(style.overflowY)
    if ((across || down) && !(node === document.body && bodyIsPage)) {
      const outer = node.getBoundingClientRect()
      const clip = {
        // The scrolls planned so far are inside `node`, so its own place has not changed.
        x: outer.x + node.clientLeft,
        y: outer.y + node.clientTop,
        width: node.clientWidth,
        height: node.clientHeight,
      }
      add(node, clip, across, down)
    }
    fixed = style.position === 'fixed'
  }
  if (root && !fixed) {
    const locked = bodyIsPage ? getComputedStyle(document.body) : page
    const free = (/** @type {string} */ overflow) => overflow !== 'hidden' && overflow !== 'clip'
    const clip = { x: 0, y: 0, width: root.clientWidth, height: root.clientHeight }
    add(root, clip, free(locked.overflowX), free(locked.overflowY))
  }
  return { box: moved, scrolls }
}
