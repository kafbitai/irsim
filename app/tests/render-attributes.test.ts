import { describe, expect, it } from 'vitest'
import { renderNodes } from '../public/runtime/render.js'

const attributesOf = (bound: Record<string, unknown>) => {
  const written: Record<string, string> = {}
  const element = { setAttribute: (name: string, value: string) => void (written[name] = value) }
  const names = Object.keys(bound)
  const node = {
    type: 'element',
    tag: 'button',
    ns: 'http://www.w3.org/1999/xhtml',
    attrs: names.map((name, index) => ({ name, parts: [{ path: `value${index}` }] })),
    children: [],
  }
  const scope = Object.fromEntries(names.map((name, index) => [`value${index}`, bound[name]]))
  const args = [[node], scope, { doc: { createElement: () => element } }, { container: { appendChild: () => undefined } }]
  renderNodes(...(args as unknown as Parameters<typeof renderNodes>))
  return written
}

describe('renderNodes attributes', () => {
  it('writes a boolean ARIA state as a word, so false is not the same as missing', () => {
    expect(
      attributesOf({ 'aria-checked': false, 'aria-pressed': true, 'aria-current': 'page', 'aria-label': undefined, 'aria-sort': null }),
    ).toEqual({ 'aria-checked': 'false', 'aria-pressed': 'true', 'aria-current': 'page' })
  })

  it('keeps true and false as present and missing for an HTML boolean attribute', () => {
    expect(attributesOf({ disabled: true, checked: false, hidden: true })).toEqual({ disabled: '', hidden: '' })
  })
})
