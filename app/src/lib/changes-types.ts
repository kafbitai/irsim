import type { BoardChange } from './compare-designs.mjs'

/**
 * One version of a board as a frame shows it. `src` is the address of the frame and changes with its
 * content. It is relative to nothing irsim owns, so a static site can name its own files here.
 */
export type ChangeSide = { name: string; title: string; src: string; width: number; height: number }

/** `pair` is two boards that someone chose, not two versions of one board. */
export type ChangeStatus = 'changed' | 'renamed' | 'new' | 'removed' | 'pair'

/** A pair of versions to look at. A new board has no `before` and a removed one has no `after`. */
export type ChangedBoard = {
  /** The name in the address and in the list: the new name, or the old one of a removed board. */
  name: string
  title: string
  status: ChangeStatus
  before: ChangeSide | null
  after: ChangeSide | null
  /** The names of the two sides. Without them they are the old and the new version. */
  labels?: { before: string; after: string }
  /** A sentence about the two sides of a `pair`, in place of the reasons. */
  about?: string
  changes: BoardChange[]
}

/**
 * What a source found on one page. `base` names the old side, `null` when there is nothing to compare
 * with. A branch, the last approval and two chosen boards all give this, so the views do not know
 * where a pair comes from.
 */
export type Changes = {
  base: { label: string; detail?: string; /** How a sentence names it, when not by its label. */ text?: string } | null
  /** The heading above the boards of status `pair`. */
  heading?: string
  boards: ChangedBoard[]
  unchanged: { name: string; title: string }[]
  /** The boards this source has no old version of. */
  without?: { name: string; title: string }[]
}

/** The changes since the last approval, with the time of the approval of each board that has a kept version. */
export type ApprovalChanges = Changes & { approvedAt: Record<string, string> }
