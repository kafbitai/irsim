import type { IsolatedWorld } from './isolated-world'

export const DATA_CHECK_CODES = ['text-spill', 'text-overlap', 'squashed', 'broken-value'] as const

export type DataCheckCode = (typeof DATA_CHECK_CODES)[number]

export type RawDataFinding = {
  check: DataCheckCode
  source?: string
  message: string
  fix: string
}

export type DataCheckFlags = Record<DataCheckCode, boolean>

/**
 * Measures worst-case data breaks in one isolated-world pass:
 * text-spill, text-overlap, squashed, and broken-value.
 * Performs no DOM writes.
 */
export const runDataChecks = (world: IsolatedWorld, flags: DataCheckFlags): Promise<RawDataFinding[]> =>
  world.run(
    ({ checkSpill, checkOverlap, checkSquashed, checkBroken }) => {
      const TOL = 2
      const MONO = /\b(?:mono|monospace|courier|consolas|menlo|monaco|fira code|jetbrains)\b/i
      const FIXED_LENGTH = /^\d+(?:\.\d+)?(?:px|rem|em|pt|pc|cm|mm|in)$/i
      const CODE_TAGS = new Set(['CODE', 'PRE', 'KBD', 'TEXTAREA', 'SCRIPT', 'STYLE'])
      const BROKEN_RE =
        /\{\{[^}]*\}\}|\[object Object\]|\bInvalid Date\b|(?:^|[\s,;:()[\]{}/|$€£¥%+=-])NaN(?:$|[\s,;:()[\]{}/|$€£¥%+=.,!?])/
      const NULL_UNDEF_EXACT = /^(?:null|undefined)$/i
      const NULL_UNDEF_LABEL = /^[^.!?\n]{1,40}:\s*(?:null|undefined)$/i
      const NULL_UNDEF_UNIT_AFTER = /^(?:null|undefined)\s+[a-zA-Z%$€£¥\u0600-\u06FF]{1,12}$/i
      const NULL_UNDEF_UNIT_BEFORE = /^[$€£¥+-]\s*(?:null|undefined)$/i

      const out: Array<{
        check: 'text-spill' | 'text-overlap' | 'squashed' | 'broken-value'
        source?: string
        message: string
        fix: string
      }> = []

      const styleCache = new Map<Element, CSSStyleDeclaration>()
      const rectCache = new Map<Element, DOMRect>()
      const hiddenCache = new Map<Element, boolean>()
      const codeCache = new Map<Element, boolean>()
      const stackCache = new Map<Element, string>()
      type AncInfo = {
        clipL: number
        clipT: number
        clipR: number
        clipB: number
        clipDepthX: number
        clipDepthY: number
        box: Element | null
        outOfFlow: boolean
      }
      const ancCache = new Map<Element, AncInfo>()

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

      const isScreenReaderOnly = (el: Element, s: CSSStyleDeclaration, r: DOMRect): boolean => {
        if (r.width <= 1 && r.height <= 1) return true
        if (s.clip === 'rect(0px, 0px, 0px, 0px)') return true
        if (s.clipPath && s.clipPath.includes('inset(50%')) return true
        if (el.classList.contains('sr-only')) return true
        return false
      }

      const isHidden = (el: Element): boolean => {
        let cached = hiddenCache.get(el)
        if (cached !== undefined) return cached
        const parent = el.parentElement
        if (parent && parent !== document.documentElement && isHidden(parent)) {
          hiddenCache.set(el, true)
          return true
        }
        if (el.getAttribute('aria-hidden') === 'true') {
          hiddenCache.set(el, true)
          return true
        }
        const s = getStyle(el)
        if (s.display === 'none' || s.visibility === 'hidden' || Number.parseFloat(s.opacity) === 0) {
          hiddenCache.set(el, true)
          return true
        }
        const r = getRect(el)
        cached = r.width <= 0 || r.height <= 0 || isScreenReaderOnly(el, s, r)
        hiddenCache.set(el, cached)
        return cached
      }

      const inCodeContext = (el: Element): boolean => {
        let cached = codeCache.get(el)
        if (cached !== undefined) return cached
        if (CODE_TAGS.has(el.tagName)) {
          codeCache.set(el, true)
          return true
        }
        const parent = el.parentElement
        cached = parent !== null && parent !== document.documentElement && inCodeContext(parent)
        codeCache.set(el, cached)
        return cached
      }

      const clipsAxis = (overflow: string): boolean =>
        overflow === 'hidden' || overflow === 'clip' || overflow === 'auto' || overflow === 'scroll'

      const isTransparent = (bg: string): boolean =>
        !bg || bg === 'transparent' || /^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0(?:\.0+)?\s*\)$/i.test(bg)

      const isBox = (s: CSSStyleDeclaration): boolean => {
        if (!isTransparent(s.backgroundColor)) return true
        if (
          Number.parseFloat(s.borderTopWidth) > 0 ||
          Number.parseFloat(s.borderRightWidth) > 0 ||
          Number.parseFloat(s.borderBottomWidth) > 0 ||
          Number.parseFloat(s.borderLeftWidth) > 0
        ) {
          return true
        }
        if (
          Number.parseFloat(s.borderTopLeftRadius) > 0 ||
          Number.parseFloat(s.borderTopRightRadius) > 0 ||
          Number.parseFloat(s.borderBottomRightRadius) > 0 ||
          Number.parseFloat(s.borderBottomLeftRadius) > 0
        ) {
          return true
        }
        return false
      }

      const INF = 1e9
      const ROOT_ANC: AncInfo = {
        clipL: -INF,
        clipT: -INF,
        clipR: INF,
        clipB: INF,
        clipDepthX: 0,
        clipDepthY: 0,
        box: null,
        outOfFlow: false,
      }

      const getAncInfo = (el: Element): AncInfo => {
        let cached = ancCache.get(el)
        if (cached) return cached
        if (el === document.body || el === document.documentElement) {
          ancCache.set(el, ROOT_ANC)
          return ROOT_ANC
        }
        const parent = el.parentElement ? getAncInfo(el.parentElement) : ROOT_ANC
        const s = getStyle(el)
        const clipX = clipsAxis(s.overflowX)
        const clipY = clipsAxis(s.overflowY)
        let clipL = parent.clipL
        let clipT = parent.clipT
        let clipR = parent.clipR
        let clipB = parent.clipB
        if (clipX || clipY) {
          const r = getRect(el)
          if (clipX) {
            clipL = Math.max(clipL, r.left)
            clipR = Math.min(clipR, r.right)
          }
          if (clipY) {
            clipT = Math.max(clipT, r.top)
            clipB = Math.min(clipB, r.bottom)
          }
        }
        const outOfFlow = parent.outOfFlow || s.position === 'absolute' || s.position === 'fixed'
        const box = isBox(s) ? el : parent.box
        cached = {
          clipL,
          clipT,
          clipR,
          clipB,
          clipDepthX: parent.clipDepthX + (clipX ? 1 : 0),
          clipDepthY: parent.clipDepthY + (clipY ? 1 : 0),
          box,
          outOfFlow,
        }
        ancCache.set(el, cached)
        return cached
      }

      const frameW = document.documentElement.clientWidth || window.innerWidth
      const frameH = document.documentElement.clientHeight || window.innerHeight
      const pageScrollsY = document.documentElement.scrollHeight > frameH + TOL
      const pageScrollsX = document.documentElement.scrollWidth > frameW + TOL

      const getStack = (el: Element): string => {
        let cached = stackCache.get(el)
        if (cached !== undefined) return cached
        if (el === document.documentElement) {
          stackCache.set(el, '')
          return ''
        }
        const parent = el.parentElement ? getStack(el.parentElement) : ''
        const s = getStyle(el)
        const pos = s.position
        const z = s.zIndex
        const hasZ = z !== 'auto' && z !== ''
        const role = el.getAttribute('role')
        const isOverlay =
          role === 'dialog' || role === 'menu' || el.getAttribute('aria-modal') === 'true'
        const createsContext =
          isOverlay ||
          pos === 'fixed' ||
          pos === 'sticky' ||
          pos === 'absolute' ||
          (pos === 'relative' && hasZ) ||
          s.isolation === 'isolate' ||
          s.transform !== 'none' ||
          Number.parseFloat(s.opacity) < 1
        if (createsContext) {
          const id = el.getAttribute('data-irsim-at') || el.tagName
          cached = parent ? `${parent}>${id}:${pos}:${z}` : `${id}:${pos}:${z}`
        } else {
          cached = parent
        }
        stackCache.set(el, cached)
        return cached
      }

      const spillReported = new Set<Element>()
      const brokenReported = new Set<Element>()
      const lines: Array<{
        el: Element
        left: number
        top: number
        right: number
        bottom: number
        stack: string
      }> = []

      const checkRectSpill = (
        el: Element,
        left: number,
        top: number,
        right: number,
        bottom: number,
        includeSelfBox: boolean,
      ): string | null => {
        const info = getAncInfo(el)
        const box = includeSelfBox ? info.box : el.parentElement ? getAncInfo(el.parentElement).box : null
        if (!info.outOfFlow && box) {
          const boxAnc = getAncInfo(box)
          const bs = getStyle(box)
          const clipX = info.clipDepthX > boxAnc.clipDepthX || clipsAxis(bs.overflowX)
          const clipY = info.clipDepthY > boxAnc.clipDepthY || clipsAxis(bs.overflowY)
          const br = getRect(box)
          const spillLeft = !clipX && left < br.left - TOL
          const spillRight = !clipX && right > br.right + TOL
          const spillTop = !clipY && top < br.top - TOL
          const spillBottom = !clipY && bottom > br.bottom + TOL
          if (spillLeft || spillRight || spillTop || spillBottom) {
            const px = Math.round(
              Math.max(
                spillLeft ? br.left - left : 0,
                spillRight ? right - br.right : 0,
                spillTop ? br.top - top : 0,
                spillBottom ? bottom - br.bottom : 0,
              ),
            )
            return `spills ${px} px outside its box`
          }
        }

        const outFrameX = !pageScrollsX && info.clipDepthX === 0 && (left < -TOL || right > frameW + TOL)
        const outFrameY = !pageScrollsY && info.clipDepthY === 0 && (top < -TOL || bottom > frameH + TOL)
        if (outFrameX || outFrameY) {
          const px = Math.round(
            Math.max(
              outFrameX && left < -TOL ? -left : 0,
              outFrameX && right > frameW + TOL ? right - frameW : 0,
              outFrameY && top < -TOL ? -top : 0,
              outFrameY && bottom > frameH + TOL ? bottom - frameH : 0,
            ),
          )
          return `spills ${px} px outside the frame`
        }
        return null
      }

      if (checkSpill || checkOverlap || checkBroken) {
        const range = checkSpill || checkOverlap ? document.createRange() : null
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const raw = node.textContent ?? ''
          if (raw.trim() === '') continue
          const el = node.parentElement
          if (!el || isHidden(el)) continue
          const s = getStyle(el)

          if (checkBroken && !brokenReported.has(el)) {
            if (!inCodeContext(el) && !MONO.test(s.fontFamily)) {
              const hit = BROKEN_RE.exec(raw)
              let matched: string | null = hit ? hit[0].trim() : null
              if (!matched) {
                const elText = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
                if (
                  NULL_UNDEF_EXACT.test(elText) ||
                  NULL_UNDEF_LABEL.test(elText) ||
                  NULL_UNDEF_UNIT_AFTER.test(elText) ||
                  NULL_UNDEF_UNIT_BEFORE.test(elText)
                ) {
                  const kw = /\b(null|undefined)\b/i.exec(elText)
                  if (kw) matched = kw[1]!
                }
              }
              if (matched) {
                brokenReported.add(el)
                const source = sourceOf(el)
                out.push({
                  check: 'broken-value',
                  ...(source ? { source } : {}),
                  message: `text ${labelOf(el)} shows broken value "${matched}"`,
                  fix: 'replace the broken value with a real fallback or empty state',
                })
              }
            }
          }

          if (range && (checkSpill || checkOverlap)) {
            range.selectNodeContents(node)
            const rects = range.getClientRects()
            const anc = checkOverlap ? getAncInfo(el) : ROOT_ANC
            const stack = checkOverlap ? getStack(el) : ''
            for (let i = 0; i < rects.length; i++) {
              const rect = rects[i]!
              if (rect.width <= 1 || rect.height <= 1) continue
              if (checkSpill && !spillReported.has(el)) {
                const reason = checkRectSpill(el, rect.left, rect.top, rect.right, rect.bottom, true)
                if (reason) {
                  spillReported.add(el)
                  const source = sourceOf(el)
                  out.push({
                    check: 'text-spill',
                    ...(source ? { source } : {}),
                    message: `text ${labelOf(el)} ${reason}`,
                    fix: 'grow the container, wrap, or shorten the text with an ellipsis',
                  })
                }
              }
              if (checkOverlap) {
                const cl = Math.max(rect.left, anc.clipL)
                const ct = Math.max(rect.top, anc.clipT)
                const cr = Math.min(rect.right, anc.clipR)
                const cb = Math.min(rect.bottom, anc.clipB)
                if (cr - cl > 1 && cb - ct > 1) {
                  lines.push({ el, left: cl, top: ct, right: cr, bottom: cb, stack })
                }
              }
            }
          }
        }
      }

      if (checkSpill) {
        const controls = document.querySelectorAll(
          'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="link"]',
        )
        for (const ctrl of controls) {
          if (spillReported.has(ctrl) || isHidden(ctrl)) continue
          const r = getRect(ctrl)
          const reason = checkRectSpill(ctrl, r.left, r.top, r.right, r.bottom, false)
          if (reason) {
            spillReported.add(ctrl)
            const source = sourceOf(ctrl)
            out.push({
              check: 'text-spill',
              ...(source ? { source } : {}),
              message: `control ${labelOf(ctrl)} ${reason}`,
              fix: 'widen the container, allow wrapping, or move the control inside its box',
            })
          }
        }
      }

      if (checkOverlap && lines.length > 1) {
        lines.sort((a, b) => a.top - b.top)
        const pairSeen = new Set<string>()
        const elIds = new Map<Element, number>()
        let nextId = 1
        const idOf = (el: Element): number => {
          let id = elIds.get(el)
          if (id === undefined) {
            id = nextId++
            elIds.set(el, id)
          }
          return id
        }

        for (let i = 0; i < lines.length; i++) {
          const a = lines[i]!
          for (let j = i + 1; j < lines.length; j++) {
            const b = lines[j]!
            if (b.top >= a.bottom - TOL) break
            if (a.el === b.el) continue
            const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
            if (oy <= TOL) continue
            const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left)
            if (ox <= TOL) continue
            if (a.stack !== b.stack) continue
            if (a.el.contains(b.el) || b.el.contains(a.el)) continue

            const ia = idOf(a.el)
            const ib = idOf(b.el)
            const key = ia < ib ? `${ia}:${ib}` : `${ib}:${ia}`
            if (pairSeen.has(key)) continue

            const cx = (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2
            const cy = (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2
            if (cx >= 0 && cy >= 0 && cx <= window.innerWidth && cy <= window.innerHeight) {
              const hit = document.elementFromPoint(cx, cy)
              if (
                hit &&
                hit !== a.el &&
                hit !== b.el &&
                !a.el.contains(hit) &&
                !b.el.contains(hit) &&
                !hit.contains(a.el) &&
                !hit.contains(b.el)
              ) {
                continue
              }
            }

            pairSeen.add(key)
            const source = sourceOf(a.el) ?? sourceOf(b.el)
            out.push({
              check: 'text-overlap',
              ...(source ? { source } : {}),
              message: `text ${labelOf(a.el)} overlaps ${labelOf(b.el)} by ${Math.round(ox)}x${Math.round(oy)} px`,
              fix: 'give each text enough room or allow wrapping without overlapping',
            })
          }
        }
      }

      if (checkSquashed) {
        const parseRadiusPx = (raw: string, minSide: number): number => {
          if (!raw) return 0
          const first = raw.trim().split(/\s+/)[0] ?? '0'
          if (first.endsWith('%')) return (Number.parseFloat(first) / 100) * minSide
          return Number.parseFloat(first) || 0
        }

        const cssSquareCache = new Map<string, boolean>()
        let cachedRules: CSSStyleRule[] | null = null
        const getStyleRules = (): CSSStyleRule[] => {
          if (cachedRules) return cachedRules
          cachedRules = []
          for (let i = 0; i < document.styleSheets.length; i++) {
            try {
              const rules = document.styleSheets[i]!.cssRules
              for (let j = 0; j < rules.length; j++) {
                const rule = rules[j]
                if (rule instanceof CSSStyleRule && (rule.style.width || rule.style.height)) {
                  cachedRules.push(rule)
                }
              }
            } catch {
              // Cross-origin sheet cannot be read.
            }
          }
          return cachedRules
        }

        const hasEqualWrittenSize = (el: Element): boolean => {
          if (el instanceof HTMLElement) {
            const sw = el.style.width.trim()
            const sh = el.style.height.trim()
            if (sw && sh && FIXED_LENGTH.test(sw) && FIXED_LENGTH.test(sh)) return sw === sh
          }
          const aw = el.getAttribute('width')?.trim()
          const ah = el.getAttribute('height')?.trim()
          if (aw && ah && /^\d+(?:\.\d+)?(?:px)?$/.test(aw) && /^\d+(?:\.\d+)?(?:px)?$/.test(ah)) {
            return Number.parseFloat(aw) === Number.parseFloat(ah)
          }
          const cls = typeof el.className === 'string' ? el.className : ''
          if (cls) {
            let cached = cssSquareCache.get(cls)
            if (cached === undefined) {
              cached = false
              if (/\bsize-(?!full\b|auto\b|fit\b|min\b|max\b)[\w./[\]-]+/.test(cls)) {
                cached = true
              } else {
                const wm = /(?:^|\s)w-([\w./[\]-]+)(?:\s|$)/.exec(cls)
                const hm = /(?:^|\s)h-([\w./[\]-]+)(?:\s|$)/.exec(cls)
                if (wm && hm && wm[1] === hm[1] && !/^(?:full|auto|fit|min|max|screen)$/.test(wm[1]!)) {
                  cached = true
                }
              }
              cssSquareCache.set(cls, cached)
            }
            if (cached) return true
          }
          let ruleW = ''
          let ruleH = ''
          for (const rule of getStyleRules()) {
            try {
              if (!el.matches(rule.selectorText)) continue
              if (rule.style.width) ruleW = rule.style.width.trim()
              if (rule.style.height) ruleH = rule.style.height.trim()
            } catch {
              // Ignore unsupported selectors.
            }
          }
          return Boolean(ruleW && ruleH && FIXED_LENGTH.test(ruleW) && FIXED_LENGTH.test(ruleH) && ruleW === ruleH)
        }

        const elements = document.querySelectorAll('img, svg, div, span, button, a, i, figure')
        for (const el of elements) {
          const r = getRect(el)
          if (r.width <= 0 || r.height <= 0 || Math.abs(r.width - r.height) <= TOL) continue
          const tag = el.tagName.toLowerCase()
          const isMedia = tag === 'img' || tag === 'svg'
          if (!isMedia && (el.textContent ?? '').replace(/\s+/g, '').length > 2) continue
          if (isHidden(el)) continue
          const s = getStyle(el)
          const minSide = Math.min(r.width, r.height)
          const isRound =
            parseRadiusPx(s.borderTopLeftRadius, minSide) >= minSide * 0.5 &&
            parseRadiusPx(s.borderTopRightRadius, minSide) >= minSide * 0.5 &&
            parseRadiusPx(s.borderBottomRightRadius, minSide) >= minSide * 0.5 &&
            parseRadiusPx(s.borderBottomLeftRadius, minSide) >= minSide * 0.5
          const parent = el.parentElement
          const ps = parent ? getStyle(parent) : null
          const isMediaInFlexRow =
            isMedia &&
            ps !== null &&
            (ps.display === 'flex' || ps.display === 'inline-flex') &&
            (ps.flexDirection === 'row' || ps.flexDirection === 'row-reverse')

          if (!isRound && !isMediaInFlexRow) continue
          if (!hasEqualWrittenSize(el)) continue

          const source = sourceOf(el)
          out.push({
            check: 'squashed',
            ...(source ? { source } : {}),
            message: `${labelOf(el)} is drawn ${Math.round(r.width)}x${Math.round(r.height)} px instead of square`,
            fix: 'add flex-shrink: 0 or aspect-ratio: 1 so it stays round or square',
          })
        }
      }

      return out
    },
    {
      checkSpill: flags['text-spill'],
      checkOverlap: flags['text-overlap'],
      checkSquashed: flags.squashed,
      checkBroken: flags['broken-value'],
    },
  )
