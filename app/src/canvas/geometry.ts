import type { Device, DeviceTurn } from '../lib/device-frame'
import type { CanvasSection, PageManifest } from './types'

export const MIN_SCALE = 0.01
export const MAX_SCALE = 2
export const TITLE_BAR = 48
/** Frame names and the labels of sub-sections are hidden below this scale. */
export const LABELS_MIN_SCALE = 0.05
export const PAGE_LABEL_ROOM = 160

export type View = { x: number; y: number; k: number }
export type Size = { width: number; height: number }
/** Screen pixels kept free around a rect. */
export type Insets = { top: number; bottom: number; side: number }
export type Rect = { x: number; y: number; width: number; height: number }

export type PlacedBoard = Rect & {
  name: string
  board?: string | undefined
  props?: Record<string, unknown> | undefined
  file?: string | undefined
  title: string
  hash: string
  interactive?: boolean
  fill?: boolean
  device?: Device
  deviceFlag?: Device
  turn?: DeviceTurn
  scroll?: number
  fileSize?: { width: number; height: number }
  section?: string | undefined
  unchanged?: boolean | undefined
  placed?: 'hand' | undefined
}
export type Layout = { boards: PlacedBoard[]; all: Rect }

export const clampScale = (k: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, k))

/**
 * The extents of `boards`. `all` reaches up over the page label and frame titles, out to a board moved below zero, and
 * over the stored areas of `sections`, which hold the names of clusters.
 */
export function layoutOf(boards: PlacedBoard[], sections: CanvasSection[] = []): Layout {
  let left = 0
  let right = 0
  let top = -(TITLE_BAR + PAGE_LABEL_ROOM)
  let bottom = 0
  for (const board of boards) {
    left = Math.min(left, board.x)
    right = Math.max(right, board.x + board.width)
    top = Math.min(top, board.y - TITLE_BAR - PAGE_LABEL_ROOM)
    bottom = Math.max(bottom, board.y + board.height)
  }
  if (boards.length > 0) {
    for (const { x, y, width, height } of sections) {
      if (x === undefined || y === undefined || width === undefined || height === undefined) continue
      left = Math.min(left, x)
      right = Math.max(right, x + width)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + height)
    }
  }
  return { boards, all: { x: left, y: top, width: right - left, height: bottom - top } }
}

/** Positions come from the manifest, already page-local. */
export function buildPageLayout(manifest: PageManifest): Layout {
  return layoutOf(
    manifest.boards.map(({ name, board, props, title, x, y, width, height, hash, interactive, fill, device, deviceFlag, turn, scroll, fileSize, section, unchanged, placed }) => ({
      name,
      ...(board === undefined ? {} : { board }),
      ...(props === undefined ? {} : { props }),
      title,
      hash,
      interactive,
      fill,
      x,
      y,
      width,
      height,
      ...(device === undefined ? {} : { device }),
      ...(deviceFlag === undefined ? {} : { deviceFlag }),
      ...(turn === undefined ? {} : { turn }),
      ...(scroll === undefined ? {} : { scroll }),
      ...(fileSize === undefined ? {} : { fileSize }),
      ...(section === undefined ? {} : { section }),
      ...(unchanged === undefined ? {} : { unchanged }),
      ...(placed === undefined ? {} : { placed }),
    })),
    manifest.sections,
  )
}

/**
 * The view that shows `rect` centred, with `padding` screen pixels around it. At the minimum zoom a
 * rect can still be larger than the viewport; it is then aligned to the start edge, not centred.
 */
export function fitRect(rect: Rect, size: Size, padding: number | Insets = 48): View {
  const inset =
    typeof padding === 'number' ? { top: padding, bottom: padding, side: padding } : padding
  const width = size.width - inset.side * 2
  const height = size.height - inset.top - inset.bottom
  const k = clampScale(
    Math.min(width / Math.max(rect.width, 1), height / Math.max(rect.height, 1)),
  )
  const align = (start: number, space: number, content: number) =>
    start + Math.max(0, (space - content) / 2)
  return {
    k,
    x: align(inset.side, width, rect.width * k) - rect.x * k,
    y: align(inset.top, height, rect.height * k) - rect.y * k,
  }
}

