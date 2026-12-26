import { describe, expect, it } from 'vitest'
import { failureOf, reportOf, stageOf, themedSrc } from '../src/canvas/changes/model'

describe('the stage of the change views', () => {
  it('marks the part only one version has', () => {
    const strips = (before: [number, number], after: [number, number]) =>
      stageOf({ width: before[0], height: before[1] }, { width: after[0], height: after[1] }).strips.map(({ text }) => text)
    expect(strips([720, 520], [720, 576])).toEqual(['Only in the new version: 56 px at the bottom'])
    expect(strips([400, 520], [300, 520])).toEqual(['Only in the old version: 100 px on the right'])
    expect(strips([400, 520], [400, 520])).toEqual([])
  })

  it('adds the theme to an address with and without a query', () => {
    expect(themedSrc('/b/Home?h=1', 'dark')).toBe('/b/Home?h=1&theme=dark')
    expect(themedSrc('/b/at/abc/Home', 'dark')).toBe('/b/at/abc/Home?theme=dark')
  })

  it('fails on an import only the old version misses', () => {
    const report = (...names: string[]) =>
      reportOf({ type: 'ready', details: { problems: names.map((name) => ({ message: `import ${name} was not found` })) } }) ?? undefined
    expect(failureOf(report('Gone'), report())?.text).toContain('Gone')
    expect(failureOf(report('Gone'), report('Gone'))).toBeNull()
    expect(reportOf({ type: 'scroll' })).toBeNull()
  })
})
