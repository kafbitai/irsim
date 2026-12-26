// @ts-check
/** Where the drawn part of a component board is, for the previews of the design system page. */

/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */

const COVERS = 0.95
const MEDIA = 'img, svg, canvas, video, input, button, select, textarea'
const CLEAR = /^(?:transparent|rgba\(\d+, \d+, \d+, 0\))$/

/**
 * @param {Rect} rect
 * @param {{ width: number, height: number }} frame
 */
export const covers = (rect, frame) =>
  rect.width >= frame.width * COVERS && rect.height >= frame.height * COVERS

/**
 * @param {Rect[]} rects
 * @returns {Rect | null}
 */
export const unionOf = (rects) => {
  if (rects.length === 0) return null
  const x = Math.min(...rects.map((rect) => rect.x))
  const y = Math.min(...rects.map((rect) => rect.y))
  return {
    x,
    y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
  }
}

/**
 * The drawn part of the board without the page around it, and the page color.
 * @returns {{ content: Rect, background: string }}
 */
export const measureBoard = () => {
  const frame = { width: innerWidth, height: innerHeight }
  /** @type {Rect[]} */
  const rects = []
  let background = '#fff'
  for (const element of document.body.querySelectorAll('*')) {
    const { x, y, width, height } = element.getBoundingClientRect()
    if (width <= 0 || height <= 0) continue
    const style = getComputedStyle(element)
    if (style.visibility === 'hidden') continue
    const filled = !CLEAR.test(style.backgroundColor)
    if (covers({ x, y, width, height }, frame)) {
      if (filled) background = style.backgroundColor
      continue
    }
    const text = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim())
    const drawn =
      filled ||
      text ||
      element.matches(MEDIA) ||
      style.backgroundImage !== 'none' ||
      style.boxShadow !== 'none' ||
      ['top', 'right', 'bottom', 'left'].some(
        (side) => Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0,
      )
    if (drawn) rects.push({ x, y, width, height })
  }
  return { content: unionOf(rects) ?? { x: 0, y: 0, ...frame }, background }
}
