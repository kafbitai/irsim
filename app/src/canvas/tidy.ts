import { arrangeAround } from '../lib/layout-engine.mjs'
import { type Rect, TITLE_BAR } from './geometry'

export type TidyMode = 'row' | 'column' | 'wrap' | 'grid'

export type TidyFrame = { name: string; x: number; y: number; width: number; height: number }

export type TidyOptions = {
  mode: TidyMode
  /** Without it, the default gap of the layout engine. */
  gap?: number | undefined
  width?: number
  columns?: number
  rows?: number
}

const ROW_TOLERANCE = 16

const readingOrder = (frames: TidyFrame[]): TidyFrame[] => {
  const byTop = [...frames].sort((a, b) => a.y - b.y || a.x - b.x)
  const lines: TidyFrame[][] = []
  let lineTop = 0
  for (const frame of byTop) {
    const line = lines[lines.length - 1]
    if (line && frame.y - lineTop <= ROW_TOLERANCE) line.push(frame)
    else {
      lines.push([frame])
      lineTop = frame.y
    }
  }
  return lines.flatMap((line) => line.sort((a, b) => a.x - b.x))
}

/**
 * The new top left of every frame, in reading order of the current positions, with `gap` between
 * frames and around the rects of `fixed`, which stay.
 */
export const tidy = (
  frames: TidyFrame[],
  origin: { x: number; y: number },
  options: TidyOptions,
  fixed: Rect[] = [],
): Map<string, { x: number; y: number }> =>
  arrangeAround(
    readingOrder(frames),
    origin,
    {
      mode: options.mode,
      gap: options.gap,
      columns: options.columns,
      width: options.mode === 'wrap' ? (options.width ?? 0) : undefined,
    },
    fixed,
  )

/** The members that `tidy` moves, with their new x and y. Each member and fixed rect counts with a frame title. */
export const tidyMembers = <T extends TidyFrame>(
  members: T[],
  origin: { x: number; y: number },
  options: TidyOptions,
  fixed: Rect[] = [],
): { member: T; x: number; y: number }[] => {
  const titled = <R extends Rect>(rect: R): R => ({ ...rect, height: rect.height + TITLE_BAR })
  const positions = tidy(members.map(titled), origin, options, fixed.map(titled))
  return members.flatMap((member) => {
    const to = positions.get(member.name)
    return to && (to.x !== member.x || to.y !== member.y) ? [{ member, ...to }] : []
  })
}
