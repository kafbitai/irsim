const URL_TOKEN = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)/gi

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
