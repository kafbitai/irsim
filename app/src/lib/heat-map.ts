/** The pixels of a rendered board, three bytes each: red, green, blue. */
export type Pixels = { data: Uint8Array; width: number; height: number }

/** `what` names the element that changed and `how` says what happened to it, when an element explains the pixels. */
export type HeatArea = { x: number; y: number; width: number; height: number; what?: string; how?: string }

export type HeatMap = {
  width: number
  height: number
  /** Column, row and level of each square that changed, one after the other. Level 1 to 4 is the share of its pixels that changed, in quarters. */
  cells: number[]
  /** The largest areas, from top to bottom. */
  areas: HeatArea[]
  /** How many more areas there are than `areas` holds. */
  more: number
  /** The share of all pixels that changed, from 0 to 1. */
  share: number
}

export const SQUARE = 16
/** A difference up to this in each color channel is not seen: smoothed text and rounding. */
const TOLERANCE = 12
/** Squares this far apart are one area, so the words of one line do not become an area each. */
const REACH = 2
const MOST_AREAS = 20
const PADDING = 4

type Square = { pixels: number; left: number; top: number; right: number; bottom: number }

/**
 * Where two renders of a board differ, in squares of 16 px. The renders are laid on each other at the
 * top left and never scaled. A pixel only one of them has counts as changed.
 */
export const heatMap = (before: Pixels, after: Pixels): HeatMap => {
  const width = Math.max(before.width, after.width)
  const height = Math.max(before.height, after.height)
  const columns = Math.ceil(width / SQUARE)
  const squares = new Map<number, Square>()
  let changed = 0
  for (let y = 0; y < height; y += 1) {
    const both = y < before.height && y < after.height
    for (let x = 0; x < width; x += 1) {
      if (both && x < before.width && x < after.width) {
        const a = (y * before.width + x) * 3
        const b = (y * after.width + x) * 3
        if (
          Math.abs(before.data[a]! - after.data[b]!) <= TOLERANCE &&
          Math.abs(before.data[a + 1]! - after.data[b + 1]!) <= TOLERANCE &&
          Math.abs(before.data[a + 2]! - after.data[b + 2]!) <= TOLERANCE
        ) {
          continue
        }
      }
      changed += 1
      const at = Math.floor(y / SQUARE) * columns + Math.floor(x / SQUARE)
      const square = squares.get(at)
      if (!square) squares.set(at, { pixels: 1, left: x, top: y, right: x, bottom: y })
      else {
        square.pixels += 1
        square.bottom = y
        if (x < square.left) square.left = x
        if (x > square.right) square.right = x
      }
    }
  }
  const cells: number[] = []
  for (const [at, { pixels }] of [...squares].sort(([a], [b]) => a - b)) {
    const column = at % columns
    const row = Math.floor(at / columns)
    // A square at the right or bottom edge can be smaller than 16 x 16.
    const size = Math.min(SQUARE, width - column * SQUARE) * Math.min(SQUARE, height - row * SQUARE)
    cells.push(column, row, Math.max(1, Math.ceil((pixels / size) * 4)))
  }
  const groups = groupsOf(squares, columns)
  const areas = [...groups]
    .sort((a, b) => b.pixels - a.pixels)
    .slice(0, MOST_AREAS)
    .map(({ left, top, right, bottom }) => {
      const x = Math.max(0, left - PADDING)
      const y = Math.max(0, top - PADDING)
      return { x, y, width: Math.min(width, right + 1 + PADDING) - x, height: Math.min(height, bottom + 1 + PADDING) - y }
    })
    .sort((a, b) => a.y - b.y || a.x - b.x)
  return { width, height, cells, areas, more: groups.length - areas.length, share: changed / (width * height) }
}

const groupsOf = (squares: ReadonlyMap<number, Square>, columns: number): Square[] => {
  const seen = new Set<number>()
  const groups: Square[] = []
  for (const [first, start] of squares) {
    if (seen.has(first)) continue
    seen.add(first)
    const group = { ...start, pixels: 0 }
    const waiting = [first]
    for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
      const square = squares.get(at)!
      group.pixels += square.pixels
      group.left = Math.min(group.left, square.left)
      group.top = Math.min(group.top, square.top)
      group.right = Math.max(group.right, square.right)
      group.bottom = Math.max(group.bottom, square.bottom)
      const column = at % columns
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -REACH; dx <= REACH; dx += 1) {
          const next = at + dy * columns + dx
          if (column + dx < 0 || column + dx >= columns || seen.has(next) || !squares.has(next)) continue
          seen.add(next)
          waiting.push(next)
        }
      }
    }
    groups.push(group)
  }
  return groups
}
