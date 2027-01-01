import type { IsolatedWorld } from './isolated-world'

export const PHONE_CHECK_CODES = [
  'sideways-scroll',
  'wrapped-label',
  'covered-content',
  'tight-targets',
  'tiny-text',
  'input-zoom',
  'phone-table',
] as const

export type PhoneCheckCode = (typeof PHONE_CHECK_CODES)[number]

export type RawPhoneFinding = {
  check: PhoneCheckCode
  source?: string
  message: string
  fix: string
}

export type PhoneCheckFlags = Record<PhoneCheckCode, boolean>

/**
 * Runs phone-only layout and legibility checks in one isolated-world DOM walk.
 * Existing checks run at 430 px or less; `phone-table` runs at 480 px or less.
 * Performs no DOM writes.
 */
export const runPhoneChecks = (
  world: IsolatedWorld,
  flags: PhoneCheckFlags,
  opts: { crushedBarEnabled?: boolean } = {},
): Promise<RawPhoneFinding[]> =>
  world.run(
    ({ flags, crushedBarEnabled }) => {
      const frameW = document.documentElement.clientWidth || window.innerWidth
      const frameH = document.documentElement.clientHeight || window.innerHeight
      const isNarrow430 = frameW <= 430
      const isNarrow480 = frameW <= 480
      if (!isNarrow480) return []
      if (!isNarrow430 && !flags['phone-table']) return []

      const out: Array<{
        check: 'sideways-scroll' | 'wrapped-label' | 'covered-content' | 'tight-targets' | 'tiny-text' | 'input-zoom' | 'phone-table'
        source?: string
        message: string
        fix: string
      }> = []

      const styleCache = new Map<Element, CSSStyleDeclaration>()
      const rectCache = new Map<Element, DOMRect>()
      const hiddenCache = new Map<Element, boolean>()
      const coveredCache = new Map<Element, boolean>()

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

      const isCovered = (el: Element): boolean => {
        const cached = coveredCache.get(el)
        if (cached !== undefined) return cached
        const rect = getRect(el)
        let covered = false
        if (rect.width <= 0 || rect.height <= 0) {
          covered = true
        } else {
          const cx = rect.left + rect.width / 2
          const cy = rect.top + rect.height / 2
          if (cx >= 0 && cy >= 0 && cx <= frameW && cy <= frameH) {
            const hit = document.elementFromPoint(cx, cy)
            if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
              covered = true
            }
          }
        }
        coveredCache.set(el, covered)
        return covered
      }

      const isHidden = (el: Element): boolean => {
        const cached = hiddenCache.get(el)
        if (cached !== undefined) return cached
        const s = getStyle(el)
        let hidden = s.display === 'none' || s.visibility === 'hidden' || Number.parseFloat(s.opacity) <= 0.01
        if (!hidden && s.display !== 'contents' && el.tagName !== 'BOARD') {
          const r = getRect(el)
          if (r.width <= 0 || r.height <= 0) hidden = true
          else if (r.width <= 1 && r.height <= 1) hidden = true
          else if (s.clip === 'rect(0px, 0px, 0px, 0px)') hidden = true
          else if (s.clipPath && s.clipPath.includes('inset(50%')) hidden = true
        }
        if (!hidden && el.parentElement && el.parentElement !== document.documentElement) {
          hidden = isHidden(el.parentElement)
        }
        hiddenCache.set(el, hidden)
        return hidden
      }

      const isInScaledDown = (el: Element): boolean => {
        let cur: Element | null = el
        while (cur && cur !== document.documentElement) {
          const t = getStyle(cur).transform
          if (t && t !== 'none') {
            const m = /matrix\(([^)]+)\)/.exec(t)
            if (m) {
              const vals = m[1]!.split(',').map((v) => Number.parseFloat(v.trim()))
              if (vals.length >= 4 && (Math.abs(vals[0]!) < 0.85 || Math.abs(vals[3]!) < 0.85)) {
                return true
              }
            }
          }
          cur = cur.parentElement
        }
        return false
      }

      const sourceOf = (el: Element | null): string | undefined => {
        const stamped = el?.closest('[data-irsim-at]')
        return stamped?.getAttribute('data-irsim-at') || undefined
      }

      const labelOf = (el: Element | null): string => {
        if (!el) return 'element'
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
        if (text) return `"${text.length > 36 ? `${text.slice(0, 35)}…` : text}"`
        const aria = el.getAttribute('aria-label')?.trim()
        if (aria) return `"${aria}"`
        return `<${el.tagName.toLowerCase()}>`
      }

      const hasClippingAncestorX = (el: Element): boolean => {
        let cur = el.parentElement
        while (cur && cur !== document.body && cur !== document.documentElement) {
          const ox = getStyle(cur).overflowX
          if (ox === 'hidden' || ox === 'clip' || ox === 'auto' || ox === 'scroll') return true
          cur = cur.parentElement
        }
        return false
      }

      const BAR_SEL = 'nav, header, [role="navigation"], [role="tablist"], [role="toolbar"]'
      const BAR_CTRL_SEL = 'a[href], button, [role="tab"], [role="button"], [role="link"]'
      const range = document.createRange()

      const countLinesOf = (el: Element): { lines: number; wordBroken: boolean } => {
        const tops: number[] = []
        let wordBroken = false
        const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        for (let tn = tw.nextNode(); tn; tn = tw.nextNode()) {
          const raw = tn.textContent ?? ''
          if (!raw.trim()) continue
          const pe = tn.parentElement
          if (!pe || isHidden(pe) || pe.closest('[aria-hidden="true"]')) continue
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
          // Detect line breaks inside a single word.
          const wordRe = /\S+/g
          let match: RegExpExecArray | null
          while ((match = wordRe.exec(raw)) !== null) {
            if (match[0].length < 2) continue
            range.setStart(tn, match.index)
            range.setEnd(tn, match.index + match[0].length)
            const wRects = range.getClientRects()
            if (wRects.length >= 2) {
              const wTops: number[] = []
              for (let i = 0; i < wRects.length; i++) {
                const rc = wRects[i]!
                if (rc.width <= 1 || rc.height <= 1) continue
                const midY = rc.top + rc.height / 2
                if (!wTops.some((y) => Math.abs(y - midY) <= Math.max(4, rc.height * 0.45))) {
                  wTops.push(midY)
                }
              }
              if (wTops.length >= 2) {
                wordBroken = true
                break
              }
            }
          }
        }
        return { lines: tops.length, wordBroken }
      }

      // Single DOM traversal for shared fixed/sticky and sideways-overflow candidates.
      const needAllEls =
        isNarrow430 &&
        (flags['sideways-scroll'] || flags['covered-content'] || (flags['wrapped-label'] && crushedBarEnabled))
      const allEls = needAllEls ? document.body.querySelectorAll('*') : null
      const fixedOrSticky: Element[] = []
      if (allEls && (flags['covered-content'] || (flags['wrapped-label'] && crushedBarEnabled))) {
        for (const el of allEls) {
          const pos = getStyle(el).position
          if (pos === 'fixed' || pos === 'sticky') fixedOrSticky.push(el)
        }
      }

      // 1. sideways-scroll: page scrolls horizontally beyond the board width.
      if (isNarrow430 && flags['sideways-scroll'] && allEls) {
        const docScrollW = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
        let overflow = Math.round(docScrollW - frameW)
        let culprit: Element | null = null
        let worstOver = 0
        for (const el of allEls) {
          const r = getRect(el)
          const over = Math.max(r.right - frameW, -r.left)
          if (over <= 2) continue
          if (isHidden(el) || hasClippingAncestorX(el)) continue
          // Prefer the widest overflowing element, breaking ties in favor of a more specific child.
          if (over >= worstOver - 1) {
            worstOver = over
            culprit = el
          }
        }
        if (overflow <= 2 && worstOver > 2) {
          // Chromium can leave documentElement.scrollWidth equal to the viewport in LTR even when an unclipped box overflows.
          overflow = Math.round(worstOver)
        }
        if (overflow > 2 && (culprit || docScrollW > frameW + 2)) {
          const source = sourceOf(culprit)
          const detail = culprit ? ` at ${labelOf(culprit)}` : ''
          out.push({
            check: 'sideways-scroll',
            ...(source ? { source } : {}),
            message: `page scrolls sideways by ${overflow} px (wider than ${Math.round(frameW)} px)${detail}`,
            fix: 'constrain content to 100% width, shrink fixed widths, or wrap wide strips in an overflow-x: auto scroller',
          })
        }
      }

      // Collect bars that crushed-bar covers so wrapped-label does not double-report them.
      const crushedBarControls = new Set<Element>()
      if (isNarrow430 && flags['wrapped-label'] && crushedBarEnabled) {
        const bars = new Set<Element>(document.body.querySelectorAll(BAR_SEL))
        for (const el of fixedOrSticky) {
          const r = getRect(el)
          if (r.width < frameW * 0.85) continue
          if (el.querySelectorAll(BAR_CTRL_SEL).length >= 3) bars.add(el)
        }
        for (const bar of bars) {
          if (isHidden(bar) || isInScaledDown(bar)) continue
          const ctrls = [...bar.querySelectorAll(BAR_CTRL_SEL)].filter((c) => {
            if (isHidden(c)) return false
            const parentCtrl = c.parentElement?.closest(BAR_CTRL_SEL)
            return !parentCtrl || !bar.contains(parentCtrl)
          })
          if (ctrls.length < 2) continue
          for (const c of ctrls) crushedBarControls.add(c)
        }
      }

      // 2. wrapped-label: badge, chip, pill, tab or button label (1-3 words) wraps or breaks inside a word.
      if (isNarrow430 && flags['wrapped-label']) {
        const LABEL_CLASS_RE = /\b(?:badge|chip|pill|tag|status-?pill|tab)\b/i
        const CTRL_CANDIDATE_SEL = 'button, [role="button"], [role="tab"], [role="status"], summary, a[role="button"]'
        const candidates = new Set<Element>(document.body.querySelectorAll(CTRL_CANDIDATE_SEL))
        for (const el of document.body.querySelectorAll('span, div, a, label')) {
          if (LABEL_CLASS_RE.test(typeof el.className === 'string' ? el.className : '')) {
            candidates.add(el)
          }
        }

        const reportedWrapped = new Set<Element>()
        for (const el of candidates) {
          if (isHidden(el) || isInScaledDown(el)) continue
          if (el.closest('svg, [aria-hidden="true"]')) continue
          if (crushedBarControls.has(el)) continue
          // Skip if an ancestor candidate is already the same control (e.g. span inside button).
          let dup = false
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            if (candidates.has(p) && (p.matches(CTRL_CANDIDATE_SEL) || reportedWrapped.has(p))) {
              dup = true
              break
            }
          }
          if (dup) continue

          const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
          if (!text) continue
          const words = text.split(/\s+/).filter(Boolean)
          if (words.length < 1 || words.length > 3) continue

          // Skip card-like buttons with multiple distinct block children or tall containers.
          const r = getRect(el)
          if (r.height > 88) continue
          const childBlocks = [...el.children].filter((c) => {
            const d = getStyle(c).display
            return !isHidden(c) && (d === 'block' || d === 'flex' || d === 'grid')
          })
          if (childBlocks.length >= 2) continue

          // Skip plain link/span tags unless styled like a pill/badge/chip/tab or interactive control.
          const isControl = el.matches(CTRL_CANDIDATE_SEL)
          if (!isControl) {
            const s = getStyle(el)
            const hasBox =
              s.backgroundColor !== 'transparent' &&
              s.backgroundColor !== 'rgba(0, 0, 0, 0)'
            const hasBorder =
              (Number.parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none') ||
              (Number.parseFloat(s.borderLeftWidth) > 0 && s.borderLeftStyle !== 'none')
            if (!hasBox && !hasBorder) continue
          }

          const { lines, wordBroken } = countLinesOf(el)
          if (lines < 2 && !wordBroken) continue

          reportedWrapped.add(el)
          const source = sourceOf(el)
          const kind = el.matches('[role="tab"]')
            ? 'tab'
            : el.matches('button, [role="button"], a[role="button"], summary')
              ? 'button'
              : 'label'
          const reason = wordBroken
            ? 'breaks inside a word'
            : `wraps onto ${lines} lines`
          out.push({
            check: 'wrapped-label',
            ...(source ? { source } : {}),
            message: `${kind} ${labelOf(el)} ${reason} at ${Math.round(frameW)} px`,
            fix: 'shorten the label, add white-space: nowrap, widen the control, or stack it on its own row',
          })
        }
      }

      // 3. covered-content: fixed or sticky bar covers text or a control that cannot be scrolled clear.
      if (isNarrow430 && flags['covered-content']) {
        const scrollerOf = (el: Element): Element | null => {
          let cur = el.parentElement
          while (cur && cur !== document.body && cur !== document.documentElement) {
            const oy = getStyle(cur).overflowY
            if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 1) {
              return cur
            }
            cur = cur.parentElement
          }
          return document.scrollingElement || document.documentElement
        }

        const docScroller = document.scrollingElement || document.documentElement
        const docMaxScroll = Math.max(0, Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - frameH)
        const fixedBarScroller = (barEl: Element, barRect: DOMRect): Element => {
          if (docMaxScroll > 1) return docScroller
          let best: Element | null = null
          let bestArea = 0
          if (allEls) {
            for (const cand of allEls) {
              if (cand === barEl || barEl.contains(cand)) continue
              const oy = getStyle(cand).overflowY
              if (oy !== 'auto' && oy !== 'scroll') continue
              if (cand.scrollHeight <= cand.clientHeight + 1) continue
              if (isHidden(cand) || isInScaledDown(cand)) continue
              const cr = getRect(cand)
              const ox = Math.min(cr.right, barRect.right) - Math.max(cr.left, barRect.left)
              if (ox <= 4) continue
              const area = cr.width * cr.height
              if (area > bestArea) {
                bestArea = area
                best = cand
              }
            }
          }
          return best ?? docScroller
        }

        const CONTENT_CTRL_SEL =
          'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="tab"]'

        const bars: Array<{ el: Element; pos: 'top' | 'bottom'; rect: DOMRect; scroller: Element | null }> = []
        for (const el of fixedOrSticky) {
          if (isHidden(el) || isInScaledDown(el)) continue
          const s = getStyle(el)
          const r = getRect(el)
          if (r.height < 24 || r.width < frameW * 0.5) continue
          const nearTop = r.top <= 16 && r.bottom <= frameH * 0.45
          const nearBottom = r.bottom >= frameH - 16 && r.top >= frameH * 0.55
          if (!nearTop && !nearBottom) continue
          // Sticky bars cover their nearest scrolling ancestor; fixed bars cover the document or, in an app shell, the largest overlapping scroller.
          const scroller = s.position === 'sticky' ? scrollerOf(el) : fixedBarScroller(el, r)
          bars.push({ el, pos: nearTop ? 'top' : 'bottom', rect: r, scroller })
        }

        for (const bar of bars) {
          const scroller = bar.scroller
          if (!scroller) continue
          const isDoc = scroller === document.documentElement || scroller === document.body
          const currentScroll = isDoc ? window.scrollY : scroller.scrollTop
          const maxScroll = Math.max(
            0,
            isDoc
              ? Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - frameH
              : scroller.scrollHeight - scroller.clientHeight,
          )
          const scrollerTop = isDoc ? 0 : getRect(scroller).top
          const scrollerBottom = isDoc ? frameH : getRect(scroller).bottom

          const scope = isDoc ? document.body : scroller
          const candidates = new Set<Element>()
          for (const c of scope.querySelectorAll(CONTENT_CTRL_SEL)) candidates.add(c)
          const tw = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
          for (let tn = tw.nextNode(); tn; tn = tw.nextNode()) {
            if (!tn.textContent || !/[\p{L}\p{N}]/u.test(tn.textContent)) continue
            const pe = tn.parentElement
            if (pe) candidates.add(pe)
          }

          let worstEl: Element | null = null
          let worstHidden = 0
          for (const target of candidates) {
            if (bar.el.contains(target) || target.contains(bar.el)) continue
            if (bars.some((other) => other.el.contains(target))) continue
            if (isHidden(target) || isInScaledDown(target)) continue
            if (target.closest('[aria-hidden="true"]')) continue
            const r = getRect(target)
            if (r.width <= 1 || r.height <= 1) continue
            // Must overlap horizontally with the bar.
            const ox = Math.min(r.right, bar.rect.right) - Math.max(r.left, bar.rect.left)
            if (ox <= 4) continue

            if (bar.pos === 'top') {
              // At scrollTop = 0, element shifts down by currentScroll.
              const elTopAtStart = r.top + currentScroll
              const elBottomAtStart = r.bottom + currentScroll
              if (elBottomAtStart <= Math.max(scrollerTop, bar.rect.top) + 2) continue
              const hidden = Math.min(elBottomAtStart, bar.rect.bottom) - Math.max(elTopAtStart, bar.rect.top)
              if (hidden > 4 && elTopAtStart < bar.rect.bottom - 2 && hidden > worstHidden) {
                worstHidden = hidden
                worstEl = target
              }
            } else {
              // At scrollTop = maxScroll, element shifts up by (maxScroll - currentScroll).
              const delta = maxScroll - currentScroll
              const elTopAtEnd = r.top - delta
              const elBottomAtEnd = r.bottom - delta
              if (elTopAtEnd >= Math.min(scrollerBottom, bar.rect.bottom) - 2) continue
              const hidden = Math.min(elBottomAtEnd, bar.rect.bottom) - Math.max(elTopAtEnd, bar.rect.top)
              if (hidden > 4 && elBottomAtEnd > bar.rect.top + 2 && hidden > worstHidden) {
                worstHidden = hidden
                worstEl = target
              }
            }
          }

          if (worstEl) {
            const source = sourceOf(worstEl) ?? sourceOf(bar.el)
            const edge = bar.pos === 'top' ? 'start' : 'end'
            const which = bar.pos === 'top' ? 'first' : 'last'
            const padProp = bar.pos === 'top' ? 'padding-top' : 'padding-bottom'
            out.push({
              check: 'covered-content',
              ...(source ? { source } : {}),
              message: `${bar.pos} bar covers ${labelOf(worstEl)} (${Math.round(worstHidden)} px hidden) even at the ${edge} of the scroller`,
              fix: `add ${padProp} (at least ${Math.ceil(bar.rect.height)} px) to the scrollable content so the ${which} item clears the bar`,
            })
          }
        }
      }

      // 4. tight-targets: two controls closer than 8 px where one is smaller than 44 px.
      if (isNarrow430 && flags['tight-targets']) {
        const TARGET_SEL =
          'button:not([disabled]), a[href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"]'
        const GROUP_CLASS_RE = /\b(?:segmented|btn-group|button-group|joined|toggle-group|pill-group|input-group|btn-toolbar)\b/i

        const targets = [...document.body.querySelectorAll(TARGET_SEL)].filter((el) => {
          if (isHidden(el) || isInScaledDown(el)) return false
          if (el.closest('[aria-hidden="true"]')) return false
          if (el.matches('input[type="checkbox"], input[type="radio"]') && el.closest('label')) return false
          return true
        })

        const isGroupedPair = (a: Element, b: Element): boolean => {
          let cur: Element | null = a.parentElement
          for (let depth = 0; depth < 2 && cur && cur !== document.body; depth++, cur = cur.parentElement) {
            if (!cur.contains(b)) continue
            const role = cur.getAttribute('role')
            if (role === 'group' || role === 'radiogroup' || role === 'tablist') return true
            if (cur.hasAttribute('data-segmented') || cur.hasAttribute('data-joined')) return true
            if (GROUP_CLASS_RE.test(typeof cur.className === 'string' ? cur.className : '')) return true
            // Visually joined controls touching with 0-1 px gap and flat inner corners.
            const ra = getRect(a)
            const rb = getRect(b)
            const dx = Math.max(0, rb.left - ra.right, ra.left - rb.right)
            const dy = Math.max(0, rb.top - ra.bottom, ra.top - rb.bottom)
            const gap = Math.hypot(dx, dy)
            if (gap <= 1.5) {
              const sa = getStyle(a)
              const sb = getStyle(b)
              const leftEl = ra.left <= rb.left ? sa : sb
              const rightEl = ra.left <= rb.left ? sb : sa
              if (
                Number.parseFloat(leftEl.borderTopRightRadius) === 0 &&
                Number.parseFloat(leftEl.borderBottomRightRadius) === 0 &&
                Number.parseFloat(rightEl.borderTopLeftRadius) === 0 &&
                Number.parseFloat(rightEl.borderBottomLeftRadius) === 0
              ) {
                return true
              }
            }
          }
          return false
        }

        const tightPairs: Array<{ i: number; j: number; gap: number; small: DOMRect }> = []
        for (let i = 0; i < targets.length; i++) {
          const a = targets[i]!
          const ra = getRect(a)
          for (let j = i + 1; j < targets.length; j++) {
            const b = targets[j]!
            if (a.contains(b) || b.contains(a)) continue
            const rb = getRect(b)
            const dx = Math.max(0, rb.left - ra.right, ra.left - rb.right)
            if (dx >= 7.5) continue
            const dy = Math.max(0, rb.top - ra.bottom, ra.top - rb.bottom)
            if (dy >= 7.5) continue
            const gap = Math.hypot(dx, dy)
            if (gap >= 7.5) continue
            const oneSmall = ra.width < 44 || ra.height < 44 || rb.width < 44 || rb.height < 44
            if (!oneSmall) continue
            if (isGroupedPair(a, b)) continue
            if (isCovered(a) || isCovered(b)) continue
            const small = ra.width * ra.height <= rb.width * rb.height ? ra : rb
            tightPairs.push({ i, j, gap, small })
          }
        }

        if (tightPairs.length > 0) {
          const parent = new Map<number, number>()
          const find = (x: number): number => {
            let root = x
            while (parent.has(root) && parent.get(root) !== root) root = parent.get(root)!
            let cur = x
            while (parent.has(cur) && parent.get(cur) !== root) {
              const next = parent.get(cur)!
              parent.set(cur, root)
              cur = next
            }
            return root
          }
          const union = (x: number, y: number): void => {
            const rx = find(x)
            const ry = find(y)
            if (rx !== ry) parent.set(ry, rx)
          }
          for (const p of tightPairs) {
            if (!parent.has(p.i)) parent.set(p.i, p.i)
            if (!parent.has(p.j)) parent.set(p.j, p.j)
            union(p.i, p.j)
          }

          const groups = new Map<
            number,
            { members: Set<number>; firstA: number; firstB: number; minGap: number; small: DOMRect }
          >()
          for (const p of tightPairs) {
            const root = find(p.i)
            let g = groups.get(root)
            if (!g) {
              g = { members: new Set(), firstA: p.i, firstB: p.j, minGap: p.gap, small: p.small }
              groups.set(root, g)
            }
            g.members.add(p.i)
            g.members.add(p.j)
            if (p.gap < g.minGap) g.minGap = p.gap
            if (p.small.width * p.small.height < g.small.width * g.small.height) g.small = p.small
          }

          for (const g of groups.values()) {
            const a = targets[g.firstA]!
            const b = targets[g.firstB]!
            const source = sourceOf(a) ?? sourceOf(b)
            const sizeText = `${Math.round(g.small.width)}x${Math.round(g.small.height)} px`
            const message =
              g.members.size === 2
                ? `controls ${labelOf(a)} and ${labelOf(b)} are ${Math.round(g.minGap)} px apart and one is ${sizeText} (under 44 px)`
                : `group of ${g.members.size} controls (including ${labelOf(a)} and ${labelOf(b)}) has gaps down to ${Math.round(g.minGap)} px and a control is ${sizeText} (under 44 px)`
            out.push({
              check: 'tight-targets',
              ...(source ? { source } : {}),
              message,
              fix: 'add at least 8 px gap between adjacent controls, or enlarge both targets to at least 44x44 px',
            })
          }
        }
      }

      // 5. tiny-text: readable text rendered under 12 px on a phone, grouped by font size per board.
      if (isNarrow430 && flags['tiny-text']) {
        const seenTiny = new Set<Element>()
        const bySize = new Map<string, { count: number; firstEl: Element; sample: string; sizeLabel: string }>()
        const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let tn = tw.nextNode(); tn; tn = tw.nextNode()) {
          const raw = tn.textContent ?? ''
          if (!/[\p{L}\p{N}]/u.test(raw)) continue
          const el = tn.parentElement
          if (!el || seenTiny.has(el)) continue
          const fs = Number.parseFloat(getStyle(el).fontSize)
          if (!Number.isFinite(fs) || fs >= 11.9) continue
          if (el.closest('svg, script, style, noscript, [aria-hidden="true"]')) continue
          if (isHidden(el) || isInScaledDown(el)) continue
          seenTiny.add(el)
          const sizeLabel = Number.isInteger(Math.round(fs * 10) / 10) ? String(Math.round(fs)) : fs.toFixed(1)
          const existing = bySize.get(sizeLabel)
          if (existing) {
            existing.count += 1
          } else {
            bySize.set(sizeLabel, { count: 1, firstEl: el, sample: labelOf(el), sizeLabel })
          }
        }
        for (const group of bySize.values()) {
          const source = sourceOf(group.firstEl)
          const message =
            group.count === 1
              ? `text ${group.sample} is ${group.sizeLabel} px (under 12 px)`
              : `${group.count} texts (including ${group.sample}) are ${group.sizeLabel} px (under 12 px)`
          out.push({
            check: 'tiny-text',
            ...(source ? { source } : {}),
            message,
            fix: 'raise font-size to at least 12 px so it stays legible on a phone',
          })
        }
      }

      // 6. input-zoom: iOS zooms the page when a focused field has text under 16 px.
      if (isNarrow430 && flags['input-zoom']) {
        const FIELD_SEL =
          'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="image"]), textarea, select, [contenteditable]:not([contenteditable="false"])'
        for (const el of document.body.querySelectorAll(FIELD_SEL)) {
          if (el.matches(':disabled, [readonly]') || isHidden(el) || isInScaledDown(el)) continue
          const fs = Number.parseFloat(getStyle(el).fontSize)
          if (!Number.isFinite(fs) || fs >= 15.9) continue
          const source = sourceOf(el)
          const name = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name')
          out.push({
            check: 'input-zoom',
            ...(source ? { source } : {}),
            message: `field ${name ? `"${name}"` : `<${el.tagName.toLowerCase()}>`} has ${Math.round(fs * 10) / 10} px text, so iOS zooms the page on focus`,
            fix: 'set font-size to at least 16 px on fields of phone boards',
          })
        }
      }

      // 7. phone-table: narrow boards (480 px or less) where a table or card list
      // detaches column headers from values or packs 6+ unlabeled figures per item.
      if (isNarrow480 && flags['phone-table']) {
        const TABLE_SEL = 'table, [role="table"], [role="grid"]'
        const isInHScroller = (el: Element): boolean => {
          let cur: Element | null = el
          while (cur && cur !== document.body && cur !== document.documentElement) {
            const ox = getStyle(cur).overflowX
            if ((ox === 'auto' || ox === 'scroll') && cur.scrollWidth > cur.clientWidth + 4) {
              return true
            }
            cur = cur.parentElement
          }
          return false
        }
        const hasVisibleLetters = (t: string): boolean => /[\p{L}]{2,}/u.test(t)
        const UNIT_SUFFIX_RE = /^(?:%|k|m|b|ms|s|min|hr|h|d|w|px|pt|em|rem|sar|usd|eur|gbp|x)$/i
        const isNumericValue = (raw: string): boolean => {
          const t = raw.replace(/\s+/g, ' ').trim()
          if (!t || t.length > 18) return false
          if (/^[—–-]$/.test(t)) return true
          if (!/\d/.test(t)) return false
          const digitGroups = t.match(/\d+/g) ?? []
          if (digitGroups.length >= 3 && /\s/.test(t)) return false
          const stripped = t
            .replace(/^[-+−(]?\s*[$€£¥﷼]?\s*/u, '')
            .replace(/[)]$/, '')
            .trim()
          const unitMatch = /^(\d[\d,.\s]*)\s*([\p{L}%]+)?$/u.exec(stripped)
          if (!unitMatch) return false
          const unit = unitMatch[2]
          if (unit && !UNIT_SUFFIX_RE.test(unit)) return false
          return true
        }
        const hasInlineLabel = (cell: Element, row: Element): boolean => {
          const fullText = (cell.textContent ?? '').replace(/\s+/g, ' ').trim()
          if (!fullText) return false
          if (!isNumericValue(fullText)) return true
          const parent = cell.parentElement
          if (parent && parent !== row && row.contains(parent)) {
            const parentText = (parent.textContent ?? '').replace(/\s+/g, ' ').trim()
            const withoutNum = parentText.replace(fullText, '').trim()
            if (hasVisibleLetters(withoutNum)) return true
          }
          for (const pseudo of ['::before', '::after'] as const) {
            const c = getComputedStyle(cell, pseudo).content
            if (c && c !== 'none' && c !== 'normal') {
              const unquoted = c.replace(/^["']|["']$/g, '').trim()
              if (hasVisibleLetters(unquoted)) return true
            }
          }
          return false
        }
        const hasVisualPriority = (cells: Element[]): boolean => {
          if (cells.length < 2) return true
          const sizes = cells.map((c) => Number.parseFloat(getStyle(c).fontSize) || 14)
          const maxSize = Math.max(...sizes)
          const minSize = Math.min(...sizes)
          if (minSize > 0 && maxSize / minSize >= 1.25) return true
          const weights = cells.map((c) => Number.parseInt(getStyle(c).fontWeight, 10) || 400)
          const maxW = Math.max(...weights)
          const minW = Math.min(...weights)
          if (maxW - minW >= 250 && weights.filter((w) => w === maxW).length === 1) {
            return true
          }
          return false
        }
        const groupByLine = (cells: Element[]): Array<{ top: number; bottom: number; midY: number; cells: Element[] }> => {
          const lines: Array<{ top: number; bottom: number; midY: number; cells: Element[] }> = []
          for (const c of cells) {
            const r = getRect(c)
            const midY = r.top + r.height / 2
            const hit = lines.find((ln) => Math.abs(ln.midY - midY) <= Math.max(8, r.height * 0.6))
            if (hit) {
              hit.cells.push(c)
              hit.top = Math.min(hit.top, r.top)
              hit.bottom = Math.max(hit.bottom, r.bottom)
            } else {
              lines.push({ top: r.top, bottom: r.bottom, midY, cells: [c] })
            }
          }
          return lines.sort((a, b) => a.top - b.top)
        }
        const reportTable = (
          el: Element,
          figCount: number,
          reasons: string[],
          sourceEl: Element | null,
        ) => {
          const aria = el.getAttribute('aria-label')?.trim()
          const caption = el.tagName === 'TABLE' ? el.querySelector('caption')?.textContent?.trim() : ''
          const name = aria || caption
          const label = name ? `"${name.length > 36 ? `${name.slice(0, 35)}…` : name}"` : `<${el.tagName.toLowerCase()}>`
          const source = sourceOf(sourceEl ?? el)
          out.push({
            check: 'phone-table',
            ...(source ? { source } : {}),
            message: `table ${label} packs ${figCount} unlabeled figures per row at ${Math.round(frameW)} px (${reasons.join(', ')})`,
            fix: 'show 2–3 key figures per card with inline labels, move the rest to a detail view, or wrap the table in an overflow-x: auto scroller',
          })
        }

        const tableCandidates = [...document.body.querySelectorAll(TABLE_SEL)].filter(
          (el) => !isHidden(el) && !isInScaledDown(el) && !isInHScroller(el),
        )
        for (const table of tableCandidates) {
          if (table.parentElement?.closest(TABLE_SEL)) continue
          const allRows = [...table.querySelectorAll('tr, [role="row"]')].filter(
            (r) => !isHidden(r) && r.closest(TABLE_SEL) === table,
          )
          if (allRows.length < 2) continue
          let headerRow: Element | null = null
          let headerCells: Element[] = []
          const dataRows: Element[] = []
          for (const row of allRows) {
            const explicitHeaders = [...row.querySelectorAll('th, [role="columnheader"]')].filter(
              (h) => !isHidden(h) && h.closest('tr, [role="row"]') === row,
            )
            const inThead = row.closest('thead') !== null
            if (!headerRow && (inThead || explicitHeaders.length >= 2)) {
              headerRow = row
              headerCells = explicitHeaders
              continue
            }
            dataRows.push(row)
          }
          if (!headerRow) {
            const firstCells = [...allRows[0]!.children].filter((c) => !isHidden(c))
            if (firstCells.length >= 4 && firstCells.every((c) => !isNumericValue(c.textContent ?? ''))) {
              headerRow = allRows[0]!
              headerCells = firstCells
              dataRows.shift()
            }
          }
          if (dataRows.length === 0) continue
          const headerRect = headerRow ? getRect(headerRow) : null
          const visibleHeaderCount = headerCells.filter((h) => {
            const txt = (h.textContent ?? '').replace(/\s+/g, ' ').trim()
            return txt.length > 0 && !isHidden(h)
          }).length

          let worstFigCount = 0
          let worstRow: Element | null = null
          let detachedHeader = false
          let noPriority = false

          for (let rowIdx = 0; rowIdx < dataRows.length; rowIdx++) {
            const row = dataRows[rowIdx]!
            const cells = [...row.querySelectorAll('td, [role="cell"]')].filter(
              (c) => !isHidden(c) && c.closest('tr, [role="row"]') === row,
            )
            const numericCells = cells.filter((c) => {
              const txt = (c.textContent ?? '').replace(/\s+/g, ' ').trim()
              return txt.length > 0 && isNumericValue(txt) && !hasInlineLabel(c, row)
            })
            if (numericCells.length < 4) continue
            const numLines = groupByLine(numericCells)
            const mainLine = numLines.reduce((best, cur) => (cur.cells.length > best.cells.length ? cur : best), numLines[0]!)
            if (mainLine.cells.length < 4) continue

            const rowHeaders = [...row.querySelectorAll('[role="rowheader"], th, a, b, strong')].filter(
              (el) => !isHidden(el) && el.closest('tr, [role="row"]') === row && !mainLine.cells.some((c) => c.contains(el)),
            )
            const hasNameAbove = rowHeaders.some((el) => {
              const r = getRect(el)
              if (r.height < 6 || r.width < 20) return false
              const txt = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
              if (!txt || isNumericValue(txt)) return false
              return r.bottom <= mainLine.top + 6
            })
            const headerFarAbove =
              headerRect !== null &&
              mainLine.top - headerRect.bottom > Math.max(headerRect.height * 1.4, 42)
            const rowDetached =
              visibleHeaderCount >= 4 && (hasNameAbove || (rowIdx === 0 && headerFarAbove))
            const rowCrowded = mainLine.cells.length >= 6

            if (!rowDetached && !rowCrowded) continue

            if (mainLine.cells.length > worstFigCount) {
              worstFigCount = mainLine.cells.length
              worstRow = row
              detachedHeader = detachedHeader || rowDetached
              noPriority = noPriority || !hasVisualPriority(mainLine.cells)
            } else {
              if (rowDetached) detachedHeader = true
              if (!hasVisualPriority(mainLine.cells)) noPriority = true
            }
          }

          if (worstFigCount > 0 && worstRow) {
            const reasons: string[] = []
            if (detachedHeader) reasons.push('column headers detached from values')
            if (worstFigCount >= 6) reasons.push('too many unlabeled figures')
            if (noPriority) reasons.push('no clear visual priority among figures')
            if (reasons.length === 0) reasons.push('unlabeled values in a narrow table')
            reportTable(table, worstFigCount, reasons, worstRow)
          }
        }
      }

      return out
    },
    { flags, crushedBarEnabled: Boolean(opts.crushedBarEnabled) },
  )
