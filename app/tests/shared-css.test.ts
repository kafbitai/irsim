import { describe, expect, it } from 'vitest'
import { inlineSharedCss } from '../src/lib/shared-css.mjs'

const files = new Set(['a.css', 'ui/b.css', 'fonts/x.woff2', 'ui/my icon.svg'])

describe('inlineSharedCss', () => {
  it('points a URL that is relative to the stylesheet at the file in shared/', () => {
    expect(inlineSharedCss("src:url('./fonts/x.woff2?v=1#a')", 'a.css', files)).toBe('src:url("./shared/fonts/x.woff2?v=1#a")')
    expect(inlineSharedCss('src:url(../fonts/x.woff2)', 'ui/b.css', files)).toBe('src:url("./shared/fonts/x.woff2")')
    expect(inlineSharedCss('src:url("my icon.svg")', 'ui/b.css', files)).toBe('src:url("./shared/ui/my%20icon.svg")')
  })

  it('leaves every other URL as it is', () => {
    for (const url of ['./shared/fonts/x.woff2', './missing.png', '../../x.png', '/b/shared/a.css', '#clip', 'data:image/png;base64,AA', 'https://example.com/fonts/x.woff2', '%zz']) {
      expect(inlineSharedCss(`a{b:url(${url})}`, 'a.css', files)).toBe(`a{b:url(${url})}`)
    }
  })
})
