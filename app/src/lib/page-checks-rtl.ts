import type { IsolatedWorld } from './isolated-world'

export const RTL_CHECK_CODES = ['rtl-text'] as const

export type RtlCheckCode = (typeof RTL_CHECK_CODES)[number]

export type RawRtlFinding = {
  check: RtlCheckCode
  source?: string
  message: string
  fix: string
}

export type RtlCheckFlags = Record<RtlCheckCode, boolean>

/**
 * Runs right-to-left typography and direction checks in one isolated-world DOM walk.
 * Skips English/LTR boards that only contain a short Arabic sample (e.g. a language switcher).
 * Performs no DOM writes.
 */
export const runRtlChecks = (
  world: IsolatedWorld,
  flags: RtlCheckFlags,
): Promise<RawRtlFinding[]> =>
  world.run(({ flags }) => {
    if (!flags['rtl-text'] || !document.body) return []

    const RTL_LANG = /^(?:ar|he|fa|ur)(?:-[a-z0-9-]+)?$/i
    // Languages written in the Arabic script matched by AR_CHAR.
    const ARABIC_SCRIPT_LANG = /^(?:ar|fa|ur)(?:-[a-z0-9-]+)?$/i
    const AR_CHAR = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/g
    const AR_WORD = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]{2,}/g
    const LATIN_CHAR = /[A-Za-z]/g
    const QUIET_SEL = 'code, pre, svg, [dir="ltr"], [data-rtl-keep], [role="img"], .map, .leaflet-container'
    const META_TAGS = new Set(['STYLE', 'SCRIPT', 'LINK', 'TEMPLATE'])
    const MAX_WALK_NODES = 10000
    const BLOCK_TAGS = new Set([
      'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIALOG', 'DIV', 'DL', 'DT',
      'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
      'HEADER', 'HGROUP', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'SECTION', 'SUMMARY', 'TD', 'TH', 'UL',
    ])

    const sourceOf = (el: Element | null): string | undefined => {
      const stamped = el?.closest('[data-irsim-at]')
      return stamped?.getAttribute('data-irsim-at') || undefined
    }

    const snippet = (text: string, max = 36): string => {
      const compact = text.replace(/\s+/g, ' ').trim()
      return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact
    }

    const isVisible = (el: Element): boolean => {
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return false
      const s = getComputedStyle(el)
      return s.display !== 'none' && s.visibility !== 'hidden' && Number.parseFloat(s.opacity) > 0.01
    }

    const isQuiet = (el: Element): boolean => el.closest(QUIET_SEL) !== null

    const docEl = document.documentElement
    const rootTpl = document.getElementById('irsim-root') as HTMLTemplateElement | null
    const rawRoot = rootTpl?.content?.textContent ?? ''
    const htmlTagMatch = /<html\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/i.exec(rawRoot)
    const attrOf = (tag: string, name: string): string => {
      const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)
      return (m?.[1] ?? m?.[2] ?? '').trim()
    }
    // The runtime overrides <html lang dir> with the preview locale, so read the board's own tag when present.
    const docDir = htmlTagMatch
      ? attrOf(htmlTagMatch[1]!, 'dir').toLowerCase()
      : (docEl.getAttribute('dir') ?? '').trim().toLowerCase()
    const docLang = htmlTagMatch
      ? attrOf(htmlTagMatch[1]!, 'lang')
      : (docEl.getAttribute('lang') ?? '').trim()

    // Boards often wrap their content in <board>/<x-dc> or its first non-metadata child with dir/lang.
    // The runtime replaces <board>/<x-dc> with a bare shell tag, so also check its opening tag in rawRoot.
    const rawContainerMatch = /<(?:board|x-dc)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/i.exec(rawRoot)
    const rawContainerDir = rawContainerMatch ? attrOf(rawContainerMatch[1]!, 'dir').toLowerCase() : ''
    const rawContainerLang = rawContainerMatch ? attrOf(rawContainerMatch[1]!, 'lang') : ''
    const container = document.querySelector('board, x-dc') ?? document.body
    const boardRoot = Array.from(container.children).find((el) => !META_TAGS.has(el.tagName))
    const rootDir = (
      container.getAttribute('dir') ||
      rawContainerDir ||
      boardRoot?.getAttribute('dir') ||
      ''
    ).trim().toLowerCase()
    const rootLang = (
      container.getAttribute('lang') ||
      rawContainerLang ||
      boardRoot?.getAttribute('lang') ||
      ''
    ).trim()

    let arabicChars = 0
    let arabicWords = 0
    let latinChars = 0
    let walked = 0
    const arabicNodes: Array<{ el: Element; text: string }> = []

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node && walked < MAX_WALK_NODES; node = walker.nextNode()) {
      walked++
      const raw = node.textContent?.trim() ?? ''
      if (!raw) continue
      const el = node.parentElement
      if (!el || !isVisible(el)) continue
      const tag = el.tagName
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue
      if (isQuiet(el)) continue

      const arMatches = raw.match(AR_CHAR)
      const latMatches = raw.match(LATIN_CHAR)
      if (arMatches) {
        arabicChars += arMatches.length
        arabicWords += (raw.match(AR_WORD) ?? []).length
        arabicNodes.push({ el, text: raw })
      }
      if (latMatches) latinChars += latMatches.length
    }

    const effectiveLang = rootLang || docLang
    const hasRtlAttr =
      docDir === 'rtl' ||
      rootDir === 'rtl' ||
      RTL_LANG.test(docLang) ||
      RTL_LANG.test(rootLang)
    const arabicPrimary = arabicChars >= 12 && arabicWords >= 3 && arabicChars >= latinChars

    if (!hasRtlAttr && !arabicPrimary) return []

    const out: Array<{
      check: 'rtl-text'
      source?: string
      message: string
      fix: string
    }> = []

    // 1. Missing dir="rtl" or missing/wrong lang on an Arabic-primary board.
    if (arabicPrimary) {
      const inheritedRtl = !htmlTagMatch && getComputedStyle(document.body).direction === 'rtl'
      if (docDir !== 'rtl' && rootDir !== 'rtl' && !inheritedRtl) {
        out.push({
          check: 'rtl-text',
          message: 'missing dir="rtl" on an Arabic-primary board',
          fix: 'add dir="rtl" to <html> and the root element',
        })
      }
      if (!effectiveLang || !ARABIC_SCRIPT_LANG.test(effectiveLang)) {
        out.push({
          check: 'rtl-text',
          message: effectiveLang
            ? `Arabic-primary board has lang="${effectiveLang}" instead of an Arabic-script RTL lang (e.g. lang="ar")`
            : 'missing lang="ar" on an Arabic-primary board',
          fix: 'set lang="ar" (or fa/ur as appropriate) on <html> and the root element',
        })
      }
    }

    // 2. Positive letter-spacing on Arabic text breaks glyph joining.
    const reportedSpacing = new Set<Element>()
    const reportedAlign = new Set<Element>()

    const closestBlock = (el: Element): Element => {
      let cur: Element | null = el
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (BLOCK_TAGS.has(cur.tagName)) return cur
        const disp = getComputedStyle(cur).display
        if (disp === 'block' || disp === 'flex' || disp === 'grid' || disp === 'list-item' || disp === 'table-cell') {
          return cur
        }
        cur = cur.parentElement
      }
      return el
    }

    for (const { el, text } of arabicNodes) {
      if (reportedSpacing.size >= 10 && reportedAlign.size >= 10) break
      const s = getComputedStyle(el)
      const ls = s.letterSpacing
      if (ls && ls !== 'normal') {
        const px = Number.parseFloat(ls)
        if (Number.isFinite(px) && px > 0.01 && !reportedSpacing.has(el) && reportedSpacing.size < 10) {
          reportedSpacing.add(el)
          const source = sourceOf(el)
          out.push({
            check: 'rtl-text',
            ...(source ? { source } : {}),
            message: `Arabic text "${snippet(text)}" has positive letter-spacing (${ls}), which breaks glyph joining`,
            fix: 'set letter-spacing: 0 or normal on Arabic text',
          })
        }
      }

      // 3. Explicit text-align: left on Arabic/RTL text blocks.
      if (reportedAlign.size < 10) {
        const arInNode = (text.match(AR_CHAR) ?? []).length
        if (arInNode >= 2) {
          const block = closestBlock(el)
          if (!reportedAlign.has(block) && !isQuiet(block)) {
            const bs = getComputedStyle(block)
            if (bs.textAlign === 'left') {
              reportedAlign.add(block)
              const source = sourceOf(block)
              out.push({
                check: 'rtl-text',
                ...(source ? { source } : {}),
                message: `Arabic text "${snippet(text)}" is left-aligned (text-align: left)`,
                fix: 'use text-align: start instead of left',
              })
            }
          }
        }
      }
    }

    return out
  }, { flags })
