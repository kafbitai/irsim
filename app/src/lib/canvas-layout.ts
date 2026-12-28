import { type Device, DEVICE_ERROR, type DeviceTurn, isDevice, isTurn } from './device-frame'
import { resolveCollisions } from './board-placement.mjs'
import {
  createSpace,
  drawnRect,
  isHandPlaced,
  layoutPage,
  overlaps,
  type Point,
  placeInSpace,
  type Rect,
  resolveLayout as resolvePositions,
  SECTION_PAD,
  sectionTree,
  shiftAreas,
} from './layout-engine.mjs'
import {
  areaProblem,
  colorProblem,
  type LayoutMode,
  layoutProblems,
  MAX_SECTION_DEPTH,
  parentProblem,
  type SectionColor,
  usableSection,
} from './section-rules.mjs'

export const MIN_BOARD_WIDTH = 240
export const MIN_BOARD_HEIGHT = 160
export { MAX_SECTION_DEPTH, SECTION_PAD, type SectionColor }

type CanvasBoardEntry = { name: string } & Record<string, unknown>
type CanvasPageEntry = { id: string; sections?: unknown[]; boards: CanvasBoardEntry[] } & Record<string, unknown>
export type CanvasFile = { pages: CanvasPageEntry[] } & Record<string, unknown>

export type RectInput = { x: unknown; y: unknown; width: unknown; height: unknown }
/** A board that `applyEdit` put clear of the others. `wanted` is where the edit put it and `from` where it was before, for a board the edit places. */
export type ClearedBoard = Point & { name: string; wanted?: Point; from?: Point }
/** `skipped` names the boards of the edit that are gone, for an edit with `existingOnly`. */
export type Placement = { canvas: CanvasFile; cleared?: ClearedBoard[]; skipped?: string[] } | { error: string; status: 400 | 404 }

/**
 * Returns a copy of `canvas` with the board's x, y, width and height replaced by `rect`, rounded to
 * integers. Nothing else changes, key order included. Fails with 400 for a non-finite number or a
 * size under 240 x 160, and with 404 for an unknown page or board. `canvas` is not mutated.
 */
export function placeBoard(
  canvas: CanvasFile,
  page: string,
  board: string,
  rect: RectInput,
): Placement {
  const { x, y, width, height } = rect
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return { error: 'x, y, width and height must be finite numbers', status: 400 }
  }
  const next = {
    x: Math.round(x as number),
    y: Math.round(y as number),
    width: Math.round(width as number),
    height: Math.round(height as number),
  }
  if (next.width < MIN_BOARD_WIDTH || next.height < MIN_BOARD_HEIGHT) {
    return {
      error: `a board is at least ${MIN_BOARD_WIDTH} wide and ${MIN_BOARD_HEIGHT} high`,
      status: 400,
    }
  }
  return applyEdit(canvas, page, { boards: [{ name: board, ...next }] })
}

export type BoardEdit = {
  name: string
  x?: number
  y?: number
  width?: number
  height?: number
  section?: string | null
  device?: Device | null
  turn?: DeviceTurn | null
  scroll?: number | null
  /** The mark to store: `"hand"`, or `null` for a computed position. Without it, an edit that changes x or y stores `"hand"`. */
  placed?: 'hand' | null
  /**
   * With `placed: null`: clear the mark only when the edit leaves the board at this position. Elsewhere another writer moved it.
   * With `placed: "hand"`: the whole position a person gave the board, as `handPlace` reads it.
   */
  placedAt?: { x: number; y: number }
}

/** Whether `edit`, which leaves its board at `x` and `y`, keeps the mark the board has instead of clearing it. */
export const keepsMark = ({ placed, placedAt }: BoardEdit, x: number, y: number): boolean =>
  placed === null &&
  placedAt != null &&
  (Math.round(placedAt.x) !== Math.round(x) || Math.round(placedAt.y) !== Math.round(y))

/**
 * `edit` with both axes of the position a person gave the board, when the board now has a computed one:
 * the layout may have moved the axis the edit does not hold. On a hand-placed board that axis is a person's, and stays.
 */
export const handPlace = (edit: BoardEdit, now: object): BoardEdit =>
  edit.placed === 'hand' && edit.placedAt && !isHandPlaced(now) ? { ...edit, x: edit.placedAt.x, y: edit.placedAt.y } : edit

/** Two boards that cover each other, with the width and height they share, frame titles included. */
export type CoveredPair = [name: string, other: string, width: number, height: number]

export type SectionLayout = {
  mode: LayoutMode
  gap?: number
  columns?: number
}

