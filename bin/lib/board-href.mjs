// @ts-check
/**
 * What a link inside a board opens. Play, the layout engine and `irsim lint` all read links with
 * this file. `app/public/runtime/board-href.js`, `app/src/lib/board-href.mjs` and
 * `bin/lib/board-href.mjs` hold identical bytes, because a frame, the app and the CLI load it from
 * different folders.
 */

const BOARD_LINK = /(?:^|\/)([A-Za-z][A-Za-z0-9]*)(?:\.dc)?\.html$/
const EXTERNAL = /^(?:https?:|mailto:|tel:)/i
// `https://site/Cart.html` or `//site/Cart.dc.html` is another site, not a board.
const OTHER_ORIGIN = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i
// The canvas server answers for the files of `design/shared/` at this path.
const SHARED_FILE = /^(?:\.\/|\/b\/)?shared\//

/**
 * @param {string} href
 * @returns {string}
 */
const pathOf = (href) => href.trim().split(/[?#]/)[0] ?? ''

/**
 * The board an `href` points at, or `null`. The href is relative to the board or starts at the
 * canvas root (`/sub/Cart.html`); only the file name picks the board, because irsim keeps every
 * board in one folder.
 * @param {string} href
 * @returns {string | null}
 */
export const boardOfHref = (href) => {
  const path = pathOf(href)
  if (OTHER_ORIGIN.test(path)) return null
  return BOARD_LINK.exec(path)?.[1] ?? null
}

/**
 * @param {string} href
 * @returns {boolean}
 */
export const isExternalHref = (href) => EXTERNAL.test(href.trim())

/**
 * True for a path that is no board, such as `/admin/settings`: Play leaves the click to the
 * browser, and the frame leaves the board, most often for a 404 page. `#id` and `?query` stay on the board.
 * @param {string} href
 * @returns {boolean}
 */
export const isAppRoute = (href) => {
  const path = pathOf(href)
  return path !== '' && !OTHER_ORIGIN.test(path) && !SHARED_FILE.test(path) && boardOfHref(href) === null
}
