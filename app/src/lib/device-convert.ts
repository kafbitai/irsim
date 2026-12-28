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