/** The view of an empty page, and of a page at 100% that starts at the top left. */
export const ORIGIN: View = { x: 0, y: 0, k: 1 }

/** The bars over the canvas: the toolbar at the top and the zoom controls at the bottom. The toolbar of a phone is 12 px taller. */
const PAGE_INSETS: Insets = { top: 100, bottom: 72, side: 48 }
const PHONE_PAGE_INSETS: Insets = { top: 112, bottom: 80, side: 24 }

/** The whole page, clear of the bars over the canvas. An empty page is shown at 100%. */
export const fitPage = ({ boards, all }: Layout, size: Size, phone: boolean): View =>
  boards.length === 0 ? ORIGIN : fitRect(all, size, phone ? PHONE_PAGE_INSETS : PAGE_INSETS)

const PAGE_VIEW_MARGIN = 24

/**
 * Whether the viewport shows every board. Once it does, a board has to leave by more than a margin,
 * so what depends on it does not flicker at the edge.
 */
export function pageInView(boards: Rect[], view: View, size: Size, before: boolean): boolean {
  const all = boundsOf(boards)
  if (!all || size.width === 0) return true
  const margin = (before ? PAGE_VIEW_MARGIN : 0) / view.k
  const world = visibleWorld(view, size)
  return (
    all.x >= world.x - margin &&
    all.y >= world.y - margin &&
    all.x + all.width <= world.x + world.width + margin &&
    all.y + all.height <= world.y + world.height + margin
  )
}

/** The screen height a frame name needs above the frame. */
export const NAME_HEIGHT = 20
/** At this room a name fits down to the smallest scale that shows names. */
export const MAX_NAME_ROOM = NAME_HEIGHT / LABELS_MIN_SCALE

/**
 * The free height above each board, in world units: up to the board or section above it, or to the
 * top edge of the section it is in. A name that needs more would cover them.
 */
export function nameRooms(
  boards: (Rect & { name: string })[],
  sections: Rect[],
): Map<string, number> {
  const rooms = new Map<string, number>()
  for (const board of boards) {
    let room = Infinity
    const beside = (other: Rect) =>
      other.x < board.x + board.width && other.x + other.width > board.x && other.y < board.y
    for (const other of boards) {
      if (other !== board && beside(other))
        room = Math.min(room, Math.max(0, board.y - other.y - other.height))
    }
    for (const section of sections) {
      if (!beside(section)) continue
      const bottom = section.y + section.height
      room = Math.min(room, board.y - (bottom <= board.y ? bottom : section.y))
    }
    rooms.set(board.name, room)
  }
  return rooms
}

/**
 * The view that centres `rect` on screen. It zooms in no further than actual size, or than the
 * current zoom `k` when that is larger, and zooms out only as far as `rect` needs to fit.
 */
export function focusRect(rect: Rect, size: Size, k: number, padding = 96): View {
  const fit = fitRect(rect, size, padding)
  const next = Math.min(fit.k, clampScale(Math.max(k, 1)))
  if (next === fit.k) return fit
  return {
    k: next,
    x: size.width / 2 - (rect.x + rect.width / 2) * next,
    y: size.height / 2 - (rect.y + rect.height / 2) * next,
  }
}

/** Screen pixels each edge of the viewport keeps free. */
export type Edges = { top: number; bottom: number; left: number; right: number }

/** The space the bars over the canvas take, and a drawer `drawer` px wide at the right of a tablet. */
export const revealEdges = (phone: boolean, drawer: number): Edges => {
  const { top, bottom, side } = phone ? PHONE_PAGE_INSETS : PAGE_INSETS
  return { top, bottom, left: side, right: side + drawer }
}

/** The smallest zoom at which the text of a board can be read. */
export const READABLE_SCALE = 0.5
const EDGE_SLACK = 1

/**
 * The view that shows `target`, a part of the board at `frame`, with the board around it. It is `view`
 * itself when the target shows at a readable zoom already. It keeps a readable zoom, and a smaller one becomes the
 * one that fits the width of the board, from `READABLE_SCALE` to actual size. An axis that shows the
 * whole board centres it; else the target is centred, and no space outside the board comes into view.
 * A target that is too large to read whole is shown from its start, or whole with `whole`.
 */
