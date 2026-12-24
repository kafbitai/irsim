import type { BoardChange } from './compare-designs'

/**
 * One version of a board as a frame shows it. `src` is the address of the frame and changes with its
 * content. It is relative to nothing irsim owns, so a static site can name its own files here.
 */
export type ChangeSide = { name: string; title: string; src: string; width: number; height: number }

export type ChangeStatus = 'changed' | 'renamed' | 'new' | 'removed'

/** A pair of versions to look at. A new board has no `before` and a removed one has no `after`. */
export type ChangedBoard = {
  /** The name in the address and in the list: the new name, or the old one of a removed board. */
  name: string
  title: string
  status: ChangeStatus
  before: ChangeSide | null
  after: ChangeSide | null
  changes: BoardChange[]
}

/**
 * What a source found on one page. `base` names the old side, `null` when there is nothing to compare
 * with. A branch, the last approval and two chosen boards all give this, so the views do not know
 * where a pair comes from.
 */
export type Changes = {
  base: { label: string; detail?: string } | null
  boards: ChangedBoard[]
  unchanged: { name: string; title: string }[]
}
