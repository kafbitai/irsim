import { type CanvasEdit, coveredPairs, handPlace, keepsMark } from '../lib/canvas-layout'
import { type Place, placeOf } from './frame-edit'
import type { Rect } from './geometry'
import type { CanvasSection } from './types'

/** A rect the user set, with its mark. `savedAt` is `performance.now()` when the server confirmed it. */
export type LocalRect = Place & { savedAt?: number }

const GEOMETRY = ['x', 'y', 'width', 'height'] as const

type Served = Rect & { name: string; section?: string | undefined }

/** Changes when the server's sections, the set of boards or a board's section changes. A move or resize does not change it. */
export const sectionsKey = (sections: CanvasSection[], boards: Served[]): string =>
  JSON.stringify([sections, boards.map((board) => [board.name, board.section ?? null])])

/** `placed` with the geometry and marks of `edits`. A board without a local rect starts from `boards`. */
export function applyPlaces(
  placed: Record<string, LocalRect>,
  edits: CanvasEdit['boards'] = [],
  boards: (Place & { name: string })[],
): Record<string, LocalRect> {
  const next = { ...placed }
  for (const edit of edits) {
    if (GEOMETRY.every((key) => edit[key] === undefined)) continue
    const from = placed[edit.name] ?? boards.find((board) => board.name === edit.name)
    if (!from) continue
    const item = handPlace(edit, from)
    const x = item.x ?? from.x
    const y = item.y ?? from.y
    next[item.name] = placeOf({
      x,
      y,
      width: item.width ?? from.width,
      height: item.height ?? from.height,
      placed: item.placed === undefined || keepsMark(item, x, y) ? from.placed : (item.placed ?? undefined),
    })
  }
  return next
}

/**
 * `edits` with what an undo or a redo needs to restore the state each of them leads to: the pairs of `boards` that
 * cover each other there, and the whole position of each board that a person placed.
 */
export function withCovers(
  edits: { before: CanvasEdit; after: CanvasEdit },
  boards: (Place & { name: string })[],
): { before: CanvasEdit; after: CanvasEdit } {
  const side = (edit: CanvasEdit): CanvasEdit => {
    if (!edit.boards) return edit
    const places = applyPlaces({}, edit.boards, boards)
    const placedBoards = edit.boards.map((item) => {
      const place = item.placed === 'hand' ? places[item.name] : undefined
      return place ? { ...item, placedAt: { x: place.x, y: place.y } } : item
    })
    return { ...edit, boards: placedBoards, covers: coveredPairs(boards.map((board) => ({ ...board, ...places[board.name] })), new Set(Object.keys(places))) }
  }
  return { before: side(edits.before), after: side(edits.after) }
}

/** `placed` with `savedAt` on each rect that still holds what `saved` stored. A rect changed since then stays unsaved. */
export function markSaved(
  placed: Record<string, LocalRect>,
  saved: CanvasEdit['boards'] = [],
  savedAt: number,
): Record<string, LocalRect> {
  const next = { ...placed }
  for (const item of saved) {
    const rect = placed[item.name]
    if (rect && GEOMETRY.every((key) => item[key] === undefined || item[key] === rect[key]))
      next[item.name] = { ...rect, savedAt }
  }
  return next
}

/**
 * `placed` without the rects the server now reports, and without the saved ones when `boards` come
 * from a request sent after the save: another write has moved those since. The same object when none is dropped.
 */
export function dropServed(
  placed: Record<string, LocalRect>,
  boards: Served[],
  sentAt = 0,
): Record<string, LocalRect> {
  const served = new Map(boards.map((board) => [board.name, board]))
  const kept = Object.entries(placed).filter(([name, rect]) => {
    const board = served.get(name)
    if (board && rect.savedAt !== undefined && rect.savedAt < sentAt) return false
    return !(
      board &&
      board.x === rect.x &&
      board.y === rect.y &&
      board.width === rect.width &&
      board.height === rect.height
    )
  })
  return kept.length === Object.keys(placed).length ? placed : Object.fromEntries(kept)
}
