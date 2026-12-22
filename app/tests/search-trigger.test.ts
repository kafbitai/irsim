import { describe, expect, it } from 'vitest'
import { isMacPlatform, searchShortcutLabel } from '../src/canvas/search-trigger'

describe('isMacPlatform', () => {
  it('detects Apple platforms', () => {
    expect(isMacPlatform('MacIntel')).toBe(true)
    expect(isMacPlatform('macOS')).toBe(true)
    expect(isMacPlatform('iPhone')).toBe(true)
    expect(isMacPlatform('iPad')).toBe(true)
  })

  it('returns false for non-Apple platforms', () => {
    expect(isMacPlatform('Linux x86_64')).toBe(false)
    expect(isMacPlatform('Win32')).toBe(false)
    expect(isMacPlatform('')).toBe(false)
  })
})

describe('searchShortcutLabel', () => {
  it('returns platform-appropriate shortcut hint', () => {
    expect(searchShortcutLabel(true)).toBe('⌘K')
    expect(searchShortcutLabel(false)).toBe('Ctrl K')
  })
})
