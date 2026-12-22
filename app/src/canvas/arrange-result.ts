import type { Arranged } from '../lib/arrange-canvas'
import type { CanvasEdit } from '../lib/canvas-layout'
import { editsOf } from './frame-edit'

export const NOTHING_TO_ARRANGE = 'The boards are already arranged'

/** The history entry of an arrange: the edit that puts every board and stored area back, and the one that repeats it. */
export function arrangeEdits({ moves, sections, after }: Arranged): { before: CanvasEdit; after: CanvasEdit } {
  const { before } = editsOf(moves)
  return { before: { ...before, ...(sections.length > 0 ? { sections: { set: sections } } : {}) }, after }
}

const boardCount = (count: number) => `${count} ${count === 1 ? 'board' : 'boards'}`

export function arrangeMessage({ moves, neighbours }: Arranged, section: string | null): string {
  if (moves.length === 0) return NOTHING_TO_ARRANGE
  const byHand = moves.filter((move) => move.before.placed === 'hand').length
  const parts = [`Arranged ${boardCount(moves.length - neighbours)}${section === null ? '' : ` in ${section}`}`]
  if (neighbours > 0) parts.push(`moved ${neighbours} nearby`)
  if (byHand > 0) parts.push(moves.length === 1 ? 'placed by hand' : `${byHand} of them placed by hand`)
  return parts.join(', ')
}
