export type Rect = { x: number; y: number; width: number; height: number }
export type Fit = { scale: number; x: number; y: number }

/** Places `content` in the middle of `box`, at its own size or smaller. */
export const fitTo = (content: Rect, box: { width: number; height: number }): Fit => {
  const scale = Math.min(1, box.width / content.width, box.height / content.height)
  return {
    scale,
    x: (box.width - content.width * scale) / 2 - content.x * scale,
    y: (box.height - content.height * scale) / 2 - content.y * scale,
  }
}

const isRect = (value: unknown): value is Rect =>
  typeof value === 'object' &&
  value !== null &&
  ['x', 'y', 'width', 'height'].every((side) => Number.isFinite((value as Record<string, unknown>)[side]))

/** The answer of `public/runtime/measure.js`: where the drawn part of a component board is, and the page color. */
export const measuredOf = (details: unknown): { content: Rect; background: string } | null => {
  if (typeof details !== 'object' || details === null) return null
  const { content, background } = details as Record<string, unknown>
  return isRect(content) && typeof background === 'string' ? { content, background } : null
}
