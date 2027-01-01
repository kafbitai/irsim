import {
  type Device,
  type DeviceTurn,
  deviceOf,
  deviceSize,
  deviceSpec,
} from './device-frame'

export type ConvertCandidate = {
  name: string
  title: string
  device: Exclude<Device, 'none' | 'laptop'>
  deviceLabel: string
  turn: DeviceTurn | null
  from: { width: number; height: number }
  to: { width: number; height: number }
}

export type ConvertPageInput = {
  id: string
  title?: string | undefined
  boards: readonly ConvertBoardInput[]
}

export type ConvertPageSummary = {
  pageId: string
  title: string
  boardCount: number
  phoneCount: number
  tabletCount: number
  candidates: ConvertCandidate[]
}

export type ConvertProjectSummary = {
  totalPages: number
  affectedPages: number
  totalBoards: number
  phoneCount: number
  tabletCount: number
  pages: ConvertPageSummary[]
}

export type ConvertBoardInput = {
  name: string
  title?: string | undefined
  width: number
  height: number
  deviceFlag?: Device | undefined
  turn?: DeviceTurn | undefined
}

export const CONVERT_PROMPT_PREFIX = 'irsim:device-convert-asked:'

/** localStorage key recording that the user has already been asked once for this project. */
export const convertPromptKey = (projectKey: string): string =>
  `${CONVERT_PROMPT_PREFIX}${projectKey || 'default'}`

export const hasSeenConvertPrompt = (projectKey: string): boolean => {
  try {
    return localStorage.getItem(convertPromptKey(projectKey)) === '1'
  } catch {
    return false
  }
}

export const markConvertPromptSeen = (projectKey: string): void => {
  try {
    localStorage.setItem(convertPromptKey(projectKey), '1')
  } catch {
    // Storage may be unavailable; do not block the canvas.
  }
}

const TABLET_WIDTHS = [768, 820, 834, 1024]

/**
 * Finds phone and tablet boards that are taller than their device screen height.
 * Boards with an explicit `device: "none"`, laptops, and boards that already fit are skipped.
 */
export function findTallDeviceBoards(boards: readonly ConvertBoardInput[]): ConvertCandidate[] {
  const candidates: ConvertCandidate[] = []
  for (const board of boards) {
    if (board.deviceFlag === 'none') continue
    let device = deviceOf(board.deviceFlag, board.width, board.height)
    if (
      device === 'none' &&
      !board.deviceFlag &&
      TABLET_WIDTHS.includes(board.width) &&
      board.height > (deviceSize('tablet', board.turn)?.height ?? Infinity)
    ) {
      device = 'tablet'
    }
    if (device === 'none' || device === 'laptop') continue
    const target = deviceSize(device, board.turn)
    const spec = deviceSpec(device)
    if (!target || !spec) continue
    if (board.height <= target.height) continue
    candidates.push({
      name: board.name,
      title: board.title || board.name,
      device,
      deviceLabel: spec.label,
      turn: board.turn ?? null,
      from: { width: board.width, height: board.height },
      to: { width: target.width, height: target.height },
    })
  }
  return candidates
}

export type ConvertEditBoard = {
  name: string
  device: Device | null
  turn: DeviceTurn | null
  width: number
  height: number
}

/**
 * Builds the undoable before/after edit pair for converting tall boards to device size.
 * `before` restores the original size and explicit device flag so Undo brings them back exactly.
 */
export function buildConvertEdits(
  candidates: readonly ConvertCandidate[],
  originalByName: ReadonlyMap<string, ConvertBoardInput>,
): { before: { boards: ConvertEditBoard[] }; after: { boards: ConvertEditBoard[] } } {
  const before: ConvertEditBoard[] = []
  const after: ConvertEditBoard[] = []
  for (const item of candidates) {
    const original = originalByName.get(item.name)
    before.push({
      name: item.name,
      device: original?.deviceFlag ?? null,
      turn: original?.turn ?? null,
      width: item.from.width,
      height: item.from.height,
    })
    after.push({
      name: item.name,
      device: item.device,
      turn: item.turn,
      width: item.to.width,
      height: item.to.height,
    })
  }
  return { before: { boards: before }, after: { boards: after } }
}

const isTabletDevice = (device: ConvertCandidate['device']): boolean => device === 'tablet'

/**
 * Summarizes eligible tall phone and tablet boards across all pages of a project.
 * Only pages with at least one candidate are included in `pages`, while `totalPages`
 * counts every page in the project so the dialog can show full scope accurately.
 */
export function findTallDeviceBoardsInProject(
  pages: readonly ConvertPageInput[],
): ConvertProjectSummary {
  const affected: ConvertPageSummary[] = []
  let totalBoards = 0
  let phoneCount = 0
  let tabletCount = 0

  for (const page of pages) {
    const candidates = findTallDeviceBoards(page.boards)
    if (candidates.length === 0) continue
    let pagePhones = 0
    let pageTablets = 0
    for (const candidate of candidates) {
      if (isTabletDevice(candidate.device)) pageTablets += 1
      else pagePhones += 1
    }
    totalBoards += candidates.length
    phoneCount += pagePhones
    tabletCount += pageTablets
    affected.push({
      pageId: page.id,
      title: page.title || page.id,
      boardCount: candidates.length,
      phoneCount: pagePhones,
      tabletCount: pageTablets,
      candidates,
    })
  }

  return {
    totalPages: pages.length,
    affectedPages: affected.length,
    totalBoards,
    phoneCount,
    tabletCount,
    pages: affected,
  }
}
