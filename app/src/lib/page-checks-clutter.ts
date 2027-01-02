import type { IsolatedWorld } from './isolated-world'

export const CLUTTER_CHECK_CODES = [
  'crowded-item',
  'group-spacing',
  'uneven-cards',
  'highlight-padding',
  'line-end',
  'crowded-area',
  'accent-count',
  'squeezed-text',
  'ragged-inset',
  'label-beside-tall-box',
  'crushed-bar',
  'rounded-sticky',
  'nested-radius',
  'line-measure',
] as const

export const MOTION_CHECK_CODE = 'motion-reduced' as const

export type ClutterCheckCode = (typeof CLUTTER_CHECK_CODES)[number]
export type MotionCheckCode = typeof MOTION_CHECK_CODE

export type RawClutterFinding = {
  check: ClutterCheckCode | MotionCheckCode
  source?: string
  message: string
  fix: string
}

export type ClutterCheckFlags = Record<ClutterCheckCode, boolean>

/**
 * Measures clutter, spacing, alignment, highlight padding, connector lines,
 * area density, and strong color repetition in one isolated-world DOM walk.
 * Performs no DOM writes.
 */
export const runClutterChecks = (
  world: IsolatedWorld,
  flags: ClutterCheckFlags,
  opts: { isPhone?: boolean } = {},
): Promise<RawClutterFinding[]> =>
  world.run(
    ({ flags, isPhone }) => {
      const CHART_RE = /\b(?:chart|axis|axes|graph|plot|sparkline|heat-?map|grid-?line|divider|separator)\b/i
      const SVG_PRIMITIVES = 'line, rect, circle, ellipse, path, polyline, polygon'
      const out: Array<{
        check:
          | 'crowded-item'
          | 'group-spacing'
          | 'uneven-cards'
          | 'highlight-padding'
          | 'line-end'
          | 'crowded-area'
          | 'accent-count'
          | 'squeezed-text'
          | 'ragged-inset'
          | 'label-beside-tall-box'
          | 'crushed-bar'
          | 'rounded-sticky'
          | 'nested-radius'
          | 'line-measure'
        source?: string
        message: string
        fix: string
      }> = []

      const styleCache = new Map<Element, CSSStyleDeclaration>()
      const rectCache = new Map<Element, DOMRect>()
      const hiddenCache = new Map<Element, boolean>()
      const scaledCache = new Map<Element, boolean>()
      const chartCache = new Map<Element, boolean>()
      const boxCache = new Map<Element, boolean>()
      const bgCache = new Map<Element | null, string>()

      const getStyle = (el: Element): CSSStyleDeclaration => {
        let s = styleCache.get(el)
        if (!s) {
          s = getComputedStyle(el)
          styleCache.set(el, s)
        }
        return s
      }

      const getRect = (el: Element): DOMRect => {
        let r = rectCache.get(el)
        if (!r) {
          r = el.getBoundingClientRect()
          rectCache.set(el, r)
        }
        return r
      }

      const sourceOf = (el: Element | null): string | undefined => {
        const stamped = el?.closest('[data-irsim-at]')
        return stamped?.getAttribute('data-irsim-at') || undefined
      }

      const labelOf = (el: Element): string => {
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
        if (text) return `"${text.length > 36 ? `${text.slice(0, 35)}…` : text}"`
        const aria = el.getAttribute('aria-label')?.trim()
        if (aria) return `"${aria}"`
        return `<${el.tagName.toLowerCase()}>`
      }

      const parseRgba = (raw: string): [number, number, number, number] | null => {
        const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i.exec(raw)
        if (!m) return null
        return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
      }

      const isTransparent = (bg: string): boolean => {
        if (!bg || bg === 'transparent') return true
        const rgba = parseRgba(bg)
        return rgba !== null && rgba[3] <= 0.01
      }

      const hasBorder = (s: CSSStyleDeclaration): boolean =>
        (Number.parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none' && !isTransparent(s.borderTopColor)) ||
        (Number.parseFloat(s.borderRightWidth) > 0 && s.borderRightStyle !== 'none' && !isTransparent(s.borderRightColor)) ||
        (Number.parseFloat(s.borderBottomWidth) > 0 && s.borderBottomStyle !== 'none' && !isTransparent(s.borderBottomColor)) ||
        (Number.parseFloat(s.borderLeftWidth) > 0 && s.borderLeftStyle !== 'none' && !isTransparent(s.borderLeftColor))

      const hasRadius = (s: CSSStyleDeclaration): boolean =>
        Number.parseFloat(s.borderTopLeftRadius) > 0 ||
        Number.parseFloat(s.borderTopRightRadius) > 0 ||
        Number.parseFloat(s.borderBottomRightRadius) > 0 ||
        Number.parseFloat(s.borderBottomLeftRadius) > 0

      const isBox = (s: CSSStyleDeclaration): boolean =>
        !isTransparent(s.backgroundColor) || hasBorder(s) || hasRadius(s)

      const isElBox = (el: Element): boolean => {
        let cached = boxCache.get(el)
        if (cached === undefined) {
          cached = isBox(getStyle(el))
          boxCache.set(el, cached)
        }
        return cached
      }

      const isHidden = (el: Element): boolean => {
        let cached = hiddenCache.get(el)
        if (cached !== undefined) return cached
        const parent = el.parentElement
        if (parent && parent !== document.documentElement && isHidden(parent)) {
          hiddenCache.set(el, true)
          return true
        }
        const s = getStyle(el)
        if (s.display === 'none' || s.visibility === 'hidden' || Number.parseFloat(s.opacity) === 0) {
          hiddenCache.set(el, true)
          return true
        }
        const r = getRect(el)
        const srOnly =
          (r.width <= 1 && r.height <= 1) ||
          s.clip === 'rect(0px, 0px, 0px, 0px)' ||
          Boolean(s.clipPath && s.clipPath.includes('inset(50%')) ||
          el.classList.contains('sr-only')
        cached = r.width <= 0 || r.height <= 0 || srOnly
        hiddenCache.set(el, cached)
        return cached
      }

      // Skip descendants of scaled-down miniatures so their tiny UI text is not flagged.
      const isInScaledDown = (el: Element): boolean => {
        let cached = scaledCache.get(el)
        if (cached !== undefined) return cached
        const s = getStyle(el)
        let scaled = false
        if (s.transform && s.transform.startsWith('matrix(')) {
          const parts = s.transform.slice(7, -1).split(',').map((v) => Number.parseFloat(v.trim()))
          if (parts.length >= 4) {
            const sx = Math.hypot(parts[0]!, parts[1]!)
            const sy = Math.hypot(parts[2]!, parts[3]!)
            if (sx < 0.8 || sy < 0.8) scaled = true
          }
        }
        if (!scaled && el.parentElement && el.parentElement !== document.documentElement) {
          scaled = isInScaledDown(el.parentElement)
        }
        scaledCache.set(el, scaled)
        return scaled
      }

      const isInChartContext = (el: Element): boolean => {
        let cached = chartCache.get(el)
        if (cached !== undefined) return cached
        const role = el.getAttribute('role') ?? ''
        const aria = el.getAttribute('aria-label') ?? ''
        const cls = typeof el.className === 'string' ? el.className : ''
        const id = el.id ?? ''
        let hit =
          role === 'img' ||
          CHART_RE.test(aria) ||
          CHART_RE.test(cls) ||
          CHART_RE.test(id)
        if (!hit && el.parentElement && el.parentElement !== document.documentElement) {
          hit = isInChartContext(el.parentElement)
        }
        chartCache.set(el, hit)
        return hit
      }

      const effectiveBg = (el: Element | null): string => {
        if (!el || el === document.documentElement) return 'rgb(255, 255, 255)'
        const cached = bgCache.get(el)
        if (cached !== undefined) return cached
        const bg = getStyle(el).backgroundColor
        const resolved = !isTransparent(bg) ? bg : effectiveBg(el.parentElement)
        bgCache.set(el, resolved)
        return resolved
      }

      const sameBg = (a: string, b: string): boolean => {
        const ra = parseRgba(a)
        const rb = parseRgba(b)
        if (!ra || !rb) return a === b
        return (
          Math.abs(ra[0] - rb[0]) <= 2 &&
          Math.abs(ra[1] - rb[1]) <= 2 &&
          Math.abs(ra[2] - rb[2]) <= 2 &&
          Math.abs(ra[3] - rb[3]) <= 0.05
        )
      }

      const rgbToHsl = (r: number, g: number, b: number): [number, number, number] => {
        const rn = r / 255
        const gn = g / 255
        const bn = b / 255
        const max = Math.max(rn, gn, bn)
        const min = Math.min(rn, gn, bn)
        const l = (max + min) / 2
        if (max === min) return [0, 0, l]
        const d = max - min
        const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
        let h = 0
        if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
        else if (max === gn) h = (bn - rn) / d + 2
        else h = (rn - gn) / d + 4
        return [h / 6, s, l]
      }

      const colorHex = (rgba: [number, number, number, number]): string =>
        `#${[rgba[0], rgba[1], rgba[2]].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`

      const isStrongColor = (raw: string): [number, number, number, number] | null => {
        const rgba = parseRgba(raw)
        if (!rgba || rgba[3] < 0.5) return null
        const [, s, l] = rgbToHsl(rgba[0], rgba[1], rgba[2])
        if (s < 0.45 || l < 0.15 || l > 0.85) return null
        return rgba
      }

      const hasDirectText = (el: Element): boolean => {
        for (let i = 0; i < el.childNodes.length; i++) {
          const n = el.childNodes[i]!
          if (n.nodeType === 3 && (n.textContent ?? '').trim() !== '') return true
        }
        return false
      }

      const frameW = document.documentElement.clientWidth || window.innerWidth
      const frameH = document.documentElement.clientHeight || window.innerHeight
      const maxDocW = Math.max(frameW, document.documentElement.scrollWidth || 0)
      const maxDocH = Math.max(frameH, document.documentElement.scrollHeight || 0)

      const textEls: Array<{ el: Element; r: DOMRect; fontSize: string; fontWeight: string }> = []
      const textElMeta = new Map<Element, { fontSize: string; fontWeight: string }>()
      const boxRects: Array<{ el: Element; r: DOMRect }> = []
      const areaBoxes: Array<{ r: DOMRect }> = []
      const containerCandidates: Element[] = []
      const stickyElements: Element[] = []
      const accentCounts = new Map<string, Set<Element>>()
      const lineCandidates: Array<{
        el: Element
        x1: number
        y1: number
        x2: number
        y2: number
        label: string
      }> = []

      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const el = node as Element
        const tag = el.tagName.toLowerCase()
        if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'template') continue
        if (isHidden(el) || isInScaledDown(el)) continue
        const r = getRect(el)
        const s = getStyle(el)
        const isPageRoot =
          el === document.body || (r.width >= frameW * 0.9 && r.height >= frameH * 0.9)

        if (el.children.length >= 2 && !el.closest('svg')) {
          containerCandidates.push(el)
        }
        if (s.position === 'fixed' || s.position === 'sticky') stickyElements.push(el)

        const directText = hasDirectText(el)
        if (directText && tag !== 'svg') {
          textEls.push({ el, r, fontSize: s.fontSize, fontWeight: s.fontWeight })
          textElMeta.set(el, { fontSize: s.fontSize, fontWeight: s.fontWeight })
        }

        const boxed = isElBox(el)
        if (boxed && !isPageRoot) {
          if (r.width >= 20 && r.height >= 20) {
            boxRects.push({ el, r })
          }
          if (r.width >= 8 && r.height >= 8 && r.width < frameW * 0.9) {
            areaBoxes.push({ r })
          }
        }

        // highlight-padding: inline or inline-block background behind words with < 3px horizontal padding.
        if (
          flags['highlight-padding'] &&
          (s.display === 'inline' || s.display === 'inline-block') &&
          !isTransparent(s.backgroundColor) &&
          !sameBg(s.backgroundColor, effectiveBg(el.parentElement))
        ) {
          const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
          if (text.length >= 2) {
            const padX = (Number.parseFloat(s.paddingLeft) || 0) + (Number.parseFloat(s.paddingRight) || 0)
            if (padX < 3) {
              const source = sourceOf(el)
              out.push({
                check: 'highlight-padding',
                ...(source ? { source } : {}),
                message: `highlight ${labelOf(el)} has ${Math.round(padX * 10) / 10} px horizontal padding in total (needs at least 3 px)`,
                fix: 'add horizontal padding (for example padding: 0 4px) so letters do not touch the edge',
              })
            }
          }
        }

        // line-end candidates: thin HTML elements and standalone SVG lines.
        if (flags['line-end'] && !isInChartContext(el)) {
          if (tag === 'line' && 'ownerSVGElement' in el && (el as SVGElement).ownerSVGElement) {
            const svg = (el as SVGElement).ownerSVGElement!
            const sr = getRect(svg)
            if (sr.width > 32 || sr.height > 32) {
              const primCount = svg.querySelectorAll(SVG_PRIMITIVES).length
              if (!isInChartContext(svg) && primCount <= 8) {
                const x1Attr = Number.parseFloat(el.getAttribute('x1') ?? '0')
                const y1Attr = Number.parseFloat(el.getAttribute('y1') ?? '0')
                const x2Attr = Number.parseFloat(el.getAttribute('x2') ?? '0')
                const y2Attr = Number.parseFloat(el.getAttribute('y2') ?? '0')
                const vb = svg.viewBox?.baseVal
                const sx = vb && vb.width > 0 ? sr.width / vb.width : 1
                const sy = vb && vb.height > 0 ? sr.height / vb.height : 1
                const ox = vb ? vb.x : 0
                const oy = vb ? vb.y : 0
                const x1 = sr.left + (x1Attr - ox) * sx
                const y1 = sr.top + (y1Attr - oy) * sy
                const x2 = sr.left + (x2Attr - ox) * sx
                const y2 = sr.top + (y2Attr - oy) * sy
                if (Math.hypot(x2 - x1, y2 - y1) >= 12) {
                  lineCandidates.push({ el, x1, y1, x2, y2, label: '<line>' })
                }
              }
            }
          } else if (tag !== 'hr' && tag !== 'svg' && !el.closest('svg')) {
            const isHoriz = r.height <= 3 && r.width >= 12
            const isVert = r.width <= 3 && r.height >= 12
            // Only treat positioned connector lines (not flex/grid dividers or rounded mock bars) as line-end candidates.
            const isConnector =
              (s.position === 'absolute' || s.position === 'fixed') &&
              !hasRadius(s) &&
              !(el.parentElement && getStyle(el.parentElement).display.includes('flex') && r.width <= 2)
            if ((isHoriz || isVert) && isConnector && (!isTransparent(s.backgroundColor) || hasBorder(s))) {
              if (isHoriz) {
                const cy = (r.top + r.bottom) / 2
                lineCandidates.push({ el, x1: r.left, y1: cy, x2: r.right, y2: cy, label: labelOf(el) })
              } else {
                const cx = (r.left + r.right) / 2
                lineCandidates.push({ el, x1: cx, y1: r.top, x2: cx, y2: r.bottom, label: labelOf(el) })
              }
            }
          }
        }

      // accent-count: strong saturated colors on visible elements.
        if (flags['accent-count'] && !isPageRoot && !el.closest('svg')) {
          const seenForEl = new Set<string>()
          const recordColor = (raw: string) => {
            const rgba = isStrongColor(raw)
            if (!rgba) return
            const hex = colorHex(rgba)
            if (seenForEl.has(hex)) return
            seenForEl.add(hex)
            let set = accentCounts.get(hex)
            if (!set) {
              set = new Set()
              accentCounts.set(hex, set)
            }
            set.add(el)
          }
          if (!isTransparent(s.backgroundColor)) recordColor(s.backgroundColor)
          if (hasBorder(s)) recordColor(s.borderTopColor)
          if (directText) {
            const parentColor = el.parentElement ? getStyle(el.parentElement).color : ''
            if (s.color !== parentColor) recordColor(s.color)
          }
        }
      }

      // Container checks: crowded-item, uneven-cards, group-spacing.
      const needContainers = flags['crowded-item'] || flags['uneven-cards'] || flags['group-spacing']
      if (needContainers) {
        const classTokens = (el: Element): string[] => {
          const raw = typeof el.className === 'string' ? el.className : ''
          return raw.split(/\s+/).filter(Boolean)
        }
        const sameKind = (a: Element, b: Element): boolean => {
          if (a.tagName !== b.tagName) return false
          const ca = classTokens(a)
          const cb = classTokens(b)
          if (ca.length > 0 && cb.length > 0) return ca.some((c) => cb.includes(c))
          const ra = a.getAttribute('role')
          const rb = b.getAttribute('role')
          return Boolean(ra && ra === rb)
        }
        const POPOVER_ROLES = new Set(['menu', 'menubar', 'listbox', 'dialog', 'alertdialog', 'tablist', 'toolbar'])
        const isListContainer = (el: Element): boolean => {
          const tag = el.tagName.toLowerCase()
          if (tag === 'ul' || tag === 'ol') return el.children.length >= 3
          if (el.querySelectorAll('[role="menuitem"], [role="option"], :scope > li').length >= 3) return true
          let divided = 0
          for (let i = 0; i < el.children.length; i++) {
            const cs = getStyle(el.children[i]!)
            if (Number.parseFloat(cs.borderTopWidth) > 0 || Number.parseFloat(cs.borderBottomWidth) > 0) {
              divided += 1
            }
          }
          return divided >= 3
        }
        const reportedCrowded = new Set<Element>()
        const reportedUneven = new Set<Element>()
        const reportedSpacing = new Set<Element>()
        const realPhone = Boolean(isPhone) && frameH >= 600

        for (const parent of containerCandidates) {
          const children = [...parent.children].filter(
            (c) =>
              c.tagName !== 'SCRIPT' &&
              c.tagName !== 'STYLE' &&
              !isHidden(c) &&
              getStyle(c).position !== 'absolute' &&
              getStyle(c).position !== 'fixed',
          )
          if (children.length < 2) continue

          const ps = getStyle(parent)
          const boxedChildren = children.filter((c) => {
            const r = getRect(c)
            if (r.width < 80 || r.height < 40 || !isElBox(c)) return false
            const role = c.getAttribute('role') ?? ''
            if (POPOVER_ROLES.has(role)) return false
            if (isListContainer(c)) return false
            return true
          })

          // crowded-item
          if (flags['crowded-item'] && boxedChildren.length >= 2 && !reportedCrowded.has(parent)) {
            const repeated = boxedChildren.filter((c, _, arr) => arr.some((o) => o !== c && sameKind(c, o)))
            if (repeated.length >= 2) {
              const firstR = getRect(repeated[0]!)
              const secondR = getRect(repeated[1]!)
              const isSideBySide = Math.abs(firstR.top - secondR.top) <= 12
              const isWholePanels = isSideBySide && firstR.width >= 200 && firstR.height >= frameH * 0.5
              if (!isWholePanels) {
                for (const card of repeated) {
                  const cr = getRect(card)
                  const cardTexts: Array<{ fontSize: string; fontWeight: string }> = []
                  const subNodes = card.querySelectorAll('*')
                  for (let si = 0; si < subNodes.length; si++) {
                    const meta = textElMeta.get(subNodes[si]!)
                    if (meta) cardTexts.push(meta)
                  }
                  const tooManyTexts = cardTexts.length > 12
                  const tooTallPhone = realPhone && cr.height > frameH * 0.5
                  if (!tooManyTexts && !tooTallPhone) continue

                  const actions = card.querySelectorAll('button, a[href], [role="button"], [role="link"]').length
                  const buckets = new Map<string, number>()
                  for (const t of cardTexts) {
                    const key = `${t.fontSize}/${t.fontWeight}`
                    buckets.set(key, (buckets.get(key) ?? 0) + 1)
                  }
                  let maxSame = 0
                  let maxStyle = ''
                  for (const [k, count] of buckets) {
                    if (count > maxSame) {
                      maxSame = count
                      maxStyle = k
                    }
                  }
                  const reasons: string[] = []
                  if (tooManyTexts) reasons.push(`${cardTexts.length} texts`)
                  if (tooTallPhone) reasons.push(`${Math.round(cr.height)} px tall on a ${frameH} px phone`)
                  const details = [
                    `${actions} ${actions === 1 ? 'action' : 'actions'}`,
                    ...(maxSame > 1 ? [`${maxSame} texts at ${maxStyle}`] : []),
                  ].join(', ')
                  const source = sourceOf(card)
                  reportedCrowded.add(parent)
                  out.push({
                    check: 'crowded-item',
                    ...(source ? { source } : {}),
                    message: `repeated card has ${reasons.join(' and ')} (${details})`,
                    fix: 'move secondary fields and repeated actions into a detail view or menu so at most 12 texts remain',
                  })
                  break
                }
              }
            }
          }

          // uneven-cards
          if (flags['uneven-cards'] && boxedChildren.length >= 2 && !reportedUneven.has(parent)) {
            const isCssColumns = ps.columnCount !== 'auto' && Number.parseInt(ps.columnCount, 10) > 1
            if (!isCssColumns) {
              // Detect JS/flex masonry where cards stack vertically inside shared horizontal columns.
              let hasMasonryColumn = false
              for (let i = 0; i < boxedChildren.length && !hasMasonryColumn; i++) {
                const a = getRect(boxedChildren[i]!)
                for (let j = i + 1; j < boxedChildren.length; j++) {
                  const b = getRect(boxedChildren[j]!)
                  const horizOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left)
                  if (horizOverlap > Math.min(a.width, b.width) * 0.5 && Math.abs(a.top - b.top) > 12) {
                    hasMasonryColumn = true
                    break
                  }
                }
              }
              if (!hasMasonryColumn) {
                const rows: Element[][] = []
                for (const card of boxedChildren) {
                  const cr = getRect(card)
                  if (cr.width < 100) continue
                  const row = rows.find((g) => Math.abs(getRect(g[0]!).top - cr.top) <= 8)
                  if (row) row.push(card)
                  else rows.push([card])
                }
                for (const row of rows) {
                  if (row.length < 2) continue
                  const comparable = row.filter((c, _, arr) => arr.some((o) => o !== c && sameKind(c, o)))
                  if (comparable.length < 2) continue
                  const heights = comparable.map((c) => getRect(c).height)
                  const minH = Math.min(...heights)
                  const maxH = Math.max(...heights)
                  if (maxH - minH > 4) {
                    const source = sourceOf(comparable[0]!) ?? sourceOf(parent)
                    reportedUneven.add(parent)
                    out.push({
                      check: 'uneven-cards',
                      ...(source ? { source } : {}),
                      message: `${comparable.length} cards in a row differ by ${Math.round(maxH - minH)} px (${heights.map((h) => Math.round(h)).join(', ')} px)`,
                      fix: 'stretch cards in the same row to equal height (align-items: stretch) and align their actions',
                    })
                    break
                  }
                }
              }
            }
          }

          // group-spacing
          if (flags['group-spacing'] && children.length >= 2 && !reportedSpacing.has(parent)) {
            const parentBg = effectiveBg(parent)
            const hasSeparator = children.some((c) => {
              const t = c.tagName.toLowerCase()
              const r = getRect(c)
              return t === 'hr' || (r.height <= 2 && hasBorder(getStyle(c)))
            })
            if (hasSeparator) continue

            const groups = children.filter((c) => {
              const cs = getStyle(c)
              if (hasBorder(cs)) return false
              if (!isTransparent(cs.backgroundColor) && !sameBg(cs.backgroundColor, parentBg)) return false
              const sub = [...c.children].filter((s) => !isHidden(s))
              return sub.length >= 2
            })
            if (groups.length < 2) continue
            if (groups.length !== children.length) continue
            const isHeadingGroup = groups.some((g) => Boolean(g.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6, :scope > [role="heading"]')))
            const hasListOrGridSibling = groups.some((g) => {
              const t = g.tagName.toLowerCase()
              return t === 'ul' || t === 'ol' || getStyle(g).display === 'grid'
            })
            if (isHeadingGroup && hasListOrGridSibling) continue

            const groupRects = groups.map((g) => getRect(g))
            let vertical = true
            for (let i = 1; i < groupRects.length; i++) {
              if (groupRects[i]!.top < groupRects[i - 1]!.bottom - 2) {
                vertical = false
                break
              }
            }
            if (!vertical) continue

            const betweenGaps: number[] = []
            for (let i = 1; i < groupRects.length; i++) {
              betweenGaps.push(groupRects[i]!.top - groupRects[i - 1]!.bottom)
            }
            const minBetween = Math.min(...betweenGaps)

            let maxInner = 0
            let groupHasDivider = false
            for (const g of groups) {
              const sub = [...g.children].filter((s) => !isHidden(s))
              if (sub.some((s) => hasBorder(getStyle(s)) || (!isTransparent(getStyle(s).backgroundColor) && !sameBg(getStyle(s).backgroundColor, parentBg)))) {
                groupHasDivider = true
                break
              }
              for (let i = 1; i < sub.length; i++) {
                const gap = getRect(sub[i]!).top - getRect(sub[i - 1]!).bottom
                if (gap > maxInner) maxInner = gap
              }
            }
            if (groupHasDivider) continue

            if (minBetween >= 0 && maxInner >= 4 && minBetween <= maxInner) {
              const source = sourceOf(parent)
              reportedSpacing.add(parent)
              out.push({
                check: 'group-spacing',
                ...(source ? { source } : {}),
                message: `space between groups (${Math.round(minBetween)} px) is not larger than space inside them (${Math.round(maxInner)} px)`,
                fix: 'increase the gap between groups so it is visibly larger than the space inside each group',
              })
            }
          }
        }
      }

      // line-end distance check
      if (flags['line-end'] && lineCandidates.length > 0) {
        const distToRect = (px: number, py: number, r: DOMRect): number =>
          Math.hypot(Math.max(r.left - px, 0, px - r.right), Math.max(r.top - py, 0, py - r.bottom))

        for (const line of lineCandidates) {
          let min1 = Infinity
          let min2 = Infinity
          for (const box of boxRects) {
            if (box.el === line.el || box.el.contains(line.el) || line.el.contains(box.el)) continue
            const d1 = distToRect(line.x1, line.y1, box.r)
            const d2 = distToRect(line.x2, line.y2, box.r)
            if (d1 < min1) min1 = d1
            if (d2 < min2) min2 = d2
          }
          if (min1 === Infinity && min2 === Infinity) continue
          const worst = Math.max(min1, min2)
          if (worst > 6) {
            const source = sourceOf(line.el)
            out.push({
              check: 'line-end',
              ...(source ? { source } : {}),
              message: `line ${line.label} ends ${Math.round(worst)} px from the nearest box`,
              fix: 'connect both ends of the line to a box edge or remove the line',
            })
          }
        }
      }

      // crowded-area sliding 400x400 window
      if (flags['crowded-area']) {
        const win = 400
        const step = 200
        let maxTexts = 0
        let maxBoxes = 0
        for (let y = 0; y === 0 || y + step < maxDocH; y += step) {
          for (let x = 0; x === 0 || x + step < maxDocW; x += step) {
            let texts = 0
            for (const t of textEls) {
              const cx = (t.r.left + t.r.right) / 2
              const cy = (t.r.top + t.r.bottom) / 2
              if (cx >= x && cx <= x + win && cy >= y && cy <= y + win) texts += 1
            }
            let boxes = 0
            for (const b of areaBoxes) {
              const cx = (b.r.left + b.r.right) / 2
              const cy = (b.r.top + b.r.bottom) / 2
              if (cx >= x && cx <= x + win && cy >= y && cy <= y + win) boxes += 1
            }
            if (texts > maxTexts) maxTexts = texts
            if (boxes > maxBoxes) maxBoxes = boxes
          }
        }
        if (maxTexts > 40 || maxBoxes > 50) {
          const parts: string[] = []
          if (maxTexts > 40) parts.push(`${maxTexts} texts (limit 40)`)
          if (maxBoxes > 50) parts.push(`${maxBoxes} boxes (limit 50)`)
          out.push({
            check: 'crowded-area',
            message: `400x400 px area has ${parts.join(' and ')}`,
            fix: 'reduce density in that area or move secondary details behind a tab or detail view',
          })
        }
      }

      // squeezed-text: heading or body text squeezed into a narrow column beside a sibling in a row.
      if (flags['squeezed-text']) {
        const range = document.createRange()
        const reportedSqueezed = new Set<Element>()
        const lineStatsOf = (el: Element): { lines: number; avgChars: number } => {
          const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
          if (!text) return { lines: 0, avgChars: 0 }
          const tops: number[] = []
          const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
          for (let tn = tw.nextNode(); tn; tn = tw.nextNode()) {
            if (!(tn.textContent ?? '').trim()) continue
            range.selectNodeContents(tn)
            const rects = range.getClientRects()
            for (let i = 0; i < rects.length; i++) {
              const rc = rects[i]!
              if (rc.width <= 1 || rc.height <= 1) continue
              const midY = rc.top + rc.height / 2
              if (!tops.some((y) => Math.abs(y - midY) <= Math.max(4, rc.height * 0.45))) {
                tops.push(midY)
              }
            }
          }
          const lines = tops.length
          return { lines, avgChars: lines > 0 ? [...text].length / lines : 0 }
        }

        const isRowContainer = (el: Element): boolean => {
          const s = getStyle(el)
          if (
            (s.display === 'flex' || s.display === 'inline-flex') &&
            (s.flexDirection === 'row' || s.flexDirection === 'row-reverse') &&
            s.flexWrap === 'nowrap'
          ) {
            return true
          }
          if (s.display === 'grid' || s.display === 'inline-grid') {
            const cols = s.gridTemplateColumns.trim().split(/\s+/).filter(Boolean)
            return cols.length >= 2
          }
          return false
        }

        const textBlocks = document.body.querySelectorAll('h1, h2, h3, h4, h5, h6, p, [role="heading"]')
        for (const el of textBlocks) {
          if (reportedSqueezed.has(el) || isHidden(el) || isInScaledDown(el)) continue
          const isHeading = /^H[1-6]$/.test(el.tagName) || el.getAttribute('role') === 'heading'
          let col: Element = el
          let row: Element | null = el.parentElement
          // Walk up at most 3 levels to find the enclosing row holding this text column and a sibling control.
          let foundRow: Element | null = null
          for (let depth = 0; depth < 3 && row && row !== document.body; depth++) {
            if (isRowContainer(row)) {
              const rowKids = [...row.children].filter((c) => !isHidden(c))
              if (rowKids.length >= 2) {
                foundRow = row
                break
              }
            }
            col = row
            row = row.parentElement
          }
          if (!foundRow) continue
          const colR = getRect(col)
          if (colR.width <= 0) continue
          const rowS = getStyle(foundRow)
          const rowR = getRect(foundRow)
          const rowContentW =
            rowR.width - (Number.parseFloat(rowS.paddingLeft) || 0) - (Number.parseFloat(rowS.paddingRight) || 0)
          if (rowContentW < colR.width * 1.4) continue

          const siblings = [...foundRow.children].filter((c) => c !== col && !isHidden(c))
          const sharesRow = siblings.some((sib) => {
            const sr = getRect(sib)
            return Math.min(sr.bottom, colR.bottom) - Math.max(sr.top, colR.top) > 4
          })
          if (!sharesRow) continue

          const { lines, avgChars } = lineStatsOf(el)
          const headingSqueezed = isHeading && lines >= 2 && colR.width < rowContentW * 0.6
          const bodySqueezed = !isHeading && lines >= 3 && avgChars < 24
          if (!headingSqueezed && !bodySqueezed) continue

          reportedSqueezed.add(el)
          const source = sourceOf(el)
          const msg = headingSqueezed
            ? `heading ${labelOf(el)} wraps to ${lines} lines in a ${Math.round(colR.width)} px column inside a ${Math.round(rowContentW)} px row`
            : `text ${labelOf(el)} wraps to ${lines} lines averaging ${Math.round(avgChars)} chars per line in a ${Math.round(colR.width)} px column`
          out.push({
            check: 'squeezed-text',
            ...(source ? { source } : {}),
            message: msg,
            fix: 'stack the control below the text, or give the text the full row',
          })
        }
      }

      // ragged-inset: stacked plain-text sibling rows with the same tag and structure in one card/list
      // whose leading text edges differ by 6 to 48 px without a visible reason.
      if (flags['ragged-inset']) {
        const SKIP_CONTAINER_SEL =
          'nav, [role="navigation"], [role="menu"], [role="menubar"], [role="tablist"], [role="tree"], table, thead, tbody, tfoot, tr, [role="table"], [role="grid"], [role="rowgroup"]'
        const CONTROL_OR_MEDIA_SEL =
          'svg, img, input, select, textarea, button, [role="checkbox"], [role="radio"], [role="switch"], [role="button"], [role="img"]'
        const range = document.createRange()

        const isVisibleCardOrList = (el: Element): boolean => {
          const tag = el.tagName.toLowerCase()
          if (tag === 'ul' || tag === 'ol' || el.getAttribute('role') === 'list') return true
          if (!isElBox(el)) return false
          const r = getRect(el)
          return !(r.width >= frameW * 0.9 && r.height >= frameH * 0.9)
        }

        const isAlignedEndOrCenter = (el: Element, rtl: boolean): boolean => {
          const s = getStyle(el)
          const align = s.textAlign
          if (align === 'center' || align === 'end') return true
          if (rtl ? align === 'left' : align === 'right') return true
          const jc = s.justifyContent
          if (jc === 'center' || jc === 'flex-end' || jc === 'end' || jc === 'right') return true
          return false
        }

        const rowStructureSig = (row: Element): string => {
          const boxMark = isElBox(row) ? 'B' : 'P'
          const kids = [...row.children].filter((c) => c.tagName !== 'SCRIPT' && c.tagName !== 'STYLE' && !isHidden(c))
          if (kids.length === 0) return `${row.tagName}:${boxMark}`
          return `${row.tagName}:${boxMark}>${kids.map((c) => c.tagName).join('+')}`
        }

        const plainLeadingText = (row: Element, rtl: boolean): { edge: number; textEl: Element } | null => {
          if (row.hasAttribute('data-level') || row.hasAttribute('aria-level')) return null
          const rowRole = row.getAttribute('role')
          if (rowRole === 'treeitem' || rowRole === 'menuitem' || rowRole === 'option' || rowRole === 'alert' || rowRole === 'status') return null
          if (isAlignedEndOrCenter(row, rtl)) return null

          // Find the first visible text node or visible leading non-text element in DOM order.
          const tw = document.createTreeWalker(row, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
          let firstText: Text | null = null
          for (let node = tw.nextNode(); node; node = tw.nextNode()) {
            if (node.nodeType === 1) {
              const el = node as Element
              if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || isHidden(el)) {
                // Skip hidden subtree by ignoring its children in text check below.
                continue
              }
              if (el.matches(CONTROL_OR_MEDIA_SEL)) {
                // A control, icon, or image before text means the inset is explained.
                return null
              }
              const er = getRect(el)
              if (
                er.width >= 8 &&
                er.width <= 48 &&
                er.height >= 8 &&
                er.height <= 48 &&
                (el.textContent ?? '').trim() === '' &&
                isElBox(el)
              ) {
                return null
              }
              continue
            }
            const raw = (node.textContent ?? '').trim()
            if (!raw) continue
            const pe = node.parentElement
            if (!pe || isHidden(pe)) continue
            if (pe.closest(CONTROL_OR_MEDIA_SEL)) return null
            if (isAlignedEndOrCenter(pe, rtl)) return null
            if (Number.parseFloat(getStyle(pe).textIndent) > 0) return null
            firstText = node as Text
            break
          }
          if (!firstText || !firstText.parentElement) return null
          range.selectNodeContents(firstText)
          const rects = range.getClientRects()
          let bestEdge: number | null = null
          for (let i = 0; i < rects.length; i++) {
            const rc = rects[i]!
            if (rc.width <= 1 || rc.height <= 1) continue
            const edge = rtl ? rc.right : rc.left
            if (bestEdge === null || (rtl ? edge > bestEdge : edge < bestEdge)) {
              bestEdge = edge
            }
          }
          if (bestEdge === null) return null
          return { edge: bestEdge, textEl: firstText.parentElement }
        }

        const reportedRagged = new Set<Element>()
        for (const parent of containerCandidates) {
          if (reportedRagged.has(parent)) continue
          if (parent === document.body || parent.matches(SKIP_CONTAINER_SEL) || parent.closest(SKIP_CONTAINER_SEL)) continue
          if (!isVisibleCardOrList(parent)) continue

          const kids = [...parent.children].filter(
            (c) => c.tagName !== 'SCRIPT' && c.tagName !== 'STYLE' && c.tagName !== 'HR' && !isHidden(c),
          )
          if (kids.length < 2) continue

          // Group true siblings by tag + direct-child structure signature.
          const bySig = new Map<string, Array<{ row: Element; r: DOMRect }>>()
          const kidRects = kids.map((k) => getRect(k))
          let vertical = true
          for (let i = 1; i < kidRects.length; i++) {
            if (kidRects[i]!.top < kidRects[i - 1]!.bottom - 4) {
              vertical = false
              break
            }
          }
          if (!vertical) continue

          for (let i = 0; i < kids.length; i++) {
            const row = kids[i]!
            const sig = rowStructureSig(row)
            const list = bySig.get(sig) ?? []
            list.push({ row, r: kidRects[i]! })
            bySig.set(sig, list)
          }

          const rtl = getStyle(parent).direction === 'rtl'
          for (const group of bySig.values()) {
            if (group.length < 2 || reportedRagged.has(parent)) continue
            const rowInfos: Array<{ row: Element; rowEdge: number; edge: number; textEl: Element }> = []
            for (const { row, r } of group) {
              const found = plainLeadingText(row, rtl)
              if (found) {
                rowInfos.push({ row, rowEdge: rtl ? r.right : r.left, edge: found.edge, textEl: found.textEl })
              }
            }
            if (rowInfos.length < 2) continue

            const counts = new Map<number, { count: number; sample: number; rowEdge: number }>()
            for (const info of rowInfos) {
              const bucket = Math.round(info.edge / 2)
              const entry = counts.get(bucket) ?? { count: 0, sample: info.edge, rowEdge: info.rowEdge }
              entry.count += 1
              counts.set(bucket, entry)
            }
            const base = [...counts.values()].sort((a, b) => b.count - a.count)[0]!
            const baseEdge = base.sample

            for (const info of rowInfos) {
              const diff = Math.abs(info.edge - baseEdge)
              if (diff < 6 || diff > 48) continue
              // Skip tree indentation where the row box itself is shifted (margin-left / margin-inline-start).
              if (Math.abs(info.rowEdge - base.rowEdge) > 2) continue
              reportedRagged.add(parent)
              const source = sourceOf(info.textEl) ?? sourceOf(info.row)
              out.push({
                check: 'ragged-inset',
                ...(source ? { source } : {}),
                message: `row ${labelOf(info.textEl)} starts ${Math.round(diff)} px off the other rows' leading edge with no icon, avatar, checkbox, or indent`,
                fix: 'align stacked row labels in the same card or list on the same leading edge',
              })
              break
            }
          }
        }
      }

      // label-beside-tall-box: short single-line plain-text label sitting inline beside a visibly
      // taller multi-line boxed block, breaking the shared leading alignment rail.
      if (flags['label-beside-tall-box']) {
        const SKIP_ROW_SEL =
          'nav, [role="navigation"], [role="menu"], [role="menubar"], [role="tablist"], table, thead, tbody, tfoot, tr, [role="table"], [role="grid"], [role="row"]'
        const CTRL_SEL =
          'a[href], button, input, select, textarea, svg, img, [role="button"], [role="checkbox"], [role="radio"], [role="switch"]'
        const range = document.createRange()

        const countRenderedLines = (el: Element): number => {
          const tops: number[] = []
          const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
          for (let tn = tw.nextNode(); tn; tn = tw.nextNode()) {
            if (!(tn.textContent ?? '').trim()) continue
            const pe = tn.parentElement
            if (!pe || isHidden(pe)) continue
            range.selectNodeContents(tn)
            const rects = range.getClientRects()
            for (let i = 0; i < rects.length; i++) {
              const rc = rects[i]!
              if (rc.width <= 1 || rc.height <= 1) continue
              const midY = rc.top + rc.height / 2
              if (!tops.some((y) => Math.abs(y - midY) <= Math.max(4, rc.height * 0.45))) {
                tops.push(midY)
              }
            }
          }
          return tops.length
        }

        const isShortInlineLabel = (el: Element): boolean => {
          if (el.matches(CTRL_SEL) || el.querySelector('svg, img, input, select, textarea, button, a[href]')) return false
          if (isElBox(el)) return false
          const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
          if (text.length === 0 || text.length > 32) return false
          const r = getRect(el)
          if (r.height <= 0 || r.height > 26) return false
          return countRenderedLines(el) === 1
        }

        const isInFlowChild = (c: Element): boolean => {
          if (c.tagName === 'SCRIPT' || c.tagName === 'STYLE' || isHidden(c)) return false
          const pos = getStyle(c).position
          return pos !== 'absolute' && pos !== 'fixed'
        }

        const isTallMultiLineBox = (el: Element, labelR: DOMRect): boolean => {
          let cur: Element | null = el
          let boxEl: Element | null = null
          for (let depth = 0; cur && depth <= 4; depth++) {
            if (cur.matches('input, select, textarea, svg, img')) return false
            if (isElBox(cur)) {
              boxEl = cur
              break
            }
            const innerKids: Element[] = [...cur.children].filter(isInFlowChild)
            if (innerKids.length !== 1) break
            cur = innerKids[0]!
          }
          if (!boxEl) return false
          const br = getRect(boxEl)
          if (br.height < 44 || br.height < labelR.height * 2) return false
          if (countRenderedLines(boxEl) < 2) return false
          return true
        }

        const reportedRows = new Set<Element>()
        for (const el of containerCandidates) {
          if (reportedRows.has(el)) continue
          if (el === document.body || el.matches(SKIP_ROW_SEL) || el.closest(SKIP_ROW_SEL)) continue
          const s = getStyle(el)
          const isFlexRow = (s.display === 'flex' || s.display === 'inline-flex') && (s.flexDirection === 'row' || s.flexDirection === 'row-reverse')
          const isGrid = s.display === 'grid' || s.display === 'inline-grid'
          if (!isFlexRow && !isGrid) continue

          const kids = [...el.children].filter(isInFlowChild)
          if (kids.length !== 2) continue
          const r0 = getRect(kids[0]!)
          const r1 = getRect(kids[1]!)
          if (r0.width <= 0 || r1.width <= 0) continue
          // Must sit side by side horizontally (not stacked vertically).
          const overlapY = Math.min(r0.bottom, r1.bottom) - Math.max(r0.top, r1.top)
          if (overlapY < 8) continue
          if (Math.abs(r0.left - r1.left) < 12) continue

          let labelEl: Element | null = null
          let boxEl: Element | null = null
          if (isShortInlineLabel(kids[0]!) && isTallMultiLineBox(kids[1]!, r0)) {
            labelEl = kids[0]!
            boxEl = kids[1]!
          } else if (isShortInlineLabel(kids[1]!) && isTallMultiLineBox(kids[0]!, r1)) {
            labelEl = kids[1]!
            boxEl = kids[0]!
          }
          if (!labelEl || !boxEl) continue

          const lR = getRect(labelEl)
          const bR = getRect(boxEl)
          const rtl = s.direction === 'rtl'
          // Require the short label to sit separated on the leading side of the box (not trailing metadata).
          const onLeadingSide = rtl ? lR.left >= bR.right - 2 : lR.right <= bR.left + 2
          if (!onLeadingSide) continue

          const rowR = getRect(el)
          const lMid = lR.top + lR.height / 2
          const bMid = bR.top + bR.height / 2
          const isVerticallyCentered = Math.abs(lMid - bMid) <= Math.max(8, (bR.height - lR.height) * 0.2)
          // Wide desktop 2-column forms and timeline rows with top-aligned labels are fine.
          if (rowR.width > 520 && !isVerticallyCentered) continue

          reportedRows.add(el)
          const source = sourceOf(labelEl) ?? sourceOf(el)
          const lText = (labelEl.textContent ?? '').replace(/\s+/g, ' ').trim()
          out.push({
            check: 'label-beside-tall-box',
            ...(source ? { source } : {}),
            message: `short label "${lText}" (${Math.round(lR.height)} px tall) sits inline beside a taller multi-line box (${Math.round(bR.height)} px tall), pushing its leading edge off the container rail`,
            fix: 'stack the label above the full-width box so both share the container leading edge and avoid vertical centering next to a taller block',
          })
        }
      }

      // crushed-bar: crowded or broken navigation bar, tab bar, or toolbar on narrow screens (<= 430 px).
      if (flags['crushed-bar'] && frameW <= 430) {
        const BAR_SEL = 'nav, header, [role="navigation"], [role="tablist"], [role="toolbar"]'
        const CTRL_SEL = 'a[href], button, [role="tab"], [role="button"], [role="link"]'
        const range = document.createRange()

        const isMarkedScroller = (el: Element): boolean => {
          const s = getStyle(el)
          return s.overflowX === 'auto' || s.overflowX === 'scroll'
        }

        const countLinesOf = (el: Element): number => {
          const tops: number[] = []
          const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
          for (let tn = tw.nextNode(); tn; tn = tw.nextNode()) {
            if (!(tn.textContent ?? '').trim()) continue
            const pe = tn.parentElement
            if (!pe || isHidden(pe)) continue
            range.selectNodeContents(tn)
            const rects = range.getClientRects()
            for (let i = 0; i < rects.length; i++) {
              const rc = rects[i]!
              if (rc.width <= 1 || rc.height <= 1) continue
              const midY = rc.top + rc.height / 2
              if (!tops.some((y) => Math.abs(y - midY) <= Math.max(4, rc.height * 0.45))) {
                tops.push(midY)
              }
            }
          }
          return tops.length
        }

        const hasEllipsisCut = (el: Element): boolean => {
          const nodes = [el, ...el.querySelectorAll('*')]
          for (const n of nodes) {
            if (isHidden(n)) continue
            const s = getStyle(n)
            if (
              s.textOverflow === 'ellipsis' &&
              (s.overflowX === 'hidden' || s.overflowX === 'clip') &&
              n.scrollWidth > n.clientWidth + 2
            ) {
              return true
            }
          }
          return false
        }

        const bars = new Set<Element>(document.body.querySelectorAll(BAR_SEL))
        // Also detect fixed/sticky full-width rows with 3+ controls.
        for (const el of containerCandidates) {
          const s = getStyle(el)
          if (s.position !== 'fixed' && s.position !== 'sticky') continue
          const r = getRect(el)
          if (r.width < frameW * 0.85) continue
          if (el.querySelectorAll(CTRL_SEL).length >= 3) bars.add(el)
        }

        for (const bar of bars) {
          if (isHidden(bar) || isInScaledDown(bar)) continue
          // Skip a bar contained inside another bar already being checked if it shares the same controls.
          const isScroller = isMarkedScroller(bar) || Boolean([...bar.children].some((c) => isMarkedScroller(c)))
          const ctrls = [...bar.querySelectorAll(CTRL_SEL)].filter((c) => {
            if (isHidden(c)) return false
            // Keep only top-level controls directly serving this bar.
            const parentCtrl = c.parentElement?.closest(CTRL_SEL)
            return !parentCtrl || !bar.contains(parentCtrl)
          })
          if (ctrls.length < 2) continue

          const barR = getRect(bar)
          const reasons: string[] = []
          const textCtrls = ctrls.filter((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim().length > 0)

          // 1. Label wraps to 2+ lines or breaks inside a word.
          const wrapped = textCtrls.some((c) => countLinesOf(c) >= 2)
          if (wrapped) reasons.push('a label wraps to 2 or more lines')

          // 2. Label cut with ellipsis.
          const truncated = textCtrls.some((c) => hasEllipsisCut(c))
          if (truncated) reasons.push('a label is cut with an ellipsis')

          // 3. Items overlap or row wider than bar without a marked horizontal scroller.
          let overlapped = false
          const sorted = [...ctrls].sort((a, b) => getRect(a).left - getRect(b).left)
          for (let i = 1; i < sorted.length; i++) {
            const prev = getRect(sorted[i - 1]!)
            const curr = getRect(sorted[i]!)
            const oy = Math.min(prev.bottom, curr.bottom) - Math.max(prev.top, curr.top)
            if (oy > 4 && prev.right - curr.left > 2) {
              overlapped = true
              break
            }
          }
          if (overlapped) reasons.push('controls overlap')
          if (!isScroller && bar.scrollWidth > Math.max(bar.clientWidth, barR.width) + 2) {
            reasons.push('the row overflows horizontally without scrolling')
          }

          // 4. Two or more adjacent gaps under 8 px between controls with text.
          if (textCtrls.length >= 3) {
            const sortedText = [...textCtrls].sort((a, b) => getRect(a).left - getRect(b).left)
            let tightGaps = 0
            for (let i = 1; i < sortedText.length; i++) {
              const prev = getRect(sortedText[i - 1]!)
              const curr = getRect(sortedText[i]!)
              const oy = Math.min(prev.bottom, curr.bottom) - Math.max(prev.top, curr.top)
              if (oy > 4 && curr.left - prev.right < 8) tightGaps += 1
            }
            if (tightGaps >= 2) reasons.push(`${tightGaps} adjacent gaps between labeled controls are under 8 px`)
          }

          // 5. Control narrower than 44 px with its label squeezed.
          const squeezedCtrl = textCtrls.some((c) => {
            const cr = getRect(c)
            if (cr.width >= 44) return false
            return countLinesOf(c) >= 2 || hasEllipsisCut(c) || c.scrollWidth > c.clientWidth + 2
          })
          if (squeezedCtrl) reasons.push('a control is narrower than 44 px with a squeezed label')

          if (reasons.length === 0) continue
          const source = sourceOf(bar)
          out.push({
            check: 'crushed-bar',
            ...(source ? { source } : {}),
            message: `navigation bar is crushed at ${Math.round(frameW)} px: ${reasons.join('; ')}`,
            fix: 'use fewer items, a "More" menu, icons with accessible names, or a scrolling tab row',
          })
        }
      }

      // rounded-sticky: a bar with border radius should not stick to the viewport.
      if (flags['rounded-sticky']) {
        const CTRL_SEL = 'a[href], button, input, select, textarea, [role="button"], [role="tab"], [role="link"]'
        const maxRadiusOf = (el: Element): number => {
          const s = getStyle(el)
          return Math.max(
            Number.parseFloat(s.borderTopLeftRadius) || 0,
            Number.parseFloat(s.borderTopRightRadius) || 0,
            Number.parseFloat(s.borderBottomRightRadius) || 0,
            Number.parseFloat(s.borderBottomLeftRadius) || 0,
          )
        }
        const isBarShaped = (el: Element, r: DOMRect): boolean =>
          r.width >= frameW * 0.5 &&
          r.height > 0 &&
          r.width >= r.height * 2 &&
          el.querySelectorAll(CTRL_SEL).length > 0 &&
          isElBox(el)

        const reported = new Set<Element>()
        for (const sticky of stickyElements) {
          if (isHidden(sticky) || isInScaledDown(sticky)) continue
          let roundedBar: Element | null = null
          for (const el of [sticky, ...sticky.querySelectorAll('*')]) {
            if (isHidden(el) || isInScaledDown(el)) continue
            if (maxRadiusOf(el) < 6) continue
            const r = getRect(el)
            if (!isBarShaped(el, r)) continue
            roundedBar = el
            break
          }
          if (!roundedBar || reported.has(roundedBar)) continue
          reported.add(roundedBar)
          const source = sourceOf(roundedBar) ?? sourceOf(sticky)
          const shadow = getStyle(roundedBar).boxShadow
          const hasShadow = Boolean(shadow) && shadow !== 'none'
          out.push({
            check: 'rounded-sticky',
            ...(source ? { source } : {}),
            message: `rounded bar ${labelOf(roundedBar)} sticks to the viewport${hasShadow ? '' : ' and has no shadow'}; a bar with border radius should not stick`,
            fix: 'keep the rounded bar in the page flow and give it a shadow, or make a sticky bar full-width and flush with no outer radius',
          })
        }
      }

      // nested-radius: a box near a corner of a rounded box has that radius minus the space between them.
      if (flags['nested-radius']) {
        const isSurface = (el: Element): boolean => {
          const s = getStyle(el)
          if (hasBorder(s) || (s.boxShadow && s.boxShadow !== 'none')) return true
          return !isTransparent(s.backgroundColor) && !sameBg(s.backgroundColor, effectiveBg(el.parentElement))
        }
        const radiusOf = (el: Element, corner: string, r: DOMRect): number => {
          const raw = getStyle(el).getPropertyValue(`border-${corner}-radius`).split(' ')[0] ?? ''
          const value = Number.parseFloat(raw) || 0
          return raw.endsWith('%') ? (value / 100) * r.width : value
        }
        const isRound = (radius: number, r: DOMRect): boolean => radius >= Math.min(r.width, r.height) / 2 - 0.5

        for (const { el, r } of boxRects) {
          if (el.closest('svg') || !isSurface(el)) continue
          let outer = el.parentElement
          while (outer && outer !== document.body && !isSurface(outer)) outer = outer.parentElement
          if (!outer || outer === document.body) continue
          const o = getRect(outer)
          const corners = [
            ['top-left', r.left - o.left, r.top - o.top],
            ['top-right', o.right - r.right, r.top - o.top],
            ['bottom-right', o.right - r.right, o.bottom - r.bottom],
            ['bottom-left', r.left - o.left, o.bottom - r.bottom],
          ] as const
          for (const [corner, dx, dy] of corners) {
            if (dx < 1 || dy < 1 || Math.abs(dx - dy) > 2) continue
            const padding = (dx + dy) / 2
            const outerRadius = radiusOf(outer, corner, o)
            const innerRadius = radiusOf(el, corner, r)
            const expected = outerRadius - padding
            // Past 24 px of space, or when the formula leaves under 4 px of radius, the two corners read as separate surfaces.
            if (padding > 24 || expected < 4 || innerRadius <= 0) continue
            if (isRound(outerRadius, o) || isRound(innerRadius, r)) continue
            if (Math.abs(innerRadius - expected) <= 2) continue
            const source = sourceOf(el)
            out.push({
              check: 'nested-radius',
              ...(source ? { source } : {}),
              message: `corner of ${labelOf(el)} has a ${Math.round(innerRadius)} px radius, ${Math.round(padding)} px inside a ${Math.round(outerRadius)} px corner`,
              fix: `use a ${Math.round(expected)} px inner radius (outer radius = inner radius + padding)`,
            })
            break
          }
        }
      }

      // line-measure: paragraphs of three or more lines with a very long line or an unusual line height.
      if (flags['line-measure']) {
        const range = document.createRange()
        for (const { el } of textEls) {
          const s = getStyle(el)
          const fontSize = Number.parseFloat(s.fontSize)
          if (s.display === 'inline' || s.whiteSpace.startsWith('pre') || !(fontSize <= 20)) continue
          if (el.closest('svg, code, pre, table, [aria-hidden="true"]') || isInChartContext(el)) continue
          if ((el.textContent ?? '').length < 120) continue
          // Hidden and screen-reader-only text is not on a line.
          let visible = ''
          const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
          for (let tn = tw.nextNode(); tn; tn = tw.nextNode()) {
            if (tn.parentElement && !isHidden(tn.parentElement)) visible += tn.textContent ?? ''
          }
          const text = visible.replace(/\s+/g, ' ').trim()
          if (text.length < 120) continue

          range.selectNodeContents(el)
          const tops: number[] = []
          for (const rect of [...range.getClientRects()].sort((a, b) => a.top - b.top)) {
            if (rect.width <= 1) continue
            const middle = rect.top + rect.height / 2
            const last = tops[tops.length - 1]
            if (last === undefined || middle - last > fontSize * 0.6) tops.push(middle)
          }
          if (tops.length < 3) continue

          const source = sourceOf(el)
          // The last line is partly empty, so it counts as half a line.
          const perLine = Math.round(text.length / (tops.length - 0.5))
          if (perLine > 90) {
            out.push({
              check: 'line-measure',
              ...(source ? { source } : {}),
              message: `text ${labelOf(el)} runs about ${perLine} characters per line`,
              fix: 'set a max-width so a line holds about 60 to 75 characters',
            })
          }
          const pitch = Number.parseFloat(s.lineHeight) || (tops[tops.length - 1]! - tops[0]!) / (tops.length - 1)
          const ratio = pitch / fontSize
          if (ratio < 1.3 || ratio > 1.9) {
            out.push({
              check: 'line-measure',
              ...(source ? { source } : {}),
              message: `text ${labelOf(el)} has a line height of ${ratio.toFixed(2)} on ${tops.length} lines`,
              fix: 'set line-height to about 1.5 to 1.6 for body text',
            })
          }
        }
      }

      // accent-count
      if (flags['accent-count']) {
        let worstHex = ''
        let worstCount = 0
        for (const [hex, els] of accentCounts) {
          if (els.size > 12 && els.size > worstCount) {
            worstCount = els.size
            worstHex = hex
          }
        }
        if (worstHex) {
          out.push({
            check: 'accent-count',
            message: `strong color ${worstHex} is used on ${worstCount} elements (limit 12)`,
            fix: 'reserve strong accent colors for the main action or status cues',
          })
        }
      }

      return out
    },
    { flags, isPhone: Boolean(opts.isPhone) },
  )

/**
 * Checks for running animations that still move under prefers-reduced-motion: reduce.
 * Opacity-only fades are allowed. Call after `page.emulateMedia({ reducedMotion: 'reduce' })`.
 */
export const runMotionReducedCheck = (world: IsolatedWorld): Promise<RawClutterFinding[]> =>
  world.run(
    async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      const IGNORED_KEYS = new Set(['offset', 'easing', 'composite', 'computedOffset'])
      const out: Array<{
        check: 'motion-reduced'
        source?: string
        message: string
        fix: string
      }> = []
      const seen = new Set<Element>()
      const getAnims = document.getAnimations as ((options?: { subtree?: boolean }) => Animation[]) | undefined
      const anims = typeof getAnims === 'function' ? getAnims.call(document, { subtree: true }) : []
    for (const anim of anims) {
      if (anim.playState === 'finished' || anim.playState === 'paused') continue
      const effect = anim.effect as KeyframeEffect | null
      if (!effect || typeof effect.getKeyframes !== 'function') continue
      const timing = effect.getTiming ? effect.getTiming() : null
      const duration = typeof timing?.duration === 'number' ? timing.duration : 0
      const iterations = timing?.iterations ?? 1
      if (duration <= 0 && iterations !== Infinity) continue

      const keyframes = effect.getKeyframes()
      const props = new Set<string>()
      for (const kf of keyframes) {
        for (const key of Object.keys(kf)) {
          if (!IGNORED_KEYS.has(key)) props.add(key)
        }
      }
      if (props.size === 0) continue
      const onlyOpacity = props.size === 1 && props.has('opacity')
      if (onlyOpacity) continue

      const target = effect.target instanceof Element ? effect.target : null
      if (target) {
        if (seen.has(target)) continue
        seen.add(target)
      }
      const stamped = target?.closest('[data-irsim-at]')
      const source = stamped?.getAttribute('data-irsim-at') || undefined
      const label = target
        ? target.getAttribute('aria-label')?.trim()
          ? `"${target.getAttribute('aria-label')!.trim()}"`
          : `<${target.tagName.toLowerCase()}>`
        : 'element'
      const propList = [...props].filter((p) => p !== 'opacity').join(', ')
      out.push({
        check: 'motion-reduced',
        ...(source ? { source } : {}),
        message: `${label} still animates ${propList} with prefers-reduced-motion: reduce`,
        fix: 'add @media (prefers-reduced-motion: reduce) to stop movement or keep only an opacity fade',
      })
    }
      return out
    },
    undefined,
  )

