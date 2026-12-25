import type { ChangedBoard, Changes, ChangeSide } from '../../lib/changes-types'
import { frameUrl } from '../project'
import type { ManifestBoard } from '../types'
import { variantsOf } from '../variants/variants-model'
import { changesHref } from './model'

export type PairBoard = Pick<ManifestBoard, 'name' | 'title' | 'hash' | 'width' | 'height' | 'variantOf' | 'variantLabel'>

const KIND = 'board:'
const ROUND = /^council:(k_[a-z0-9]+):(\d{1,2})$/

/** What the open board is compared with: the start of the branch, its last approval, another board, or a round of a climb. */
export type Source = { kind: 'branch' } | { kind: 'approval' } | { kind: 'board'; board: string } | { kind: 'round'; council: string; round: number }

/** Reads `?with=`. Anything it does not know is the default source, the branch. */
export const sourceIn = (search: { get: (name: string) => string | null }): Source => {
  const source = search.get('with')
  if (source === 'approval') return { kind: 'approval' }
  const [, council, round] = ROUND.exec(source ?? '') ?? []
  if (council && round) return { kind: 'round', council, round: Number(round) }
  return source?.startsWith(KIND) ? { kind: 'board', board: source.slice(KIND.length) } : { kind: 'branch' }
}

export const approvalHref = (page: string, board: string): string => `${changesHref(page, board)}?with=approval`

/** The address of a round of a climb against the version it was judged against. */
export const roundHref = (page: string, board: string, council: string, round: number): string =>
  `${changesHref(page, board)}?with=council:${council}:${round}`

const titleOf = ({ title, name }: PairBoard): string => title || name

/** The board and the variants of it that `board` belongs to: the original first. A board without variants gives an empty list. */
export const familyOf = <T extends PairBoard>(boards: readonly T[], board: PairBoard): T[] => {
  const base = boards.find(({ name }) => name === (board.variantOf ?? board.name))
  const variants = base ? variantsOf(boards, base.name) : []
  return base && variants.length > 0 ? [base, ...variants] : []
}

/** The short name of a board inside its family. */
export const familyLabel = (board: PairBoard): string => (board.variantOf ? (board.variantLabel ?? board.name) : 'Original')

/** The address that compares two boards. An original is always the old side of its variant, whichever was picked first. */
export const pairHref = (page: string, first: PairBoard, second: PairBoard): string => {
  const [before, after] = first.variantOf === second.name ? [second, first] : [first, second]
  return `${changesHref(page, after.name)}?with=${encodeURIComponent(`${KIND}${before.name}`)}`
}

const sideOf = (board: PairBoard): ChangeSide => ({
  name: board.name,
  title: titleOf(board),
  src: frameUrl(board.name, { h: board.hash }),
  width: board.width,
  height: board.height,
})

/**
 * Two boards of the page as a source of the change views. When `before` is the original of `after`,
 * the list holds all its variants. Null when the page does not have both boards.
 */
export const pairChanges = (boards: readonly PairBoard[], beforeName: string, afterName: string): Changes | null => {
  const before = boards.find(({ name }) => name === beforeName)
  const after = boards.find(({ name }) => name === afterName)
  if (!before || !after || before === after) return null
  const related = familyOf(boards, after).includes(before)
  const label = (board: PairBoard): string => (related ? familyLabel(board) : titleOf(board))
  const original = after.variantOf === before.name
  const others = original ? variantsOf(boards, before.name) : [after]
  return {
    base: { label: label(before) },
    heading: original ? `Variants of ${titleOf(before)}` : `Compared with ${label(before)}`,
    boards: others.map(
      (board): ChangedBoard => ({
        name: board.name,
        title: titleOf(board),
        status: 'pair',
        labels: { before: label(before), after: label(board) },
        about: original
          ? `${label(board)} is a variant of ${titleOf(before)}.`
          : related
            ? `${label(before)} and ${label(board)} are two variants of the same board.`
            : `${label(before)} and ${label(board)} are two boards of this page.`,
        before: sideOf(before),
        after: sideOf(board),
        changes: [],
      }),
    ),
    unchanged: [],
  }
}
