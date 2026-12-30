import { type Device, deviceOf } from './device-frame'

export type GroupBoard = {
  name: string
  board?: string | undefined
  props?: Record<string, unknown> | undefined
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

const canonicalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = canonicalize((value as Record<string, unknown>)[key])
    }
    return out
  }
  return value
}

/**
 * Deterministic key for frame props so placed state frames (e.g. `{ theme: 'dark' }`)
 * do not group with the base board or another state variant.
 */
export const stablePropsKey = (props?: Record<string, unknown> | undefined): string => {
  if (!props || Object.keys(props).length === 0) return ''
  return JSON.stringify(canonicalize(props))
}

/** The source board file name shared by all device frames of the same board. */
export const sourceBoardOf = (board: { name: string; board?: string | undefined }): string =>
  typeof board.board === 'string' && board.board !== '' ? board.board : board.name

/** Partition key combining source board file name and canonicalized props. */
export const deviceGroupKey = (board: {
  name: string
  board?: string | undefined
  props?: Record<string, unknown> | undefined
}): string => `${sourceBoardOf(board)}\0${stablePropsKey(board.props)}`

/**
 * All frames on a page that render the same source board file with the same props,
 * preserving page order.
 */
export function siblingDevicesOf<
  T extends { name: string; board?: string | undefined; props?: Record<string, unknown> | undefined },
>(
  boards: readonly T[],
  target: { name: string; board?: string | undefined; props?: Record<string, unknown> | undefined },
): T[] {
  const key = deviceGroupKey(target)
  const matches = boards.filter((candidate) => deviceGroupKey(candidate) === key)
  return matches.length > 0 ? matches : []
}

/** Whether a frame is the primary (first) device of a multi-device group, another device, or alone. */
export function deviceLinkRole(
  boards: readonly { name: string; board?: string | undefined; props?: Record<string, unknown> | undefined }[],
  target: { name: string; board?: string | undefined; props?: Record<string, unknown> | undefined },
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

/**
 * Returns the fixed-width warning payload when the actual rendered content width
 * (measured inside the iframe) is significantly narrower than the wider device screen.
 */
export function fixedWidthWarningOf(input: {
  measuredWidth: number | undefined
  deviceWidth: number
  narrowSiblingWidth: number | undefined
  deviceLabel: string | undefined
}): { contentWidth: number; deviceLabel: string } | null {
  const { measuredWidth, deviceWidth, narrowSiblingWidth, deviceLabel } = input
  if (!deviceLabel || narrowSiblingWidth === undefined || measuredWidth === undefined) return null
  if (!isFixedWidthOnWiderDevice(narrowSiblingWidth, deviceWidth)) return null
  if (!isFixedWidthOnWiderDevice(measuredWidth, deviceWidth)) return null
  return { contentWidth: Math.round(measuredWidth), deviceLabel }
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
 * sharing the same source board file and props, sorted left to right.
 */
export function siblingLinkSegments(
  boards: readonly {
    name: string
    board?: string | undefined
    props?: Record<string, unknown> | undefined
    x: number
    y: number
    width: number
    height: number
  }[],
): SiblingLinkSegment[] {
  const groups = new Map<string, { source: string; list: (typeof boards)[number][] }>()
  for (const board of boards) {
    const key = deviceGroupKey(board)
    let group = groups.get(key)
    if (!group) {
      group = { source: sourceBoardOf(board), list: [] }
      groups.set(key, group)
    }
    group.list.push(board)
  }
  const segments: SiblingLinkSegment[] = []
  for (const [key, { source, list }] of groups) {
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
        key: `${key}:${left.name}:${right.name}`,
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
