// @ts-check
/**
 * Links inside a board. `<a href="Cart.html">` (or the legacy `Cart.dc.html`) moves Play to the board `Cart`, and an `https:`
 * link opens a new tab, so the frame never loads another page. `#id` links keep their default:
 * they scroll inside the board. The canvas decides what a move means (see `use-play-links.ts`).
 */

import { boardOfHref, isExternalHref } from './board-href.js'

export { boardOfHref, isExternalHref }

/**
 * Reads a click on a link. Comment mode stops the click before it gets here, so a pick never
 * follows a link.
 * @param {Document} doc
 * @param {(type: string, details?: unknown) => void} post
 */
export const installLinks = (doc, post) => {
  doc.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return
    const target = /** @type {Element | null} */ (event.target)
    const link = target?.closest?.('a[href]')
    if (!link) return
    const href = link.getAttribute('href') ?? ''
    const board = boardOfHref(href)
    if (board) {
      event.preventDefault()
      post('navigate', { target: board })
      return
    }
    if (isExternalHref(href)) {
      event.preventDefault()
      post('open-url', { href: href.trim() })
    }
  })
}
