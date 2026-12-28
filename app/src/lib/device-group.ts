import { type Device, deviceOf } from './device-frame'

export type GroupBoard = {
  name: string
  board?: string | undefined
  width: number
  height: number
  device?: Device | undefined
  deviceFlag?: Device | undefined
}

const DEVICE_SUFFIX: Record<Exclude<Device, 'none'>, string> = {
  'phone-small': 'PhoneSmall',
  phone: 'Phone',
  'phone-large': 'PhoneLarge',
  android: 'Android',
  'fold-closed': 'FoldClosed',
  'fold-open': 'FoldOpen',
  tablet: 'Tablet',
  laptop: 'Laptop',
}

/** The source board file name shared by all device frames of the same board. */
export const sourceBoardOf = (board: { name: string; board?: string | undefined }): string =>
  typeof board.board === 'string' && board.board !== '' ? board.board : board.name

/** All frames on a page that render the same source board file, preserving page order. */
export function siblingDevicesOf<T extends { name: string; board?: string | undefined }>(
  boards: readonly T[],
  target: { name: string; board?: string | undefined },
): T[] {
  const source = sourceBoardOf(target)
  const matches = boards.filter((candidate) => sourceBoardOf(candidate) === source)
  return matches.length > 0 ? matches : []
}

/** Whether a frame is the primary (first) device of a multi-device group, another device, or alone. */
export function deviceLinkRole(
  boards: readonly { name: string; board?: string | undefined }[],
  target: { name: string; board?: string | undefined },
): 'no' | 'yes' | 'other' {
  const siblings = siblingDevicesOf(boards, target)
  if (siblings.length <= 1) return 'no'
  return siblings[0]?.name === target.name ? 'yes' : 'other'
}

/** Set of device ids already present on the canvas for a board's sibling group. */
export function usedDevicesForBoard(boards: readonly GroupBoard[], target: GroupBoard): Set<Device> {
  const used = new Set<Device>()
  for (const sibling of siblingDevicesOf(boards, target)) {
    const id = deviceOf(sibling.deviceFlag ?? sibling.device, sibling.width, sibling.height)
    if (id !== 'none') used.add(id)
  }
  return used
}

/** Generates a unique valid BOARD_NAME for a new device frame of `sourceName`. */
export function nextDeviceFrameName(
  existingNames: ReadonlySet<string>,
  sourceName: string,
  device: Exclude<Device, 'none'>,
): string {
  const cleanSource = sourceName.replace(/[^A-Za-z0-9]/g, '') || 'Board'
  const base = `${cleanSource}${DEVICE_SUFFIX[device] ?? 'Device'}`
  if (!existingNames.has(base)) return base
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base}${i}`
    if (!existingNames.has(candidate)) return candidate
  }
  return `${base}${Date.now()}`
}

/**
 * True when a board is shown on a wider device but its content stays at a narrower fixed width
 * (for example, a 390 px phone board inside an 820 px tablet frame).
 */
export function isFixedWidthOnWiderDevice(
  contentWidth: number | undefined,
  deviceWidth: number,
  minGap = 120,
): boolean {
  if (contentWidth === undefined || !Number.isFinite(contentWidth) || contentWidth <= 0) {
    return false
  }
  if (!Number.isFinite(deviceWidth) || deviceWidth <= 0) return false
  return deviceWidth - contentWidth >= minGap
}

export type SiblingLinkSegment = {
  key: string
  x: number
  y: number
  width: number
  cx: number
  source: string
}

/**
 * Computes dashed horizontal connector segments between adjacent sibling frames
 * sharing the same source board file, sorted left to right.
 */
export function siblingLinkSegments(
  boards: readonly {
    name: string
    board?: string | undefined
    x: number
    y: number
    width: number
    height: number
  }[],
): SiblingLinkSegment[] {
  const groups = new Map<string, typeof boards[number][]>()
  for (const board of boards) {
    const source = sourceBoardOf(board)
    const list = groups.get(source) ?? []
    list.push(board)
    groups.set(source, list)
  }
  const segments: SiblingLinkSegment[] = []
  for (const [source, list] of groups) {
    if (list.length < 2) continue
    const sorted = [...list].sort((a, b) => a.x - b.x)
    for (let i = 0; i < sorted.length - 1; i += 1) {
      const left = sorted[i]!
      const right = sorted[i + 1]!
      const x1 = left.x + left.width
      const x2 = right.x
      if (x2 <= x1 + 8) continue
      const y = Math.round(Math.min(left.y + left.height / 2, right.y + right.height / 2))
      segments.push({
        key: `${source}:${left.name}:${right.name}`,
        x: x1,
        y,
        width: x2 - x1,
        cx: Math.round((x1 + x2) / 2),
        source,
      })
    }
  }
  return segments
}
