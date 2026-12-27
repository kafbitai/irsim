import type { Device } from '../lib/device-frame'
import type { PresetId } from './viewport'

export const TOUCH_PRESETS: readonly PresetId[] = ['phone', 'large-phone', 'tablet']

export const TOUCH_DEVICES: readonly Device[] = [
  'phone-small',
  'phone',
  'phone-large',
  'android',
  'fold-closed',
  'fold-open',
  'tablet',
]

export type TouchPref = 'on' | 'off' | null

export const touchOn = (pref: TouchPref, preset: PresetId): boolean =>
  pref === null ? TOUCH_PRESETS.includes(preset) : pref === 'on'

export const isTouchDevice = (device: Device | undefined): boolean =>
  device !== undefined && TOUCH_DEVICES.includes(device)
