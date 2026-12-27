import { describe, expect, it } from 'vitest'
import { inlineSharedCss, keySharedCss, keySharedStyles, moveSharedCss } from '../src/lib/shared-css.mjs'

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

describe('moveSharedCss', () => {
  it('rewrites shared/ URLs and keeps malformed percent-encoding as it is', () => {
    const moved = moveSharedCss('.a{background:url(shared/ui/my%20icon.svg?v=1#x)}.b{background:url(shared/100%.png)}', (file) =>
      file === 'ui/my icon.svg' ? 'abc.svg' : undefined,
    )
    expect(moved).toBe('.a{background:url("abc.svg?v=1#x")}.b{background:url(shared/100%.png)}')
  })
})

describe('keySharedCss and keySharedStyles', () => {
  it('adds the board key to shared/ URLs and keeps quotes, queries and hashes', () => {
    expect(keySharedCss("src:url('./shared/fonts/x.woff2?v=1#a')", 'k1')).toBe("src:url('./shared/fonts/x.woff2?v=1&key=k1#a')")
    expect(keySharedCss('src:url("shared/fonts/x.woff2")', 'k1')).toBe('src:url("shared/fonts/x.woff2?key=k1")')
    expect(keySharedCss('src:url(/b/shared/fonts/x.woff2)', 'k1')).toBe('src:url(/b/shared/fonts/x.woff2?key=k1)')
    expect(keySharedCss('src:url(/b/at/abc/shared/fonts/x.woff2)', 'k1')).toBe('src:url(/b/at/abc/shared/fonts/x.woff2?key=k1)')
  })

  it('leaves external and non-shared URLs untouched', () => {
    for (const url of ['https://example.com/shared/x.woff2', 'data:font/woff2;base64,AA', '//cdn.example/shared/x.woff2', './fonts/x.woff2', '/other/shared/x.woff2', '#clip']) {
      expect(keySharedCss(`a{src:url(${url})}`, 'k1')).toBe(`a{src:url(${url})}`)
    }
  })

  it('only rewrites inside <style> blocks', () => {
    const html = '<a href="./shared/x.woff2">url(./shared/x.woff2)</a><style>@font-face{src:url("./shared/fonts/x.woff2")}</style>'
    expect(keySharedStyles(html, 'k1')).toBe(
      '<a href="./shared/x.woff2">url(./shared/x.woff2)</a><style>@font-face{src:url("./shared/fonts/x.woff2?key=k1")}</style>',
    )
  })
})
