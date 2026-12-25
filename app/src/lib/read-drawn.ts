import type { Page } from 'playwright-core'
import type { Drawn } from './area-names'

const MOST = 5000

/** Lists what a rendered board draws, for `nameAreas`. The function runs inside the page. */
export const readDrawn = (page: Page): Promise<Drawn[]> =>
  page.evaluate((most) => {
    const clean = (text: string | null | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim()
    const found: Drawn[] = []
    const visit = (element: Element, path: string): void => {
      if (found.length >= most) return
      const style = getComputedStyle(element)
      if (style.display === 'none') return
      const nodes = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE)
      const text = clean(nodes.map((node) => node.textContent).join(' '))
      const field = element.matches('input, textarea, select') ? (element as HTMLInputElement) : null
      const border = `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor} ${style.borderBottomWidth} ${style.borderBottomColor}`
      const bare =
        /^(?:transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor) &&
        style.backgroundImage === 'none' &&
        Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth) === 0
      let box = element.getBoundingClientRect()
      if (text && bare) {
        // A line of text is as wide as its column. What it draws is only its words.
        const range = document.createRange()
        range.selectNodeContents(element)
        box = range.getBoundingClientRect()
      }
      if (box.width > 0 && box.height > 0 && style.visibility !== 'hidden') {
        found.push({
          path,
          tag: element.tagName.toLowerCase(),
          text: field ? clean(field.value || field.getAttribute('placeholder')) : text,
          label: (
            clean(element.getAttribute('aria-label') ?? element.getAttribute('alt')) ||
            clean(field?.getAttribute('placeholder')) ||
            clean((element as HTMLElement).innerText)
          ).slice(0, 200),
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height),
          fill: `${style.backgroundColor} ${style.backgroundImage}`,
          border,
          corners: style.borderRadius,
          opacity: style.opacity,
          color: style.color,
          weight: style.fontWeight,
          textSize: style.fontSize,
        })
      }
      // The shapes of an icon have no name of their own.
      if (element.tagName.toLowerCase() === 'svg') return
      ;[...element.children].forEach((child, index) => visit(child, `${path}.${index}`))
    }
    ;[...document.body.children].forEach((child, index) => visit(child, String(index)))
    return found
  }, MOST)
