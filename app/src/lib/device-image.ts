import { type Device, type DeviceTurn, deviceBodyOf, deviceSpec } from './device-frame'

export const MAX_COPY_FULL_SCREENS = 5

export type ImageCopyMode = 'device' | 'screen' | 'full'

export type FullPageCopyState =
  | { kind: 'short' }
  | { kind: 'allowed'; screens: number; height: number }
  | { kind: 'too-long'; screens: number; max: number }

/**
 * Decides whether "Copy full page" is omitted (short), offered (<= 5 screens),
 * or disabled with an explanation (> 5 screens).
 */
export function fullPageCopyState(
  scrollLength: number | undefined,
  screenHeight: number,
): FullPageCopyState {
  if (
    scrollLength === undefined ||
    !Number.isFinite(scrollLength) ||
    !Number.isFinite(screenHeight) ||
    screenHeight <= 0 ||
    scrollLength - screenHeight < 1
  ) {
    return { kind: 'short' }
  }
  const screens = Math.ceil(scrollLength / screenHeight)
  if (screens > MAX_COPY_FULL_SCREENS) {
    return { kind: 'too-long', screens, max: MAX_COPY_FULL_SCREENS }
  }
  return { kind: 'allowed', screens, height: Math.round(scrollLength) }
}

export type ImageDimensions = {
  width: number
  height: number
  /** Offset from the outer image top-left to the inner board screen (0,0). */
  offsetX: number
  offsetY: number
}

/** Computes the exact pixel dimensions for a board image in the requested mode. */
export function imageSizeForMode(
  mode: ImageCopyMode,
  width: number,
  height: number,
  device: Device,
  turn?: DeviceTurn | null,
  fullHeight?: number,
): ImageDimensions {
  if (mode === 'full') {
    const cap = height * MAX_COPY_FULL_SCREENS
    const targetHeight =
      fullHeight !== undefined && Number.isFinite(fullHeight) && fullHeight > height
        ? Math.min(Math.round(fullHeight), cap)
        : height
    return { width, height: targetHeight, offsetX: 0, offsetY: 0 }
  }
  if (mode === 'device') {
    const body = deviceBodyOf(device, width, height, turn ?? undefined)
    if (body) {
      return {
        width: Math.ceil(body.outer.width),
        height: Math.ceil(body.outer.height),
        offsetX: Math.round(-body.outer.x),
        offsetY: Math.round(-body.outer.y),
      }
    }
  }
  return { width, height, offsetX: 0, offsetY: 0 }
}

/** Human-readable device subtitle for "Copy as image" (e.g. "With the phone"). */
export function deviceCopyNote(device: Device): string {
  const spec = deviceSpec(device)
  if (!spec) return ''
  return `With the ${spec.label.toLowerCase()}`
}

/** Parses `?mode=` on the board image route. Defaults to `'device'` when the board has a device. */
export function parseImageMode(raw: string | null, hasDevice: boolean): ImageCopyMode {
  if (raw === 'screen' || raw === 'full' || raw === 'device') {
    return raw === 'device' && !hasDevice ? 'screen' : raw
  }
  return hasDevice ? 'device' : 'screen'
}
