export type DeviceScrollState = {
  top: number
  length: number
  screen: number
}

export const MAX_FULL_SCREENS = 20
export const MAX_FULL_STEPS = 2
export const MIN_THUMB_PX = 28

export const SCROLL_HINT_KEY = 'irsim:device-scroll-hint'
export const TOUCH_HINT_KEY = 'irsim:device-touch-hint'

/** True when a measured board is taller than its visible screen by at least 1 px. */
export const hasDeviceScroll = (state: DeviceScrollState | undefined): boolean =>
  state !== undefined && state.screen > 0 && state.length - state.screen >= 1

/** Clamps a scroll offset to `[0, maxScroll]` for the current page length and screen height. */
export const clampScrollTop = (top: number, length: number, screen: number): number => {
  if (!Number.isFinite(top) || top <= 0) return 0
  const max = Math.max(0, length - screen)
  return Math.min(max, Math.round(top))
}

export type WheelRouteInput = {
  ctrlKey: boolean
  metaKey: boolean
  space: boolean
  hand: boolean
  commenting: boolean
  fullPage: boolean
  selectedCount: number
  hasDevice: boolean
  isLong: boolean
  insideDevice: boolean
}

/**
 * Decides where a wheel event over the canvas goes:
 * - Ctrl or Cmd always zooms the canvas.
 * - Space, Hand tool, comment mode, full page, or anything outside the single selected long
 *   device board pans the canvas.
 * - A wheel inside the single selected long device board scrolls the board, even at the end of
 *   the page so the canvas does not suddenly start panning.
 */
export const wheelRoute = (input: WheelRouteInput): 'zoom' | 'scroll' | 'pan' => {
  if (input.ctrlKey || input.metaKey) return 'zoom'
  if (
    input.space ||
    input.hand ||
    input.commenting ||
    input.fullPage ||
    input.selectedCount !== 1 ||
    !input.hasDevice ||
    !input.isLong ||
    !input.insideDevice
  ) {
    return 'pan'
  }
  return 'scroll'
}

export type ThumbMetrics = {
  pages: number
  totalScreens: number
  currentScreen: number
  span: number
  ratio: number
  thumbHeight: number
  thumbY: number
  percent: number
  restLabel: string
  activeLabel: string
}

/** Computes scrollbar thumb geometry and readable labels for a board in a device. */
export const thumbMetrics = (
  top: number,
  length: number,
  screen: number,
  trackHeight: number,
): ThumbMetrics => {
  const safeScreen = Math.max(1, screen)
  const span = Math.max(0, length - safeScreen)
  const pages = Math.max(1, length / safeScreen)
  const totalScreens = Math.ceil(pages)
  const ratio = span > 0 ? Math.min(1, Math.max(0, top / span)) : 0
  const safeTrack = Math.max(0, trackHeight)
  const thumbHeight = Math.min(safeTrack, Math.max(MIN_THUMB_PX, safeTrack / pages))
  const thumbY = ratio * Math.max(0, safeTrack - thumbHeight)
  const percent = Math.round(ratio * 100)
  const atEnd = span > 0 && top >= span - 2
  const currentScreen = atEnd
    ? totalScreens
    : Math.min(totalScreens, Math.round(Math.max(0, top) / safeScreen) + 1)
  return {
    pages,
    totalScreens,
    currentScreen,
    span,
    ratio,
    thumbHeight,
    thumbY,
    percent,
    restLabel: `${totalScreens} screens`,
    activeLabel: `Screen ${currentScreen} of ${totalScreens}`,
  }
}

const formatCssNumber = (value: number): string =>
  value.toFixed(4).replace(/(?:\.0+|(\.\d*?[1-9])0+)$/, '$1')

/**
 * Returns scale-safe CSS `height` and `top` expressions for the device scrollbar thumb.
 * Enforces `MIN_THUMB_PX` in screen pixels via `--inv` when zoomed out while clamping to `100%`
 * of the rail height so the thumb stays strictly inside the rail at all zoom levels.
 */
export const deviceThumbStyle = (
  top: number,
  length: number,
  screen: number,
): { height: string; top: string } => {
  const safeScreen = Number.isFinite(screen) && screen > 0 ? screen : 0
  const safeLength = Number.isFinite(length) && length > 0 ? length : 0
  const safeTop = Number.isFinite(top) ? top : 0
  const maxScroll = Math.max(0, safeLength - safeScreen)
  const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, safeTop / maxScroll)) : 0
  const screenPct = safeLength > 0 ? Math.min(100, Math.max(0, (safeScreen / safeLength) * 100)) : 100
  const height = `min(100%, max(calc(${MIN_THUMB_PX}px * var(--inv, 1)), ${formatCssNumber(screenPct)}%))`
  return {
    height,
    top: `calc(${formatCssNumber(ratio)} * (100% - ${height}))`,
  }
}

export type FullPageStepResult = {
  height: number
  done: boolean
  capped: boolean
}