/**
 * Finds elements that a script keeps moving or resizing. A result counts only in a page where
 * `prefers-reduced-motion: reduce` was set before the board started, because a script can read the setting once.
 * In a page where it was set later, a result means the board needs that second look. It reads every box each
 * 100 ms for 300 ms, and for 600 ms when one changed. A single jump passes, and so does a box that moves only because text changed.
 */
export const runScriptMotionCheck = (world: IsolatedWorld): Promise<RawClutterFinding[]> =>
  world.run(
    async () => {
      const STEP_MS = 100
      const SHORT = 3
      const LONG = 6
      const MIN_CHANGES_PER_SECOND = 2.5
      const SHAPE = ['style', 'class', 'transform', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points', 'width', 'height']
      type Seen = { el: Element; box: number[]; shape: string }
      type Sample = { at: number; text: string; seen: Map<string, Seen> }

      // `runMotionReducedCheck` reports an element with a running animation, so the script check leaves it out.
      const NOT_MOVING = new Set(['offset', 'computedOffset', 'easing', 'composite', 'opacity'])
      const animated = new Set<Element>()
      for (const animation of document.getAnimations()) {
        const effect = animation.effect
        if (!(effect instanceof KeyframeEffect) || !effect.target || animation.playState !== 'running') continue
        const moves = effect.getKeyframes().some((frame) => Object.keys(frame).some((key) => !NOT_MOVING.has(key)))
        if (moves) animated.add(effect.target)
      }

      const read = (): Sample => {
        const seen = new Map<string, Seen>()
        const visit = (el: Element, path: string, above: string) => {
          if (animated.has(el)) return
          const shape = above + SHAPE.map((name) => el.getAttribute(name) ?? '').join('|')
          const { left, top, width, height } = el.getBoundingClientRect()
          if (width > 0 || height > 0) seen.set(path, { el, box: [left, top, width, height], shape })
          let at = 0
          for (const child of el.children) visit(child, `${path}/${child.tagName}${at++}`, shape)
        }
        visit(document.body, '', '')
        return { at: performance.now(), text: document.body.textContent ?? '', seen }
      }

      const changes = new Map<string, { count: number; own: number }>()
      const first = read()
      let last = first
      for (let step = 1; step <= (changes.size > 0 ? LONG : SHORT); step++) {
        await new Promise((done) => setTimeout(done, STEP_MS))
        const next = read()
        const textChanged = next.text !== last.text
        for (const [path, now] of next.seen) {
          const before = last.seen.get(path)
          if (!before || now.box.every((side, i) => Math.abs(side - before.box[i]!) < 0.5)) continue
          const own = now.shape !== before.shape
          if (textChanged && !own) continue
          const change = changes.get(path) ?? { count: 0, own: 0 }
          changes.set(path, { count: change.count + 1, own: change.own + (own ? 1 : 0) })
        }
        last = next
      }

      const elapsed = (last.at - first.at) / 1000
      const moving = [...changes].filter(
        ([path, { count }]) => last.seen.has(path) && count >= 2 && count / elapsed >= MIN_CHANGES_PER_SECOND,
      )
      // An element with a changed style or shape is the cause. What it pushes aside is not reported.
      const caused = moving.filter(([, { own }]) => own >= 2)
      const reported = (caused.length > 0 ? caused : moving).map(([path]) => last.seen.get(path)!.el)
      return reported
        .filter((el) => !reported.some((other) => other !== el && other.contains(el)))
        .slice(0, 5)
        .map((el) => {
          const source = el.closest('[data-irsim-at]')?.getAttribute('data-irsim-at') || undefined
          const name = el.getAttribute('aria-label')?.trim()
          return {
            check: 'motion-reduced' as const,
            ...(source ? { source } : {}),
            message: `${name ? `"${name}"` : `<${el.tagName.toLowerCase()}>`} is moved or resized by a script with prefers-reduced-motion: reduce`,
            fix: "read matchMedia('(prefers-reduced-motion: reduce)') in the script and show a still state",
          }
        })
    },
    undefined,
  )
