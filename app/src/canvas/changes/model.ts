import type { ChangedBoard, Changes, ChangeSide, ChangeStatus } from '../../lib/changes-types'
import type { BoardChange } from '../../lib/compare-designs.mjs'

export type View = 'toggle' | 'fade' | 'heat'
export type Side = 'before' | 'after'

export const VIEWS: { id: View; label: string }[] = [
  { id: 'toggle', label: 'Before / After' },
  { id: 'fade', label: 'Fade' },
  { id: 'heat', label: 'Heat map' },
]

/** Blink shows each version this long, far below three flashes in a second. */
export const BLINK_MS = 800

export const changesHref = (page: string, board: string): string =>
  `/p/${encodeURIComponent(page)}/changes/${encodeURIComponent(board)}`

const GROUPS: { status: ChangeStatus; label: string }[] = [
  { status: 'changed', label: 'Changed' },
  { status: 'renamed', label: 'Renamed' },
  { status: 'new', label: 'New' },
  { status: 'removed', label: 'Removed' },
  { status: 'pair', label: 'Compared' },
]

export const statusLabel = (status: ChangeStatus): string =>
  GROUPS.find((group) => group.status === status)?.label ?? ''

/** The boards of the list by status, in a fixed order and without empty groups. */
export const groupsOf = (boards: ChangedBoard[]): { status: ChangeStatus; label: string; boards: ChangedBoard[] }[] =>
  GROUPS.map((group) => ({ ...group, boards: boards.filter(({ status }) => status === group.status) })).filter(
    (group) => group.boards.length > 0,
  )

export const hiddenText = ({ unchanged, without = [] }: Pick<Changes, 'unchanged' | 'without'>): string =>
  [
    ...(unchanged.length === 0 ? [] : [unchanged.length === 1 ? '1 unchanged board is hidden.' : `${unchanged.length} unchanged boards are hidden.`]),
    ...(without.length === 0 ? [] : [without.length === 1 ? '1 board has no approved version.' : `${without.length} boards have no approved version.`]),
  ].join(' ')

export const baseText = (base: NonNullable<Changes['base']>): string =>
  base.detail ? `${base.label}, ${base.detail}` : base.label

/** A share of pixels as the list shows it. A change that rounds to nothing still shows as one. */
export const shareText = (share: number): string =>
  share === 0 ? '0%' : share < 0.001 ? '<0.1%' : share > 0.999 && share < 1 ? '>99.9%' : `${Number((share * 100).toFixed(1))}%`

const NAMED = 4

const listed = (one: string, many: string, names: string[]): string[] => {
  if (names.length === 0) return []
  if (names.length === 1) return [`${one} ${names[0]}`]
  const rest = names.length - NAMED
  return rest > 0
    ? [`${many} ${names.slice(0, NAMED).join(', ')} and ${rest} more`]
    : [`${many} ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`]
}

const size = ({ width, height }: ChangeSide): string => `${width} x ${height}`

const reasons = ({ changes, before, after }: ChangedBoard): string[] => {
  const has = (kind: BoardChange['kind']): boolean => changes.some((change) => change.kind === kind)
  const resized = before && after && size(before) !== size(after)
  return [
    ...(has('source') ? ['its own file'] : []),
    ...(has('board') ? ['the board file it shows'] : []),
    ...(has('title') ? ['its title'] : []),
    ...(has('props') ? ['its props'] : []),
    ...(has('frame') ? [resized ? `its size, from ${size(before)} to ${size(after)}` : 'its device'] : []),
    ...(has('variant') ? ['its variant label'] : []),
    ...listed('the imported board', 'the imported boards', changes.flatMap((c) => (c.kind === 'import' ? [c.name] : []))),
    ...listed('the shared file', 'the shared files', changes.flatMap((c) => (c.kind === 'shared' ? [c.path] : []))),
  ]
}

