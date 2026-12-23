import type { Arranged } from '../lib/arrange-canvas'
import type { CanvasEdit } from '../lib/canvas-layout'
import { editsOf, type Place } from './frame-edit'
import type { Entry } from './history'
import { withCovers } from './layout-sync'
import type { Notice } from './toast'

export const NOTHING_TO_ARRANGE = 'The boards are already arranged'

/**
 * The history entry of an arrange: the edit that puts every board and stored area back, and the one that repeats it.
 * `boards` are all boards of the page. Each edit names the boards that cover each other in the state it leads to, so an
 * undo or a redo covers no other board. Both skip a board or a section that another writer deleted and keep a section
 * title that it changed.
 */
export function arrangeEdits(
  { moves, sections, after }: Arranged,
  boards: (Place & { name: string })[],
): { before: CanvasEdit; after: CanvasEdit } {
  const { before } = editsOf(moves)
  const existingOnly = true
  const back = { ...before, ...(sections.length > 0 ? { sections: { set: sections } } : {}), existingOnly }
  return withCovers({ before: back, after: { ...after, existingOnly } }, boards)
}

/** The last arrange that moved boards. `section` is `null` for the page. */
export type LastArrange = { entry: Entry; section: string | null }

/**
 * Whether `shown`, the message on screen now, still answers an arrange of `section` that moved nothing: it is the
 * message of the same arrange, and its Undo button works. Any other arrange needs a message of its own.
 */
export const answersRepeat = (
  shown: Notice | null,
  last: LastArrange | null,
  latest: Entry | null,
  section: string | null,
): boolean => last !== null && shown?.entry === last.entry && latest === last.entry && last.section === section

const boardCount = (count: number) => `${count} ${count === 1 ? 'board' : 'boards'}`

export function arrangeMessage({ moves, neighbours }: Arranged, section: string | null): string {
  if (moves.length === 0) return NOTHING_TO_ARRANGE
  const byHand = moves.filter((move) => move.before.placed === 'hand').length
  const parts = [`Arranged ${boardCount(moves.length - neighbours)}${section === null ? '' : ` in ${section}`}`]
  if (neighbours > 0) parts.push(`moved ${neighbours} nearby`)
  if (byHand > 0) parts.push(moves.length === 1 ? 'placed by hand' : `${byHand} of them placed by hand`)
  return parts.join(', ')
}