export function revealView({
  frame,
  target,
  view,
  size,
  edges,
  whole = false,
  rtl = false,
}: {
  frame: Rect
  target: Rect
  view: View
  size: Size
  edges: Edges
  whole?: boolean
  rtl?: boolean
}): View {
  const room = {
    width: Math.max(1, size.width - edges.left - edges.right),
    height: Math.max(1, size.height - edges.top - edges.bottom),
  }
  const fit = clampScale(
    Math.min(room.width / Math.max(target.width, 1), room.height / Math.max(target.height, 1)),
  )
  const floor = whole ? Math.min(READABLE_SCALE, fit) : READABLE_SCALE
  const wanted =
    view.k >= floor
      ? view.k
      : Math.min(1, Math.max(READABLE_SCALE, room.width / Math.max(frame.width, 1)))
  const k = Math.max(Math.min(wanted, fit), Math.min(floor, wanted))
  const axis = (
    current: number,
    from: number,
    space: number,
    target: [start: number, size: number],
    frame: [start: number, size: number],
    fromEnd: boolean,
  ) => {
    const length = target[1] * k
    const start = target[0] * k
    if (k === view.k) {
      const at = current + start
      const fits = length <= space + EDGE_SLACK
      const inside = at >= from - EDGE_SLACK && at + length <= from + space + EDGE_SLACK
      const fills = at <= from + EDGE_SLACK && at + length >= from + space - EDGE_SLACK
      if (fits ? inside : fills) return current
    }
    const frameLength = frame[1] * k
    const frameStart = frame[0] * k
    if (frameLength <= space) return from + (space - frameLength) / 2 - frameStart
    const ideal =
      length <= space
        ? from + (space - length) / 2 - start
        : fromEnd
          ? from + space - length - start
          : from - start
    return Math.max(from + space - frameLength - frameStart, Math.min(from - frameStart, ideal))
  }
  return {
    k,
    x: axis(view.x, edges.left, room.width, [target.x, target.width], [frame.x, frame.width], rtl),
    y: axis(view.y, edges.top, room.height, [target.y, target.height], [frame.y, frame.height], false),
  }
}

/** Zooms to `k` keeping the world point under the screen point `(px, py)` fixed. */
export function zoomAt(view: View, k: number, px: number, py: number): View {
  const next = clampScale(k)
  const ratio = next / view.k
  return { k: next, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }
}

export const zoomAtCenter = (view: View, k: number, size: Size): View =>
  zoomAt(view, k, size.width / 2, size.height / 2)

/** The world rectangle the viewport shows. */
export function visibleWorld(view: View, size: Size): Rect {
  return {
    x: -view.x / view.k,
    y: -view.y / view.k,
    width: size.width / view.k,
    height: size.height / view.k,
  }
}

export function intersects(a: Rect, b: Rect, margin = 0): boolean {
  return (
    a.x < b.x + b.width + margin &&
    a.x + a.width > b.x - margin &&
    a.y < b.y + b.height + margin &&
    a.y + a.height > b.y - margin
  )
}

/** The names of the boards `rect` touches, in board order. Boards that only share an edge are not touched. */
export function boardsInRect(rect: Rect, boards: (Rect & { name: string })[]): string[] {
  return boards.filter((board) => intersects(rect, board)).map((board) => board.name)
}

/** The smallest rectangle that holds every rect in `rects`, or `null` for none. */
export function boundsOf(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null
  const left = Math.min(...rects.map((rect) => rect.x))
  const top = Math.min(...rects.map((rect) => rect.y))
  const right = Math.max(...rects.map((rect) => rect.x + rect.width))
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** A board with the room its label takes above it. */
export const boardRegion = (board: Rect): Rect => ({
  x: board.x,
  y: board.y - TITLE_BAR,
  width: board.width,
  height: board.height + TITLE_BAR,
})

export const LABEL_MIN_WIDTH = 24

/** The `max-inline-size` of a frame label, as a share of its title wrapper, whose inline size is the frame's screen width (`--k` times its width). It falls to 0 once that screen width is under `LABEL_MIN_WIDTH`. */
export const labelMaxInline = (boardWidth: number): string =>
  `calc(100% * clamp(0, calc((var(--k, 1) * ${boardWidth} - ${LABEL_MIN_WIDTH - 1}) * 1000), 1))`