/** The text of "Why it changed", as whole sentences. */
export const whyText = (board: ChangedBoard): string => {
  if (board.about) return board.about
  if (board.status === 'new') return 'It is new, so there is no old version.'
  if (board.status === 'removed') return 'It was removed, so there is no new version.'
  const parts = reasons(board)
  const text = parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`
  const sentence = text === '' ? '' : `${text[0]?.toUpperCase()}${text.slice(1)}.`
  if (board.status !== 'renamed') return sentence
  return `It was named ${board.before?.name}.${sentence ? ` ${sentence}` : ''}`
}

/** `src` with the theme the frame draws its board in. */
export const themedSrc = (src: string, theme: string): string =>
  `${src}${src.includes('?') ? '&' : '?'}theme=${theme}`

/** How a sentence names the two sides. */
export type SideNames = { before: string; after: string }
const VERSIONS: SideNames = { before: 'the old version', after: 'the new version' }
const opening = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

export type Box = { width: number; height: number }

/** The area both versions share, and the strips that only one of them covers. */
export const stageOf = (
  before: Box | null,
  after: Box | null,
  names: SideNames = VERSIONS,
): Box & { strips: { edge: 'right' | 'bottom'; size: number; text: string }[] } => {
  const width = Math.max(before?.width ?? 0, after?.width ?? 0)
  const height = Math.max(before?.height ?? 0, after?.height ?? 0)
  if (!before || !after) return { width, height, strips: [] }
  const strip = (edge: 'right' | 'bottom', growth: number) =>
    growth === 0
      ? []
      : [{
          edge,
          size: Math.abs(growth),
          text: `Only in ${growth > 0 ? names.after : names.before}: ${Math.abs(growth)} px ${edge === 'right' ? 'on the right' : 'at the bottom'}`,
        }]
  return {
    width,
    height,
    strips: [...strip('right', after.width - before.width), ...strip('bottom', after.height - before.height)],
  }
}

/** The scale that shows the whole stage in the free space, never above its real size. */
export const fitScale = (stage: Box, space: Box): number =>
  stage.width <= 0 || stage.height <= 0
    ? 0
    : Math.max(0, Math.min(1, space.width / stage.width, space.height / stage.height))

/** What a frame said once it settled: `missing` holds the imports it did not find. */
export type FrameReport = { error: string | null; missing: string[] }

const MISSING = /^import (\S+) was not found$/

/** Reads the `ready` or `error` message of a frame. Any other message gives null. */
export const reportOf = (data: unknown): FrameReport | null => {
  const { type, details } = (data ?? {}) as { type?: unknown; details?: { message?: unknown; problems?: unknown } }
  if (type !== 'ready' && type !== 'error') return null
  const problems = Array.isArray(details?.problems) ? (details.problems as { message?: unknown }[]) : []
  return {
    error: type === 'error' ? String(details?.message ?? 'The board has an error.') : null,
    missing: problems.flatMap(({ message }) => MISSING.exec(String(message))?.[1] ?? []),
  }
}

/**
 * The message in place of the views when a version cannot be shown. A part missing in both versions is
 * no difference, so it does not count. `names` are the names of two chosen boards: these have their own
 * imports, so a missing one is part of the picture there.
 */
export const failureOf = (
  before: FrameReport | undefined,
  after: FrameReport | undefined,
  names?: SideNames,
): { title: string; text: string } | null => {
  const other = before && after
  const { before: old, after: current } = names ?? VERSIONS
  if (before?.error) {
    return { title: `${opening(old)} did not render`, text: `${before.error}${other && !after.error ? ` ${opening(current)} renders.` : ''}` }
  }
  if (after?.error) {
    return { title: `${opening(current)} did not render`, text: `${after.error}${other ? ` ${opening(old)} renders.` : ''}` }
  }
  const lost = other && !names ? before.missing.filter((name) => !after.missing.includes(name)) : []
  if (lost.length === 0) return null
  return {
    title: 'The old version did not render',
    text: `${lost.join(', ')}, which it imports, ${lost.length === 1 ? 'is' : 'are'} missing in the version you compare with. The new version renders.`,
  }
}