export type SectionEntry = {
  id: string
  title: string
  variantOf?: string
  /** The id of the section this one sits in. `null` in an edit takes it out of its parent. */
  parent?: string | null
  color?: SectionColor | null
  /** A stored area. Without it the section fits its boards. `null` clears a stored field. */
  x?: number | null
  y?: number | null
  width?: number | null
  height?: number | null
  layout?: SectionLayout | null
}
export type PageEdit = { title?: string; icon?: string | null }
export type CanvasEdit = {
  boards?: BoardEdit[]
  sections?: { set?: SectionEntry[]; remove?: string[] }
  /** Set on an undo or a redo: it covers no board except in these pairs, by no more than they already shared in the state it restores. */
  covers?: CoveredPair[]
  /** Set on an undo or a redo of an arrange: it skips the boards and sections that are gone and keeps the section titles, as `onlyExisting` says. */
  existingOnly?: boolean
}

/**
 * `edit` for what another writer left of `boards` and `sections`. With `existingOnly` it has no board or section that is
 * gone, and each section keeps the title it has now. When every board is gone the boards stay in it, so it fails and names one.
 */
export function onlyExisting(edit: CanvasEdit, boards: { name: string }[], sections: { id: string; title: string }[]): CanvasEdit {
  if (!edit.existingOnly) return edit
  const names = new Set(boards.map((board) => board.name))
  const kept = edit.boards?.filter((board) => names.has(board.name)) ?? []
  const titles = new Map(sections.map((section) => [section.id, section.title]))
  const set = edit.sections?.set?.flatMap((entry) => {
    const title = titles.get(entry.id)
    return title === undefined ? [] : [{ ...entry, title }]
  })
  return {
    ...edit,
    ...(kept.length > 0 ? { boards: kept } : {}),
    ...(edit.sections && set ? { sections: { ...edit.sections, set } } : {}),
  }
}

const withParent = (entry: SectionEntry, parent: string | null): SectionEntry => ({
  ...entry,
  parent,
})

/** Drops a `null` parent or color, which an edit uses to clear the field. */
const clean = (entry: SectionEntry): SectionEntry => {
  const { parent, color, x, y, width, height, layout, ...rest } = entry
  const stored = [x, y, width, height].every((value) => Number.isFinite(value))
  return {
    ...rest,
    ...(parent ? { parent } : {}),
    ...(layout
      ? {
          layout: {
            mode: layout.mode,
            ...(layout.gap !== undefined ? { gap: Math.round(layout.gap) } : {}),
            ...(layout.columns !== undefined ? { columns: Math.round(layout.columns) } : {}),
          },
        }
      : {}),
    ...(color && color !== 'gray' ? { color } : {}),
    ...(stored
      ? {
          x: Math.round(x as number),
          y: Math.round(y as number),
          width: Math.round(width as number),
          height: Math.round(height as number),
        }
      : {}),
  }
}

/** The first problem in `sections`: a bad color, area or layout, a missing parent, a cycle or more than 3 levels. */
export function validateSections(sections: SectionEntry[]): string | null {
  const byId = new Map(sections.map((entry) => [entry.id, entry]))
  for (const entry of sections) {
    const problem = colorProblem(entry) ?? areaProblem(entry) ?? layoutProblems(entry)[0] ?? parentProblem(entry, byId)
    if (problem) return problem.message
  }
  return null
}

const GEOMETRY = ['x', 'y', 'width', 'height'] as const

type PlacedRect = { name: string; x: number; y: number; width: number; height: number; section?: unknown }
type AreaSection = { id: string; parent?: string | null; x?: unknown; y?: unknown; width?: unknown; height?: unknown }

/** `resolveLayout` of the layout engine, which says what moves. */
export const resolveLayout = (
  boards: PlacedRect[],
  sections: AreaSection[],
  edited: Iterable<string>,
  before: PlacedRect[] = boards,
  regrouped: ReadonlySet<string> = new Set(),
): { boards: Map<string, { x: number; y: number }> } => ({
  boards: resolvePositions(boards, sections, edited, before, regrouped),
})

/** The x and y for the board `name` inside its section, as `placeInSpace` of the layout engine picks them. */
export function placeInSection(
  boards: PlacedRect[],
  sections: AreaSection[],
  name: string,
  before: PlacedRect[] = boards,
): { x: number; y: number } | null {
  const self = boards.find((board) => board.name === name)
  if (!self) return null
  const tree = sectionTree(sections)
  const sectionNow = new Map(boards.map((board) => [board.name, board.section]))
  const others = createSpace<PlacedRect>(tree, boards.filter((board) => board.name !== name))
  const was = createSpace<PlacedRect>(
    tree,
    before.filter((board) => board.name !== name).map((board) => ({ ...board, section: sectionNow.get(board.name) ?? board.section })),
  )
  return placeInSpace(others, was, self)
}

