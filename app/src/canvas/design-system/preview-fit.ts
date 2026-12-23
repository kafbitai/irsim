export type Rect = { x: number; y: number; width: number; height: number }
export type Fit = { scale: number; x: number; y: number }

const COVERS = 0.95
const MEDIA = 'img, svg, canvas, video, input, button, select, textarea'
const CLEAR = /^(?:transparent|rgba\(\d+, \d+, \d+, 0\))$/

export const covers = (rect: Rect, frame: { width: number; height: number }): boolean =>
  rect.width >= frame.width * COVERS && rect.height >= frame.height * COVERS

export const unionOf = (rects: Rect[]): Rect | null => {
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

/** Places `content` in the middle of `box`, at its own size or smaller. */
export const fitTo = (content: Rect, box: { width: number; height: number }): Fit => {
  const scale = Math.min(1, box.width / content.width, box.height / content.height)
  return {
    scale,
    x: (box.width - content.width * scale) / 2 - content.x * scale,
    y: (box.height - content.height * scale) / 2 - content.y * scale,
  }
}

/** Where the drawn part of a component board is, without the page around it, and the page color. */
export const measureBoard = (view: Window): { content: Rect; background: string } => {
  const frame = { width: view.innerWidth, height: view.innerHeight }
  const rects: Rect[] = []
  let background = '#fff'
  for (const element of view.document.body.querySelectorAll('*')) {
    const { x, y, width, height } = element.getBoundingClientRect()
    if (width <= 0 || height <= 0) continue
    const style = view.getComputedStyle(element)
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
