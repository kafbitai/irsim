import { NO_SELECTION, type Selection } from './selection'
import type { CanvasSection, ManifestBoard } from './types'
import type { PlayMode } from './use-play-links'

/** Initial selection when opening `/p/<page>?board=<Board>`: select the target board if it is on the page. */
export function initialBoardSelection(
  focus: string | null,
  play: PlayMode | null,
  onPage: ReadonlySet<string>,
): Selection {
  if (!focus || !onPage.has(focus)) return NO_SELECTION
  return { names: [focus], interacting: play === 'canvas' }
}

/** Notice shown when `?board=` names a board that is not on the current page. */
export const missingBoardNotice = (name: string) => `No board named ${name} on this page.`

/**
 * Returns the updated URL string with `?board=` removed when the current single selection no longer
 * matches the query parameter, or `null` when the URL should stay as-is.
 */
export function clearStaleBoardParam(href: string, selectedOnly: string | null): string | null {
  const url = new URL(href)
  if (!url.searchParams.has('board')) return null
  if (url.searchParams.get('board') === selectedOnly) return null
  url.searchParams.delete('board')
  return url.toString()
}

/**
 * Removes any collapsed ancestor section IDs of the currently selected boards so the selected
 * board row can render and scroll into view, without disturbing unrelated collapsed sections.
 * Returns the original `collapsed` reference when nothing needs to change.
 */
export function revealSelectedSections(
  collapsed: string[],
  selected: readonly string[],
  boards: readonly Pick<ManifestBoard, 'name' | 'section'>[],
  sections: readonly Pick<CanvasSection, 'id' | 'parent'>[],
): string[] {
  if (collapsed.length === 0 || selected.length === 0) return collapsed
  const selectedSet = new Set(selected)
  const parentOf = new Map(sections.map((section) => [section.id, section.parent]))
  const ancestors = new Set<string>()
  for (const board of boards) {
    if (!selectedSet.has(board.name) || !board.section) continue
    let current: string | undefined = board.section
    while (current && !ancestors.has(current)) {
      ancestors.add(current)
      current = parentOf.get(current)
    }
  }
  if (ancestors.size === 0 || !collapsed.some((id) => ancestors.has(id))) return collapsed
  return collapsed.filter((id) => !ancestors.has(id))
}