/**
 * The canvas that `next` becomes after `layoutPage` of the layout engine ran on what an agent wrote
 * to disk since `previous`. Returns `null` when nothing moves. Neither input is mutated.
 */
export function syncFromDisk(
  previous: CanvasFile,
  next: CanvasFile,
  links: [string, string][] = [],
): CanvasFile | null {
  const pages = next.pages.map((page) =>
    layoutPage(
      previous.pages.find((entry) => entry.id === page.id),
      page,
      links,
    ),
  )
  return pages.some((page, at) => page !== next.pages[at]) ? { ...next, pages } : null
}

const sharedSize = (a: Rect, b: Rect): [number, number] => [
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
]

/** The pairs of `boards` that cover each other, frame titles included, with a board of `names` first in each. */
export function coveredPairs(boards: (Rect & { name: string })[], names: ReadonlySet<string>): CoveredPair[] {
  const drawn = boards.map((board) => ({ name: board.name, rect: drawnRect(board) }))
  return drawn.flatMap((board, at) =>
    names.has(board.name)
      ? drawn.flatMap((other, index): CoveredPair[] =>
          index === at || (index < at && names.has(other.name)) || !overlaps(board.rect, other.rect)
            ? []
            : [[board.name, other.name, ...sharedSize(board.rect, other.rect)]],
        )
      : [],
  )
}

/**
 * `page` after an undo or a redo placed the boards `names`, without a board that newly covers another
 * one. A computed board joins its section again, as `layoutPage` places a new board, so in a grid that
 * was laid out again it gets its place there. A hand-placed board stays, and the computed boards under
 * it move away. When both are hand-placed, the one of the edit goes to the nearest free spot. A pair of
 * `covers` may stay as it was, but a board that moves away covers nothing. Boards the edit does not place
 * keep the overlaps they have.
 */
function clearCovered(page: CanvasPageEntry, names: ReadonlySet<string>, covers: CoveredPair[]): CanvasPageEntry {
  type Placed = CanvasBoardEntry & Rect
  const restored = new Map((page.boards as Placed[]).map((board) => [board.name, board]))
  const hasMoved = ({ name, x, y }: Placed) => x !== restored.get(name)?.x || y !== restored.get(name)?.y
  const sizes = (pairs: CoveredPair[]) =>
    new Map(pairs.flatMap(([a, b, ...size]) => [[`${a}\0${b}`, size], [`${b}\0${a}`, size]] as const))
  const known = sizes(covers)
  const others = sizes(coveredPairs([...restored.values()].filter((board) => !names.has(board.name)), new Set(restored.keys())))
  const covering = (boards: Placed[]) => {
    const moved = new Set(boards.filter(hasMoved).map((board) => board.name))
    const byName = new Map(boards.map((board) => [board.name, board]))
    const isHand = (name: string) => isHandPlaced(byName.get(name) ?? {})
    const isKnown = ([a, b, width, height]: CoveredPair) => {
      const isRestored = !moved.has(a) && !moved.has(b)
      const size = others.get(`${a}\0${b}`) ?? (isRestored ? known.get(`${a}\0${b}`) : undefined)
      return size !== undefined && width <= size[0] && height <= size[1]
    }
    return coveredPairs(boards, new Set([...names, ...moved]))
      .filter((pair) => !isKnown(pair))
      .map(([a, b]) => ({ first: a, loose: isHand(a) && !isHand(b) ? b : a }))
  }
  const pairs = covering(page.boards as Placed[])
  if (pairs.length === 0) return page
  const joining = new Set(pairs.map((pair) => pair.first))
  const laid = layoutPage({ ...page, boards: page.boards.filter((board) => !joining.has(board.name)) }, page)
  const boards = laid.boards as Placed[]
  const left = new Set(covering(boards).map((pair) => pair.loose))
  if (left.size === 0) return laid
  const spots = resolveCollisions(boards, boards.filter((board) => !left.has(board.name)).map((board) => board.name))
  return { ...laid, boards: boards.map((board) => ({ ...board, ...spots.get(board.name) })) }
}