/**
 * Bounded height growth for "Show full page" so boards using `100vh` cannot grow forever.
 * Starts at device height (`step = 0`), allows setting to measured height and one extra
 * re-measure step (`step < MAX_FULL_STEPS`), then stops and caps at 20 screens.
 */
export const fullPageStep = (
  currentHeight: number,
  measuredLength: number,
  deviceHeight: number,
  step: number,
): FullPageStepResult => {
  const safeDevice = Math.max(1, deviceHeight)
  const maxHeight = safeDevice * MAX_FULL_SCREENS
  const capped = measuredLength > maxHeight
  const desired = Math.max(safeDevice, Math.min(maxHeight, measuredLength))
  if (desired <= currentHeight + 1 || step >= MAX_FULL_STEPS) {
    return { height: currentHeight, done: true, capped }
  }
  return { height: desired, done: false, capped }
}

/** Counts open comment pins positioned strictly below the currently visible screen. */
export const furtherDownCount = (
  pinYs: readonly number[],
  scrollTop: number,
  screenHeight: number,
): number => {
  const bottom = scrollTop + screenHeight - 2
  let count = 0
  for (const y of pinYs) {
    if (y >= bottom) count += 1
  }
  return count
}

/** Whether a comment pin at board-local `pinY` is visible inside the current device screen. */
export const isPinVisible = (
  pinY: number,
  scrollTop: number,
  screenHeight: number,
  fullPage: boolean,
): boolean => {
  if (fullPage) return true
  return pinY >= scrollTop - 2 && pinY <= scrollTop + screenHeight + 2
}

/** Reads whether a one-time hint has already been shown in this browser. */
export const hasSeenHint = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

/** Marks a one-time hint as shown in this browser. */
export const markHintSeen = (key: string): void => {
  try {
    localStorage.setItem(key, '1')
  } catch {
    // Storage may be disabled; ignore so selection keeps working.
  }
}

type ScrollListener = (state: DeviceScrollState) => void

const scrollCache = new Map<string, DeviceScrollState>()
const contentWidthCache = new Map<string, number>()
const scrollListeners = new Map<string, Set<ScrollListener>>()
const lengthListeners = new Map<string, Set<() => void>>()

const cacheKey = (board: string, hash: string) => `${board}\0${hash}`

/** Returns the last measured rendered content width for `(board, hash)` in memory. */
export const getDeviceContentWidth = (board: string, hash: string): number | undefined =>
  contentWidthCache.get(cacheKey(board, hash))

/** Updates the cached rendered content width and returns true when the value changed. */
export const setDeviceContentWidth = (board: string, hash: string, width: number): boolean => {
  if (!Number.isFinite(width) || width <= 0) return false
  const key = cacheKey(board, hash)
  const rounded = Math.round(width)
  if (contentWidthCache.get(key) === rounded) return false
  contentWidthCache.set(key, rounded)
  return true
}

/** Returns the last known scroll state for `(board, hash)` in memory. */
export const getDeviceScroll = (board: string, hash: string): DeviceScrollState | undefined =>
  scrollCache.get(cacheKey(board, hash))

/** Updates the cached scroll state and pushes updates directly to DOM ref listeners. */
export const setDeviceScroll = (board: string, hash: string, next: DeviceScrollState): void => {
  const key = cacheKey(board, hash)
  const prev = scrollCache.get(key)
  const normalized: DeviceScrollState = {
    top: Math.max(0, Math.round(next.top)),
    length: Math.max(0, Math.round(next.length)),
    screen: Math.max(0, Math.round(next.screen)),
  }
  scrollCache.set(key, normalized)
  const wasLong = hasDeviceScroll(prev)
  const isLong = hasDeviceScroll(normalized)
  const prevTotal = prev ? Math.ceil(Math.max(1, prev.length / Math.max(1, prev.screen))) : 0
  const nextTotal = Math.ceil(Math.max(1, normalized.length / Math.max(1, normalized.screen)))
  const listeners = scrollListeners.get(board)
  if (listeners) {
    for (const listener of listeners) listener(normalized)
  }
  if (!prev || wasLong !== isLong || prevTotal !== nextTotal) {
    const structural = lengthListeners.get(board)
    if (structural) {
      for (const listener of structural) listener()
    }
  }
}

/** Subscribes to high-frequency scroll updates (thumb/label/pin DOM refs) for one board. */
export const subscribeDeviceScroll = (board: string, listener: ScrollListener): (() => void) => {
  let set = scrollListeners.get(board)
  if (!set) {
    set = new Set()
    scrollListeners.set(board, set)
  }
  set.add(listener)
  return () => {
    set?.delete(listener)
    if (set && set.size === 0) scrollListeners.delete(board)
  }
}

/** Subscribes to structural length changes (known/unknown, long/short, screen count) for one board. */
export const subscribeDeviceLength = (board: string, listener: () => void): (() => void) => {
  let set = lengthListeners.get(board)
  if (!set) {
    set = new Set()
    lengthListeners.set(board, set)
  }
  set.add(listener)
  return () => {
    set?.delete(listener)
    if (set && set.size === 0) lengthListeners.delete(board)
  }
}
