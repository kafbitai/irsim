import type { PresetId } from './viewport'

export const TOUCH_PRESETS: readonly PresetId[] = ['phone', 'large-phone', 'tablet']

export type TouchPref = 'on' | 'off' | null

export const touchOn = (pref: TouchPref, preset: PresetId): boolean =>
  pref === null ? TOUCH_PRESETS.includes(preset) : pref === 'on'