/**
 * Returns a copy of `canvas` with the edit `given` applied to `page`: board geometry (rounded) and section
 * membership, and section upserts and removals. Sections are applied first, so a board can join a
 * section created by the same edit. Fails with 404 for an unknown page or board, and with 400 for a
 * non-finite number, a size under 240 x 160, or a section that does not exist. A color, area or layout
 * the page already has that breaks the section rules does not fail: an edit of a section removes it. `canvas` is not mutated.
 *
 * This is what a person does on the canvas, so it moves exactly the boards the edit names and nothing
 * else: a frame dropped on top of another stays there. Auto layout is an explicit action, the page's
 * Arrange or `tidy`. An agent's write to `canvas.json` is the other path, `syncFromDisk`, which does
 * push the frames the write crowds. An edit with `covers`, an undo or a redo, goes through `clearCovered`.
 */
export function applyEdit(canvas: CanvasFile, page: string, given: CanvasEdit): Placement {
  const target = canvas.pages.find((candidate) => candidate.id === page)
  if (!target) return { error: `no page named ${page}`, status: 404 }

  const edit = onlyExisting(given, target.boards, (target.sections ?? []) as SectionEntry[])
  const skipped = (given.boards ?? []).filter((item) => !edit.boards?.includes(item)).map((item) => item.name)
  let sections = ((target.sections ?? []) as SectionEntry[]).map(usableSection)
  const removed = new Set(edit.sections?.remove ?? [])
  for (const entry of edit.sections?.set ?? []) {
    if (typeof entry?.id !== 'string' || typeof entry.title !== 'string') {
      return { error: 'a section needs a string id and title', status: 400 }
    }
    const index = sections.findIndex((candidate) => candidate.id === entry.id)
    sections =
      index === -1
        ? [...sections, entry]
        : sections.map((candidate, at) => (at === index ? { ...candidate, ...entry } : candidate))
    removed.delete(entry.id)
  }
  let sectionsTouched = edit.sections !== undefined
  // Children of a removed section move up to its parent.
  const parentOf = new Map(sections.map((candidate) => [candidate.id, candidate.parent ?? null]))
  sections = sections
    .filter((candidate) => !removed.has(candidate.id))
    .map((candidate) => {
      let parent = candidate.parent ?? null
      while (parent !== null && removed.has(parent)) parent = parentOf.get(parent) ?? null
      return parent === (candidate.parent ?? null) ? candidate : withParent(candidate, parent)
    })
  const invalid = validateSections(sections)
  if (invalid) return { error: invalid, status: 400 }
  sections = sections.map(clean)
  const sectionIds = new Set(sections.map((candidate) => candidate.id))

  const edits = new Map<string, BoardEdit>()
  for (const item of edit.boards ?? []) {
    const board = target.boards.find((candidate) => candidate.name === item.name)
    if (!board) {
      return { error: `no board named ${item.name} on page ${page}`, status: 404 }
    }
    edits.set(item.name, { ...edits.get(item.name), ...handPlace(item, board) })
  }

  const boards: CanvasBoardEntry[] = []
  for (const board of target.boards) {
    let next: CanvasBoardEntry = board
    const item = edits.get(board.name)
    if (item) {
      const patch: Record<string, number> = {}
      for (const key of GEOMETRY) {
        const value = item[key]
        if (value === undefined) continue
        if (!Number.isFinite(value)) {
          return { error: `${key} of ${board.name} must be a finite number`, status: 400 }
        }
        patch[key] = Math.round(value)
      }
      if (item.placed !== undefined && item.placed !== null && item.placed !== 'hand') {
        return { error: `placed of ${board.name} must be hand or null`, status: 400 }
      }
      const { placed: _placed, ...unmarked } = board
      const byHand =
        item.placed === undefined
          ? (['x', 'y'] as const).some((key) => key in patch && patch[key] !== board[key])
          : item.placed === 'hand'
      const kept = keepsMark(item, patch.x ?? (board.x as number), patch.y ?? (board.y as number))
      next = {
        ...(item.placed === null && !kept ? (unmarked as CanvasBoardEntry) : board),
        ...patch,
        ...(byHand ? { placed: 'hand' } : {}),
      }
      // The minimum applies to a size the edit sets; moving a board that is already smaller (a
      // 48 px bar, say) is allowed and keeps its size.
      const sizing = 'width' in patch || 'height' in patch
      if (
        sizing &&
        ((next.width as number) < MIN_BOARD_WIDTH || (next.height as number) < MIN_BOARD_HEIGHT)
      ) {
        return {
          error: `a board is at least ${MIN_BOARD_WIDTH} wide and ${MIN_BOARD_HEIGHT} high`,
          status: 400,
        }
      }
      if (item.section === null) {
        const { section: _dropped, ...rest } = next
        next = rest as CanvasBoardEntry
      } else if (item.section !== undefined) {
        if (typeof item.section !== 'string' || !sectionIds.has(item.section)) {
          return { error: `no section named ${String(item.section)} on page ${page}`, status: 400 }
        }
        next = { ...next, section: item.section }
      }
      if (item.device === null) {
        const { device: _dropped, ...rest } = next
        next = rest as CanvasBoardEntry
      } else if (item.device !== undefined) {
        if (!isDevice(item.device)) {
          return { error: `device of ${board.name} ${DEVICE_ERROR}`, status: 400 }
        }
        next = { ...next, device: item.device }
      }
      if (item.turn === null) {
        const { turn: _dropped, ...rest } = next
        next = rest as CanvasBoardEntry
      } else if (item.turn !== undefined) {
        if (!isTurn(item.turn)) {
          return { error: `turn of ${board.name} must be landscape or null`, status: 400 }
        }
        next = { ...next, turn: item.turn }
      }
      if (item.scroll === null || item.scroll === 0) {
        const { scroll: _dropped, ...rest } = next
        next = rest as CanvasBoardEntry
      } else if (item.scroll !== undefined) {
        if (typeof item.scroll !== 'number' || !Number.isFinite(item.scroll) || item.scroll < 0) {
          return { error: `scroll of ${board.name} must be a non-negative number or null`, status: 400 }
        }
        next = { ...next, scroll: Math.round(item.scroll) }
      }
    }
    if (typeof next.section === 'string' && removed.has(next.section)) {
      const { section: _dropped, ...rest } = next
      next = rest as CanvasBoardEntry
    }
    boards.push(next)
  }

  const original = sections
  sections = shiftAreas(
    sections,
    target.boards as PlacedRect[],
    boards as PlacedRect[],
    new Set((edit.sections?.set ?? []).map((entry) => entry.id)),
  )
  if (sections !== original) sectionsTouched = true

  const edited: CanvasPageEntry = sectionsTouched
    ? { ...target, sections, boards }
    : { ...target, boards }
  const placed = [...edits.values()].filter((item) => GEOMETRY.some((key) => item[key] !== undefined))
  const nextPage = edit.covers ? clearCovered(edited, new Set(placed.map((item) => item.name)), edit.covers) : edited
  const cleared = nextPage.boards.flatMap((board, at): ClearedBoard[] => {
    const pointOf = (entry: CanvasBoardEntry | undefined) => ({ x: entry?.x as number, y: entry?.y as number })
    const [to, wanted] = [pointOf(board), pointOf(boards[at])]
    if (to.x === wanted.x && to.y === wanted.y) return []
    return [{ name: board.name, ...to, ...(edits.has(board.name) ? { wanted, from: pointOf(target.boards[at]) } : {}) }]
  })
  return {
    ...(cleared.length > 0 ? { cleared } : {}),
    ...(skipped.length > 0 ? { skipped } : {}),
    canvas: {
      ...canvas,
      pages: canvas.pages.map((entry) => (entry === target ? nextPage : entry)),
    },
  }
}

