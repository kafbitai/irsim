import type { CanvasEdit } from '../lib/canvas-layout'
import type { TakenBack } from '../lib/person-edits'
import { editsOf, type Place } from './frame-edit'
import { withCovers } from './layout-sync'

/**
 * The edit that puts back what the person had before Move back, and the one that repeats it. Both restore the
 * placement mark of their side, and both skip a board or a section that another writer deleted.
 */
export function takenEdits({ before, after }: TakenBack, boards: (Place & { name: string })[]): { before: CanvasEdit; after: CanvasEdit } {
  const side = (from: TakenBack['before'], to: TakenBack['before']): CanvasEdit => {
    const starts = new Map(from.boards.map((board) => [board.name, board]))
    const edits = to.boards.flatMap((board) => {
      const start = starts.get(board.name)
      if (!start) return []
      const [edit] = editsOf([{ name: board.name, rect: start, before: { ...board, placed: board.placed === 'hand' ? 'hand' : undefined } }]).before.boards ?? []
      return edit ? [{ ...edit, ...(board.section === undefined ? {} : { section: board.section }) }] : []
    })
    return { boards: edits, ...(to.sections.length > 0 ? { sections: { set: to.sections } } : {}), existingOnly: true }
  }
  return withCovers({ before: side(after, before), after: side(before, after) }, boards)
}
