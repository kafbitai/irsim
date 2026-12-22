import dynamicIconImports from 'lucide-react/dynamicIconImports'
import { describe, expect, it } from 'vitest'
import { isLucideIcon } from '../src/lib/canvas-pages'
import { lucideNames } from '../src/lib/lucide-names'

describe('lucide icon names', () => {
  it('lists the names of the installed lucide-react; run `bun scripts/lucide-names.ts` when this fails', () => {
    expect([...lucideNames]).toEqual(Object.keys(dynamicIconImports).sort())
  })

  it('accepts current names and aliases, and refuses anything else', () => {
    for (const name of ['house', 'layout-dashboard', 'home']) expect(isLucideIcon(name)).toBe(true)
    for (const name of ['', 'Home', 'LayoutDashboard', 'layout_dashboard', 'not-an-icon', 'constructor']) {
      expect(isLucideIcon(name)).toBe(false)
    }
  })
})
