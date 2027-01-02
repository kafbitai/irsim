import type { IsolatedWorld } from './isolated-world'

export const LIVE_MOTION_CHECK_CODES = [
  'live-state-name',
  'motion-tempo',
  'motion-sync',
  'tabular-numbers',
] as const

export type LiveMotionCheckCode = (typeof LIVE_MOTION_CHECK_CODES)[number]

export type LiveMotionCheckFlags = Record<LiveMotionCheckCode, boolean>

export type RawLiveMotionFinding = {
  check: LiveMotionCheckCode
  source?: string
  message: string
  fix: string
}

/**
 * Deterministic checks for live agent states, motion pacing/synchronization,
 * and tabular numeric alignment. Runs in an isolated world with no DOM writes.
 */
export const runLiveMotionChecks = (
  world: IsolatedWorld,
  flags: LiveMotionCheckFlags,
): Promise<RawLiveMotionFinding[]> =>
  world.run(
    ({ flags }) => {
      const out: Array<{
        check: 'live-state-name' | 'motion-tempo' | 'motion-sync' | 'tabular-numbers'
        source?: string
        message: string
        fix: string
      }> = []

      const sourceOf = (el: Element | null): string | undefined => {
        const stamped = el?.closest('[data-irsim-at]')
        return stamped?.getAttribute('data-irsim-at') || undefined
      }

      const isVisible = (el: Element): boolean => {
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return false
        const s = getComputedStyle(el)
        return s.display !== 'none' && s.visibility !== 'hidden'
      }

      const isScreenReaderOnly = (el: Element): boolean => {
        const s = getComputedStyle(el)
        if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') return false
        const r = el.getBoundingClientRect()
        if (s.clip === 'rect(0px, 0px, 0px, 0px)') return true
        if (s.clipPath && s.clipPath.includes('inset(50%')) return true
        if (r.width <= 1 && r.height <= 1 && (s.position === 'absolute' || s.position === 'fixed')) return true
        return false
      }

      const tagLabel = (el: Element): string => {
        const role = el.getAttribute('role')
        return `<${el.tagName.toLowerCase()}${role ? ` role="${role}"` : ''}>`
      }

      const shortText = (raw: string, max = 32): string => {
        const compact = raw.replace(/\s+/g, ' ').trim()
        return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact
      }

      /** Accessible text contributed by an element and its non-aria-hidden descendants (including sr-only text). */
      const accessibleText = (el: Element): string => {
        const ariaLabel = el.getAttribute('aria-label')?.trim()
        if (ariaLabel) return ariaLabel
        const labelledBy = el.getAttribute('aria-labelledby')?.trim()
        if (labelledBy) {
          const parts = labelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
            .filter(Boolean)
          if (parts.length > 0) return parts.join(' ')
        }
        const parts: string[] = []
        const walk = (node: Node) => {
          if (node.nodeType === Node.TEXT_NODE) {
            const t = node.textContent?.trim()
            if (t) parts.push(t)
            return
          }
          if (!(node instanceof Element)) return
          if (node.getAttribute('aria-hidden') === 'true') return
          const s = getComputedStyle(node)
          if (s.display === 'none' || s.visibility === 'hidden') return
          const alt = node.getAttribute('alt')?.trim()
          if (alt) {
            parts.push(alt)
            return
          }
          const innerLabel = node.getAttribute('aria-label')?.trim()
          if (innerLabel) {
            parts.push(innerLabel)
            return
          }
          if (node.tagName.toLowerCase() === 'title' && node.parentElement?.tagName.toLowerCase() === 'svg') {
            const t = node.textContent?.trim()
            if (t) parts.push(t)
            return
          }
          for (const child of node.childNodes) walk(child)
        }
        walk(el)
        return parts.join(' ').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
      }

      const getAnims = document.getAnimations as ((options?: { subtree?: boolean }) => Animation[]) | undefined
      const allAnims = typeof getAnims === 'function' ? getAnims.call(document, { subtree: true }) : []

      type InfiniteAnim = {
        anim: Animation
        target: Element
        name: string
        duration: number
        delay: number
        isSpinner: boolean
      }

      const infiniteAnims: InfiniteAnim[] = []
      for (const anim of allAnims) {
        if (anim.playState === 'finished' || anim.playState === 'paused') continue
        const effect = anim.effect as KeyframeEffect | null
        if (!effect || typeof effect.getTiming !== 'function') continue
        const timing = effect.getTiming()
        if (timing.iterations !== Infinity) continue
        const rawDuration = typeof timing.duration === 'number' ? timing.duration : 0
        if (rawDuration <= 0) continue
        const rate = Math.abs(anim.playbackRate || 1)
        const duration = rawDuration / (rate > 0 ? rate : 1)
        const delay = typeof timing.delay === 'number' ? timing.delay : 0
        const target = effect.target instanceof Element ? effect.target : null
        if (!target || !isVisible(target)) continue

        const cssAnim = anim as CSSAnimation
        const name = typeof cssAnim.animationName === 'string' && cssAnim.animationName ? cssAnim.animationName : ''
        const keyframes = typeof effect.getKeyframes === 'function' ? effect.getKeyframes() : []
        const hasOpacity = keyframes.some((kf) => 'opacity' in kf)
        const hasRotate = keyframes.some((kf) => {
          const transform = typeof kf.transform === 'string' ? kf.transform : ''
          const rotate = typeof kf.rotate === 'string' && kf.rotate !== 'none'
          return /rotate/i.test(transform) || rotate || '--aura-angle' in kf
        })
        const isSpinner = hasRotate || (/spin|rotate/i.test(name) && !hasOpacity)

        infiniteAnims.push({ anim, target, name, duration, delay, isSpinner })
      }

      // 1. live-state-name: live regions and non-hidden animated indicators must have an accessible name/label.
      if (flags['live-state-name']) {
        const liveRegions = document.querySelectorAll(
          '[role="status"], [role="alert"], [role="progressbar"], [aria-live="polite"], [aria-live="assertive"]',
        )
        const reportedLive = new Set<Element>()
        for (const el of liveRegions) {
          if (el.getAttribute('aria-hidden') === 'true' || el.closest('[aria-hidden="true"]')) continue
          if (!isVisible(el) && !isScreenReaderOnly(el)) continue
          const name = accessibleText(el) || el.getAttribute('title')?.trim() || ''
          if (!name) {
            reportedLive.add(el)
            const source = sourceOf(el)
            out.push({
              check: 'live-state-name',
              ...(source ? { source } : {}),
              message: `live region ${tagLabel(el)} has no accessible name or status text`,
              fix: 'add visible status text, screen-reader text, or aria-label describing the state',
            })
          }
        }

        const reportedIndicatorContainers = new Set<Element>()
        for (const item of infiniteAnims) {
          const el = item.target
          if (el.getAttribute('aria-hidden') === 'true' || el.closest('[aria-hidden="true"]')) continue
          if (el.closest('[role="status"], [role="alert"], [role="progressbar"], [aria-live="polite"], [aria-live="assertive"], [aria-busy="true"]')) continue
          if (el.closest('button, a[href], label') && accessibleText(el.closest('button, a[href], label')!)) continue
          const selfName = accessibleText(el) || el.getAttribute('title')?.trim() || ''
          if (selfName) continue
          // Group sibling animated indicators under their parent so dot grids/skeleton lists report once.
          const container = el.parentElement ?? el
          if (reportedIndicatorContainers.has(container) || reportedLive.has(el)) continue
          reportedIndicatorContainers.add(container)
          const source = sourceOf(el)
          out.push({
            check: 'live-state-name',
            ...(source ? { source } : {}),
            message: `animated indicator ${tagLabel(el)}${item.name ? ` ("${item.name}")` : ''} has no accessible name or live region`,
            fix: 'add aria-label or visible status text inside a role="status" region, or mark purely decorative motion aria-hidden="true"',
          })
        }
      }

      // 2. motion-tempo: flag overly fast / harsh infinite animation loops.
      if (flags['motion-tempo']) {
        const MIN_SPINNER_MS = 500
        const MIN_PULSE_MS = 800
        const reportedTempo = new Set<string>()
        for (const item of infiniteAnims) {
          if (item.target.closest('[aria-hidden="true"]') && !item.isSpinner) {
            // Still check fast decorative strobes/flashes under 500 ms.
            if (item.duration >= MIN_SPINNER_MS) continue
          }
          const minMs = item.isSpinner ? MIN_SPINNER_MS : MIN_PULSE_MS
          if (item.duration >= minMs) continue
          const parentKey = item.target.parentElement?.tagName ?? ''
          const key = `${item.name}|${Math.round(item.duration)}|${parentKey}`
          if (reportedTempo.has(key)) continue
          reportedTempo.add(key)
          const source = sourceOf(item.target)
          const kind = item.isSpinner ? 'spinner' : 'pulse/loop'
          const range = item.isSpinner ? '0.7–1 s' : '1.2–3 s'
          const label = item.name ? `"${item.name}"` : tagLabel(item.target)
          out.push({
            check: 'motion-tempo',
            ...(source ? { source } : {}),
            message: `animation ${label} loops every ${Math.round(item.duration)} ms (too fast for a ${kind}; aim for ${range})`,
            fix: `slow the animation duration to ${range} so it does not feel harsh or frantic`,
          })
        }
      }

      // 3. motion-sync: catch sibling animations in the same container drifting out of step.
      if (flags['motion-sync']) {
        const groups = new Map<string, InfiniteAnim[]>()
        const parentIds = new WeakMap<Element, number>()
        let nextParentId = 0
        for (const item of infiniteAnims) {
          const el = item.target
          if (el.getAttribute('aria-hidden') === 'true' || el.closest('[aria-hidden="true"]')) continue
          const parent = el.parentElement
          if (!parent) continue
          let parentIdx = parentIds.get(parent)
          if (parentIdx === undefined) {
            parentIdx = nextParentId++
            parentIds.set(parent, parentIdx)
          }
          const key = `${parent.tagName}#${parentIdx}|${item.name}`
          const list = groups.get(key)
          if (list) list.push(item)
          else groups.set(key, [item])
        }

        const isUniformStagger = (delays: number[]): boolean => {
          if (delays.length < 2) return true
          const sorted = [...delays].sort((a, b) => a - b)
          const spread = sorted[sorted.length - 1]! - sorted[0]!
          if (spread <= 50) return true
          if (spread > 1500) return false
          const steps: number[] = []
          for (let i = 1; i < sorted.length; i++) steps.push(sorted[i]! - sorted[i - 1]!)
          const first = steps[0]!
          if (first <= 0 || first > 250) return false
          return steps.every((s) => Math.abs(s - first) <= 20)
        }

        for (const items of groups.values()) {
          if (items.length < 2) continue
          const durations = items.map((i) => i.duration)
          const minDur = Math.min(...durations)
          const maxDur = Math.max(...durations)
          const delays = items.map((i) => i.delay)
          const minDelay = Math.min(...delays)
          const maxDelay = Math.max(...delays)
          const first = items[0]!
          const label = first.name ? `"${first.name}"` : 'sibling animations'

          if (maxDur - minDur > 100) {
            const source = sourceOf(first.target)
            out.push({
              check: 'motion-sync',
              ...(source ? { source } : {}),
              message: `${items.length} siblings running ${label} have mismatched durations (${Math.round(minDur)}–${Math.round(maxDur)} ms)`,
              fix: 'use the same animation duration across sibling items in a group or list',
            })
          } else if (maxDelay - minDelay > 50 && !isUniformStagger(delays)) {
            const source = sourceOf(first.target)
            out.push({
              check: 'motion-sync',
              ...(source ? { source } : {}),
              message: `${items.length} siblings running ${label} have irregular delays (${Math.round(minDelay)}–${Math.round(maxDelay)} ms)`,
              fix: 'sync sibling animations with the same delay or a uniform fixed stagger step',
            })
          }
        }
      }

      // 4. tabular-numbers: timers/counters and aligned numeric table columns should use tabular-nums.
      if (flags['tabular-numbers']) {
        const MONO_RE = /\b(?:mono|monospace|courier|consolas|menlo|monaco|fira code|jetbrains|geist mono)\b/i
        const TIMER_RE = /^(?:\d{1,2}:\d{2}(?::\d{2})?|\d+(?:\.\d+)?\s*(?:ms|s|sec|min|m|h))$/i
        const NUMERIC_CELL_RE = /^[+\-−$€£¥\s]*\d[\d,.\s]*(?:%|ms|s|px|KB|MB|GB|TB|k|K|M|B)?$/

        const hasTabular = (el: Element): boolean => {
          const s = getComputedStyle(el)
          if (s.fontVariantNumeric && s.fontVariantNumeric.includes('tabular-nums')) return true
          if (s.fontFeatureSettings && /"tnum"(?:\s+(?:1|on))?/i.test(s.fontFeatureSettings)) return true
          if (s.fontFamily && MONO_RE.test(s.fontFamily)) return true
          return false
        }

        const reportedTimers = new Set<Element>()
        const candidates = document.querySelectorAll('[role="timer"], [role="status"], [aria-live], span, time, div, p')
        for (const el of candidates) {
          if (el.children.length > 0) continue
          if (el.closest('code, pre, svg, [aria-hidden="true"]')) continue
          if (!isVisible(el)) continue
          const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
          if (!text || text.length > 20) continue
          if (!TIMER_RE.test(text)) continue
          if (hasTabular(el)) continue
          // Prefer elements inside a live/timer context, or explicit clock format (MM:SS).
          const isClock = /^\d{1,2}:\d{2}(?::\d{2})?$/.test(text)
          const isLive = Boolean(el.closest('[role="timer"], [role="status"], [aria-live="polite"], [aria-live="assertive"]'))
          if (!isClock && !isLive) continue
          reportedTimers.add(el)
          const source = sourceOf(el)
          out.push({
            check: 'tabular-numbers',
            ...(source ? { source } : {}),
            message: `timer/counter "${shortText(text)}" does not use font-variant-numeric: tabular-nums`,
            fix: 'add font-variant-numeric: tabular-nums so digits do not shift width as values update',
          })
        }

        // Check numeric columns in tables and ARIA grids/tables.
        const tables = document.querySelectorAll('table, [role="table"], [role="grid"]')
        for (const table of tables) {
          if (table.closest('[aria-hidden="true"]')) continue
          if (!isVisible(table)) continue
          const rows = [...table.querySelectorAll('tr, [role="row"]')].filter((r) => r.closest('table, [role="table"], [role="grid"]') === table)
          const colStats = new Map<number, { count: number; sample: string; firstEl: Element; missingTabular: number }>()
          for (const row of rows) {
            const cells = [...row.children].filter((c) => {
              const tag = c.tagName.toLowerCase()
              const role = c.getAttribute('role')
              return tag === 'td' || role === 'cell' || role === 'gridcell'
            })
            cells.forEach((cell, colIdx) => {
              if (!isVisible(cell)) return
              if (reportedTimers.has(cell)) return
              const text = (cell.textContent ?? '').replace(/\s+/g, ' ').trim()
              if (!text || !/\d/.test(text) || !NUMERIC_CELL_RE.test(text)) return
              const stat = colStats.get(colIdx) ?? { count: 0, sample: text, firstEl: cell, missingTabular: 0 }
              stat.count += 1
              if (!hasTabular(cell)) stat.missingTabular += 1
              colStats.set(colIdx, stat)
            })
          }
          for (const stat of colStats.values()) {
            if (stat.count < 2 || stat.missingTabular < 2) continue
            const source = sourceOf(stat.firstEl)
            out.push({
              check: 'tabular-numbers',
              ...(source ? { source } : {}),
              message: `numeric table column (${stat.count} cells, e.g. "${shortText(stat.sample)}") does not use font-variant-numeric: tabular-nums`,
              fix: 'add font-variant-numeric: tabular-nums to numeric table columns so digits align vertically',
            })
          }
        }
      }

      return out
    },
    { flags },
  )
