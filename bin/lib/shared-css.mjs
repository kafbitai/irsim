const URL_TOKEN = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)/gi
const STYLE_TAG = /(<style(?:\s[^>]*)?>)([\s\S]*?)(<\/style>)/gi

/**
 * The CSS of the file `path` of `shared/`, for a `<style>` in a board. There a browser resolves a
 * relative `url()` against the board, not against the file it was written in, so a URL that names a
 * file next to `path` is rewritten to `./shared/<file>`. `files` holds the paths in `shared/`. Any
 * other URL stays, so `./shared/<file>` keeps working.
 */
export const inlineSharedCss = (css, path, files) =>
  css.replace(URL_TOKEN, (token, double, single, bare) => {
    const reference = double ?? single ?? bare
    if (!reference || /^(?:[a-z][a-z0-9+.-]*:|[/#?])/i.test(reference)) return token
    try {
      const url = new URL(reference, `http://irsim/shared/${path.split('/').map(encodeURIComponent).join('/')}`)
      if (!url.pathname.startsWith('/shared/')) return token
      const file = decodeURIComponent(url.pathname.slice('/shared/'.length))
      return files.has(file) ? `url(".${url.pathname}${url.search}${url.hash}")` : token
    } catch {
      return token
    }
  })

/** Gives each URL of a file in `shared/` the address `addressOf(<file>)`, for CSS that is not next to `shared/`. */
export const moveSharedCss = (css, addressOf) =>
  css.replace(URL_TOKEN, (token, double, single, bare) => {
    const [, path, rest] = /^(?:\.\/)?shared\/([^?#]+)(.*)$/s.exec(double ?? single ?? bare ?? '') ?? []
    if (!path) return token
    try {
      const address = addressOf(decodeURIComponent(path))
      return address ? `url("${address}${rest}")` : token
    } catch {
      return token
    }
  })

/**
 * Adds `?key=<key>` to CSS `url()` references that point into `shared/` so a board with an opaque
 * origin (`null`) can load shared fonts from this server (browsers omit `Referer` on CORS font requests).
 */
export const keySharedCss = (css, key) =>
  css.replace(URL_TOKEN, (token, double, single, bare) => {
    const reference = double ?? single ?? bare
    if (!reference || /^(?:[a-z][a-z0-9+.-]*:|\/\/|[#?])/i.test(reference)) return token
    const hashAt = reference.indexOf('#')
    const hash = hashAt >= 0 ? reference.slice(hashAt) : ''
    const beforeHash = hashAt >= 0 ? reference.slice(0, hashAt) : reference
    const queryAt = beforeHash.indexOf('?')
    const path = queryAt >= 0 ? beforeHash.slice(0, queryAt) : beforeHash
    const query = queryAt >= 0 ? beforeHash.slice(queryAt + 1) : ''
    if (!/^(?:\.\/)?shared\//.test(path) && !/^\/b\/(?:at\/[^/]+\/)?shared\//.test(path)) return token
    const params = new URLSearchParams(query)
    params.set('key', key)
    const quote = double !== undefined ? '"' : single !== undefined ? "'" : ''
    return `url(${quote}${path}?${params.toString()}${hash}${quote})`
  })

/** Adds `?key=<key>` to `shared/` URLs inside `<style>` elements of a board document. */
export const keySharedStyles = (html, key) =>
  html.replace(STYLE_TAG, (_, open, css, close) => `${open}${keySharedCss(css, key)}${close}`)