export const MAX_PAGE_TITLE = 120

/**
 * Returns a copy of `canvas` with the page's title and icon edited. A `null` icon removes it. Fails
 * with 404 for an unknown page and 400 for an empty or long title or an icon `isIcon` rejects.
 */
export function editPage(
  canvas: CanvasFile,
  page: string,
  edit: { title?: unknown; icon?: unknown },
  isIcon: (name: string) => boolean,
): Placement {
  const target = canvas.pages.find((candidate) => candidate.id === page)
  if (!target) return { error: `no page named ${page}`, status: 404 }
  const next: CanvasPageEntry = { ...target }
  if (edit.title !== undefined) {
    if (typeof edit.title !== 'string' || edit.title.trim() === '') {
      return { error: 'title must be a non-empty string', status: 400 }
    }
    const title = edit.title.trim()
    if (title.length > MAX_PAGE_TITLE) {
      return { error: `title is at most ${MAX_PAGE_TITLE} characters`, status: 400 }
    }
    next.title = title
  }
  if (edit.icon === null) {
    delete next.icon
  } else if (edit.icon !== undefined) {
    if (typeof edit.icon !== 'string' || !isIcon(edit.icon)) {
      return { error: 'unknown icon', status: 400 }
    }
    next.icon = edit.icon
  }
  return {
    canvas: { ...canvas, pages: canvas.pages.map((entry) => (entry === target ? next : entry)) },
  }
}
