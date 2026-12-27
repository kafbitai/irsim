export type DeviceId =
  | 'phone-small'
  | 'phone'
  | 'phone-large'
  | 'android'
  | 'fold-closed'
  | 'fold-open'
  | 'tablet'
  | 'laptop'

export type Device = DeviceId | 'none'

export type DeviceTurn = 'landscape'

export type DeviceCam = 'pill' | 'hole' | 'side' | 'bezel' | 'none'
export type DeviceKeys = 'both' | 'right' | 'none'

export type DeviceSpec = {
  id: DeviceId
  label: string
  width: number
  height: number
  side: number
  strip: number
  r: number
  cam: DeviceCam
  keys: DeviceKeys
  spine: number
  hinge: boolean
  deck: boolean
}

export type DeviceListItem = DeviceSpec | { id: 'none'; label: string }

export type BodyRect = { x: number; y: number; width: number; height: number }

export type DeviceBody = {
  spec: DeviceSpec
  turned: boolean
  slim: boolean
  ring: number
  side: number
  spine: number
  top: number
  left: number
  pad: number
  glass: BodyRect
  glassRadius: string
  shell: BodyRect
  shellRadius: string
  deck: BodyRect | null
  outer: BodyRect & { radius: number }
  keys: BodyRect[]
  cam: BodyRect | null
  eye: { x: number; y: number } | null
  strip: { height: number; pad: number } | null
  hinge: boolean
  titleOffset: number
}

export const DEVICE_IDS: readonly Device[]
export const DEVICE_SPECS: Record<DeviceId, DeviceSpec>
export const DEVICE_LIST: readonly DeviceListItem[]
export const DEVICE_ERROR: string

export function isDevice(value: unknown): value is Device
export function isTurn(value: unknown): value is DeviceTurn
export function deviceOf(flag: unknown, width: number, height: number): Device
export function deviceSpec(device: unknown): DeviceSpec | null
export function deviceSize(device: unknown, turn?: unknown): { width: number; height: number } | null
export function effectiveTurn(device: unknown, turn: unknown): DeviceTurn | undefined
export function buildBoardSize(
  entry: { device?: unknown; width?: unknown; height?: unknown } | undefined,
  meta: { width?: unknown; height?: unknown } | undefined,
  fallback?: { width: number; height: number },
): { width: number; height: number }
export function deviceBodyOf(
  device: unknown,
  width: number,
  height: number,
  turn?: unknown,
): DeviceBody | null

export function bodyRoom(
  entry: { device?: unknown; width: number; height: number; turn?: unknown } | undefined,
): { left: number; right: number; top: number; bottom: number }
export function drawnBoardRect(
  board: { x: number; y: number; width: number; height: number; device?: unknown; turn?: unknown },
  titleBar?: number,
): BodyRect
