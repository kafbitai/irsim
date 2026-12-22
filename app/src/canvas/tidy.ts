import { arrange } from '../lib/layout-engine.mjs'

export type TidyMode = 'row' | 'column' | 'wrap' | 'grid'

export type TidyFrame = { name: string; x: number; y: number; width: number; height: number }

export type TidyOptions = {
  mode: TidyMode
  gap: number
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

/** The new top left of every frame, in reading order of the current positions, with `gap` between frames. */
export const tidy = (
  frames: TidyFrame[],
  origin: { x: number; y: number },
  options: TidyOptions,
): Map<string, { x: number; y: number }> =>
  arrange(readingOrder(frames), origin, {
    mode: options.mode,
    gap: options.gap,
    columns: options.columns,
    width: options.mode === 'wrap' ? (options.width ?? 0) : undefined,
  })
