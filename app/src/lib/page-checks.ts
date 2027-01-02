import type { Page } from 'playwright-core'
import { CHECK_DEFAULTS, resolveDesignRules, type CheckLevel, type ResolvedDesignRules, type RuleException } from './design-rules.mjs'
import { openIsolatedWorld, type IsolatedWorld } from './isolated-world'
import { runDataChecks } from './page-checks-data'
import { runClutterChecks } from './page-checks-clutter'
import { runPhoneChecks } from './page-checks-phone'
import { runRtlChecks } from './page-checks-rtl'
import { runLiveMotionChecks } from './page-checks-motion'

export const PAGE_CHECK_CODES = [
  'text-contrast',
  'disabled-not-marked',
  'control-name',
  'aria-valid',
  'tap-size',
  'focus-visible',
  'text-cut',
  'font-count',
  'text-spill',
  'text-overlap',
  'squashed',
  'broken-value',
  'crowded-item',
  'group-spacing',
  'uneven-cards',
  'highlight-padding',
  'line-end',
  'motion-reduced',
  'live-state-name',
  'motion-tempo',
  'motion-sync',
  'tabular-numbers',
  'crowded-area',
  'accent-count',
  'squeezed-text',
  'ragged-inset',
  'label-beside-tall-box',
  'crushed-bar',
  'rounded-sticky',
  'nested-radius',
  'line-measure',
  'input-zoom',
  'sideways-scroll',
  'wrapped-label',
  'covered-content',
  'tight-targets',
  'tiny-text',
  'phone-table',
  'rtl-text',
] as const

export type PageCheckCode = (typeof PAGE_CHECK_CODES)[number]

export type PageCheckFinding = {
  check: PageCheckCode
  level: Exclude<CheckLevel, 'off'>
  board: string
  theme?: 'light' | 'dark'
  source?: string
  message: string
  fix: string
  /** The axe rule, for a problem in the markup that is the same in every theme. */
  rule?: string
  /** The WCAG criteria of this problem, when they are fewer than those of its check. */
  wcag?: string[]
  /** Set by `groupPageFindings`: every board and theme that has the same problem. */
  boards?: string[]
  themes?: Array<'light' | 'dark'>
}

export type PageCheckOutput = {
  findings: PageCheckFinding[]
  notMeasuredContrast: number
}

export type PageCheckConfig = {
  levels: Record<PageCheckCode, CheckLevel>
  tapMin: number
  exceptions: RuleException[]
}

type AxeCheckResult = { id?: string; message?: string; data?: Record<string, unknown> }

type AxeResultNode = {
  target?: Array<string | string[]>
  html?: string
  failureSummary?: string
  any?: AxeCheckResult[]
  all?: AxeCheckResult[]
  none?: AxeCheckResult[]
}

type AxeRuleResult = {
  id: string
  tags: string[]
  help?: string
  nodes: AxeResultNode[]
}

type AxeRunResults = {
  violations: AxeRuleResult[]
  incomplete: AxeRuleResult[]
  passes: AxeRuleResult[]
}

type RawFinding = Omit<PageCheckFinding, 'level' | 'board' | 'theme'>

export const pageCheckConfigFrom = (resolved: ResolvedDesignRules): PageCheckConfig => {
  const levels = {} as Record<PageCheckCode, CheckLevel>
  for (const code of PAGE_CHECK_CODES) {
    levels[code] = resolved.checks[code]?.level ?? 'warning'
  }
  const tapEntry = resolved.checks['tap-size']
  const rawMin = typeof tapEntry?.min === 'number' && Number.isFinite(tapEntry.min) ? tapEntry.min : 24
  return {
    levels,
    tapMin: Math.max(1, rawMin),
    exceptions: resolved.exceptions,
  }
}

export const loadPageCheckConfig = (designDir: string): PageCheckConfig =>
  pageCheckConfigFrom(resolveDesignRules(designDir))

const CONTROL_NAME_RULES = ['button-name', 'link-name', 'label', 'select-name', 'image-alt']

/** The extra name rules added after the first five, with the fix of each. */
const EXTRA_NAME_FIXES: Record<string, string> = {
  'area-alt': 'add alt to the image map area',
  'aria-command-name': 'add visible text or aria-label',
  'aria-input-field-name': 'add aria-label or aria-labelledby',
  'aria-meter-name': 'add aria-label or aria-labelledby',
  'aria-progressbar-name': 'add aria-label or aria-labelledby',
  'aria-tab-name': 'add visible text or aria-label',
  'aria-toggle-field-name': 'add aria-label or aria-labelledby',
  'aria-tooltip-name': 'add text to the tooltip',
  'input-button-name': 'add a value or aria-label',
  'input-image-alt': 'add an alt attribute that says what the button does',
  'object-alt': 'add aria-label',
  'role-img-alt': 'add aria-label, or aria-hidden="true" if decorative',
  'summary-name': 'add text to the <summary>',
  'svg-img-alt': 'add a <title> or aria-label, or aria-hidden="true" if decorative',
}

const ARIA_FIXES: Record<string, string> = {
  'aria-allowed-attr': 'remove the attribute, or use a role that supports it',
  'aria-conditional-attr': 'remove the attribute, or use the native state of the element',
  'aria-deprecated-role': 'use a current role or a native element',
  'aria-hidden-focus': 'remove aria-hidden, or take the control out of the tab order',
  'aria-prohibited-attr': 'remove the attribute, or give the element a role that can have a name',
  'aria-required-attr': 'add the missing state, or use the native element',
  'aria-required-children': 'give the children the roles this role needs, or remove the role',
  'aria-required-parent': 'put it inside the parent role it needs, or remove the role',
  'aria-roles': 'use a role that exists, or a native element',
  'aria-valid-attr': 'use an ARIA attribute that exists',
  'aria-valid-attr-value': 'write a value the attribute accepts, such as true or false',
}

/** The criteria of a check that an axe rule has in its tags: `wcag412` is 4.1.2. */
const criteriaOf = (check: PageCheckCode, tags: string[]): string[] =>
  (CHECK_DEFAULTS[check]?.wcag ?? []).filter((one) => tags.includes(`wcag${one.split(' ')[0]?.replaceAll('.', '')}`))

const isPhoneSize = (width: number): boolean => width <= 500

const cleanText = (value: string, max = 48): string => {
  const compact = value.replace(/\s+/g, ' ').trim()
  return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact
}

const axeRulesOf = ({ levels, tapMin }: PageCheckConfig, markup = true): string[] => [
  ...(levels['text-contrast'] !== 'off' || levels['disabled-not-marked'] !== 'off' ? ['color-contrast'] : []),
  ...(levels['control-name'] !== 'off' ? CONTROL_NAME_RULES : []),
  ...(markup && levels['control-name'] !== 'off' ? Object.keys(EXTRA_NAME_FIXES) : []),
  ...(markup && levels['aria-valid'] !== 'off' ? Object.keys(ARIA_FIXES) : []),
  ...(levels['tap-size'] !== 'off' && tapMin <= 24 ? ['target-size'] : []),
]

/** Opens the world the checks run in, apart from the board's own code, with axe-core loaded when a check needs it. */
export const openCheckWorld = async (page: Page, config: PageCheckConfig): Promise<IsolatedWorld> => {
  const world = await openIsolatedWorld(page)
  if (axeRulesOf(config).length > 0) await world.load((await import('axe-core/axe.min.js')).default.source)
  return world
}

/**
 * Runs the enabled rendered checks in a world from `openCheckWorld`.
 * Returns raw findings (with `board` and `theme` filled in) and the count of
 * contrast checks axe could not decide. `markup: false` skips the axe rules that
 * read only roles, names and ARIA, which are the same in every theme.
 */
export const runPageChecks = async (
  world: IsolatedWorld,
  board: string,
  config: PageCheckConfig,
  opts: { theme?: 'light' | 'dark'; width?: number; markup?: boolean } = {},
): Promise<PageCheckOutput> => {
  const { levels, tapMin } = config
  const needControlName = levels['control-name'] !== 'off'
  const needTapSize = levels['tap-size'] !== 'off'
  const needFocus = levels['focus-visible'] !== 'off'
  const needTextCut = levels['text-cut'] !== 'off'
  const needFontCount = levels['font-count'] !== 'off'

  const axeRules = axeRulesOf(config, opts.markup)

  const findings: RawFinding[] = []
  let notMeasuredContrast = 0

  if (axeRules.length > 0) {
    const axeOutput = await world.run(
      async ({ rules, checkContrast, checkDisabled, checkControlName, checkTap, extraNameFixes, ariaFixes }) => {
        const axe = (window as unknown as {
          axe: {
            run: (
              context: Element | Document,
              options: { runOnly: { type: 'rule'; values: string[] }; resultTypes: string[]; iframes: boolean },
            ) => Promise<AxeRunResults>
          }
        }).axe

        // Text in an endless opacity animation is measured where the loop is faintest, so the result does not depend on the moment.
        // It is held with a playback rate of 0: after pause() and play(), a CSS animation ignores animation-play-state.
        const held: Array<{ animation: Animation; time: CSSNumberish | null; rate: number }> = []
        for (const animation of document.getAnimations()) {
          const effect = animation.effect
          if (animation.playState !== 'running' || !(effect instanceof KeyframeEffect) || effect.pseudoElement) continue
          const target = effect.target
          const { duration, iterations, delay = 0 } = effect.getTiming()
          if (!target?.textContent?.trim() || iterations !== Infinity || typeof duration !== 'number' || duration <= 0) continue
          const offsets = effect.getKeyframes().filter((frame) => 'opacity' in frame).map((frame) => frame.computedOffset)
          if (offsets.length === 0) continue
          held.push({ animation, time: animation.currentTime, rate: animation.playbackRate })
          animation.playbackRate = 0
          let faintest = { opacity: Number.POSITIVE_INFINITY, time: animation.currentTime }
          for (const offset of offsets) {
            for (const turn of [2 + offset, 3 + offset, 3 - offset, 4 - offset]) {
              const time = delay + duration * turn
              animation.currentTime = time
              const opacity = Number.parseFloat(getComputedStyle(target).opacity)
              if (opacity > 0.05 && opacity < faintest.opacity) faintest = { opacity, time }
            }
          }
          animation.currentTime = faintest.time
        }
        const results = await axe.run(document, {
          runOnly: { type: 'rule', values: rules },
          resultTypes: ['violations', 'incomplete', 'passes'],
          // axe asks a frame through messages, which the board can answer.
          iframes: false,
        })

        const CONTROL_SEL =
          'button, input, select, textarea, a[href], [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"], [role="option"]'

        const resolveNode = (target?: Array<string | string[]>): Element | null => {
          if (!target || target.length === 0) return null
          let root: ParentNode = document
          for (let i = 0; i < target.length; i++) {
            const sel = target[i]
            if (typeof sel !== 'string' || !sel) return null
            let el: Element | null = null
            try {
              el = root.querySelector(sel)
            } catch {
              return null
            }
            if (!el) return null
            if (i === target.length - 1) return el
            if (!el.shadowRoot) return null
            root = el.shadowRoot
          }
          return null
        }

        const sourceOf = (el: Element | null): string | undefined => {
          const stamped = el?.closest('[data-irsim-at]')
          return stamped?.getAttribute('data-irsim-at') || undefined
        }

        const isCovered = (el: Element): boolean => {
          const rect = el.getBoundingClientRect()
          if (rect.width <= 0 || rect.height <= 0) return true
          const cx = rect.left + rect.width / 2
          const cy = rect.top + rect.height / 2
          if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) return true
          const hit = document.elementFromPoint(cx, cy)
          if (!hit) return false
          return hit !== el && !el.contains(hit) && !hit.contains(el)
        }

        const hasOpacityUnderOne = (el: Element): boolean => {
          let cur: Element | null = el
          while (cur && cur !== document.documentElement) {
            const opacity = Number.parseFloat(getComputedStyle(cur).opacity)
            if (Number.isFinite(opacity) && opacity < 0.99) return true
            cur = cur.parentElement
          }
          return false
        }

        const controlAncestor = (el: Element): Element | null => el.closest(CONTROL_SEL)

        const DISABLED_SEL = '[disabled], [aria-disabled="true"], [data-disabled]:not([data-disabled="false"]), [inert]'
        // The label of a disabled control is part of that control.
        const isMarkedDisabled = (el: Element): boolean => {
          if (el.closest(DISABLED_SEL)) return true
          const label = el.closest('label')
          return Boolean(label && (label.control?.matches(DISABLED_SEL) || label.querySelector(DISABLED_SEL)))
        }

        const labelOf = (el: Element | null): string => {
          if (!el) return 'element'
          const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
          if (text) return `"${text.length > 36 ? `${text.slice(0, 35)}…` : text}"`
          const aria = el.getAttribute('aria-label')?.trim()
          if (aria) return `"${aria}"`
          return `<${el.tagName.toLowerCase()}>`
        }

        const checkedByAxe = new Set<Element>()
        for (const group of [results.violations, results.incomplete, results.passes]) {
          for (const rule of group) {
            if (rule.id !== 'color-contrast') continue
            for (const node of rule.nodes) {
              const el = resolveNode(node.target)
              if (el) checkedByAxe.add(el)
            }
          }
        }

        const out: Array<{
          check: 'text-contrast' | 'disabled-not-marked' | 'control-name' | 'aria-valid' | 'tap-size'
          source?: string
          message: string
          fix: string
          rule?: string
          tags?: string[]
        }> = []
        const unnamed = new Set<Element>()
        let incompleteContrast = 0

        const pushContrast = (
          el: Element | null,
          ratioText: string,
        ) => {
          const source = sourceOf(el)
          const name = labelOf(el)
          const faded = el !== null && hasOpacityUnderOne(el)
          if (faded && isMarkedDisabled(el)) return
          if (faded && controlAncestor(el)) {
            if (!checkDisabled) return
            out.push({
              check: 'disabled-not-marked',
              ...(source ? { source } : {}),
              message: `control ${name} is dimmed with opacity (${ratioText}) and not marked disabled`,
              fix: 'add disabled or aria-disabled="true" if it is disabled, or raise its contrast',
            })
            return
          }
          if (!checkContrast) return
          out.push({
            check: 'text-contrast',
            ...(source ? { source } : {}),
            message: `${faded ? 'faded text' : 'text'} ${name} is ${ratioText}`,
            fix: faded
              ? 'dim the text with a color that meets WCAG AA instead of opacity, or raise the opacity'
              : 'raise text or background contrast to meet WCAG AA',
          })
        }

        const parseRgba = (raw: string): [number, number, number, number] | null => {
          const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i.exec(raw)
          if (!m) return null
          return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
        }
        const blend = (
          fg: [number, number, number, number],
          bg: [number, number, number],
        ): [number, number, number] => [
          fg[0] * fg[3] + bg[0] * (1 - fg[3]),
          fg[1] * fg[3] + bg[1] * (1 - fg[3]),
          fg[2] * fg[3] + bg[2] * (1 - fg[3]),
        ]
        const luminance = ([r, g, b]: [number, number, number]): number => {
          const chan = (c: number) => {
            const s = c / 255
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
          }
          return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)
        }
        const toHex = ([r, g, b]: [number, number, number]) =>
          `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`
        const over = (
          src: [number, number, number, number],
          dst: [number, number, number, number],
        ): [number, number, number, number] => {
          const outA = src[3] + dst[3] * (1 - src[3])
          if (outA <= 0) return [0, 0, 0, 0]
          return [
            (src[0] * src[3] + dst[0] * dst[3] * (1 - src[3])) / outA,
            (src[1] * src[3] + dst[1] * dst[3] * (1 - src[3])) / outA,
            (src[2] * src[3] + dst[2] * dst[3] * (1 - src[3])) / outA,
            outA,
          ]
        }
        const computePair = (
          el: Element,
          fgRgba: [number, number, number, number],
          textPaint?: Element,
        ): { bg: [number, number, number]; fg: [number, number, number] } | 'image' | 'unknown' => {
          const chain: Element[] = []
          for (let cur: Element | null = el; cur; cur = cur.parentElement) {
            chain.push(cur)
            const cs = getComputedStyle(cur)
            const paints = cur !== textPaint
            if (paints && cs.backgroundImage && cs.backgroundImage !== 'none') return 'image'
            const opVal = Number.parseFloat(cs.opacity)
            const op = Number.isFinite(opVal) ? Math.max(0, Math.min(1, opVal)) : 1
            const rawBg = paints ? cs.backgroundColor : 'transparent'
            const bg = rawBg && rawBg !== 'transparent' ? parseRgba(rawBg) : null
            if (rawBg && rawBg !== 'transparent' && !bg) return 'unknown'
            if (bg && bg[3] >= 0.99 && op >= 0.99) break
          }
          chain.reverse()
          const layers: Array<{ bg: [number, number, number, number] | null; op: number }> = []
          for (const cur of chain) {
            const cs = getComputedStyle(cur)
            const rawBg = cur === textPaint ? 'transparent' : cs.backgroundColor
            const bg = rawBg && rawBg !== 'transparent' ? parseRgba(rawBg) : null
            const opVal = Number.parseFloat(cs.opacity)
            const op = Number.isFinite(opVal) ? Math.max(0, Math.min(1, opVal)) : 1
            layers.push({ bg: bg && bg[3] > 0 ? bg : null, op })
          }
          const composite = (withText: boolean): [number, number, number] => {
            const renderGroup = (
              i: number,
              bg: [number, number, number, number] | null,
            ): [number, number, number, number] => {
              const base: [number, number, number, number] = bg ?? [0, 0, 0, 0]
              if (i + 1 >= layers.length) return withText ? over(fgRgba, base) : base
              const next = layers[i + 1]!
              const child = renderGroup(i + 1, next.bg)
              return over([child[0], child[1], child[2], child[3] * next.op], base)
            }
            const render = (i: number, backdrop: [number, number, number]): [number, number, number] => {
              if (i >= layers.length) return withText ? blend(fgRgba, backdrop) : backdrop
              const layer = layers[i]!
              if (layer.op >= 0.99) {
                return render(i + 1, layer.bg ? blend(layer.bg, backdrop) : backdrop)
              }
              const inner = renderGroup(i, layer.bg)
              return blend([inner[0], inner[1], inner[2], inner[3] * layer.op], backdrop)
            }
            return render(0, [255, 255, 255])
          }
          return { bg: composite(false), fg: composite(true) }
        }
        const ratioOf = (a: [number, number, number], b: [number, number, number]): number => {
          const [l1, l2] = [luminance(a), luminance(b)]
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
        }
        const neededFor = (s: CSSStyleDeclaration): number => {
          const fontSize = Number.parseFloat(s.fontSize) || 14
          const weight = Number.parseInt(s.fontWeight, 10) || 400
          return fontSize >= 24 || (fontSize >= 18.66 && weight >= 700) ? 3 : 4.5
        }
        const isShown = (el: Element): boolean => {
          const rect = el.getBoundingClientRect()
          return rect.width > 1 && rect.height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        }

        // axe-core cannot measure text painted by a gradient (`background-clip: text`), so its color stops are measured here.
        const gradientText = new Set<Element>()
        if (checkContrast || checkDisabled) {
          const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
          const rgbaOf = (color: string): [number, number, number, number] => {
            if (!pen) return [0, 0, 0, 0]
            pen.clearRect(0, 0, 1, 1)
            pen.fillStyle = color
            pen.fillRect(0, 0, 1, 1)
            const [r = 0, g = 0, b = 0, a = 0] = pen.getImageData(0, 0, 1, 1).data
            return [r, g, b, a / 255]
          }
          const clipOf = (s: CSSStyleDeclaration) => s.backgroundClip.split(',').map((clip) => clip.trim())
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
          for (let node = walker.nextNode(); pen && node; node = walker.nextNode()) {
            const el = node.parentElement
            if (!node.textContent?.trim() || !el || gradientText.has(el)) continue
            let painter: Element | null = el
            while (painter && !clipOf(getComputedStyle(painter)).includes('text')) painter = painter.parentElement
            if (!painter || !isShown(el) || el.closest('[aria-hidden="true"]')) continue
            const s = getComputedStyle(el)
            const fill = rgbaOf(s.webkitTextFillColor)
            const paint = getComputedStyle(painter)
            const gradients = paint.backgroundImage.match(/-gradient\(/g)?.length ?? 0
            const layered = gradients !== 1 || paint.backgroundImage.includes('url(') || clipOf(paint).some((clip) => clip !== 'text')
            if (fill[3] >= 0.99 || layered) continue
            const stops = paint.backgroundImage.match(/(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)/g) ?? []
            const base = rgbaOf(paint.backgroundColor)
            let faintest: { ratio: number; bg: [number, number, number] } | undefined
            for (const stop of stops) {
              const pair = computePair(el, over(fill, over(rgbaOf(stop), base)), painter)
              if (typeof pair === 'string') break
              const ratio = ratioOf(pair.fg, pair.bg)
              if (!faintest || ratio < faintest.ratio) faintest = { ratio, bg: pair.bg }
            }
            if (!faintest) continue
            gradientText.add(el)
            const needed = neededFor(s)
            if (faintest.ratio < needed)
              pushContrast(el, `${faintest.ratio.toFixed(2)}:1 at its faintest color stop on ${toHex(faintest.bg)}, needs ${needed}:1`)
          }
        }

        for (const inc of results.incomplete) {
          if (inc.id !== 'color-contrast') continue
          incompleteContrast += inc.nodes.filter((node) => {
            const el = resolveNode(node.target)
            return !el || !gradientText.has(el)
          }).length
        }

        for (const violation of results.violations) {
          if (violation.id === 'color-contrast') {
            for (const node of violation.nodes) {
              const el = resolveNode(node.target)
              if (el && gradientText.has(el)) continue
              const data = node.any?.[0]?.data ?? {}
              const ratio = typeof data.contrastRatio === 'number' ? data.contrastRatio.toFixed(2) : null
              const expected =
                typeof data.expectedContrastRatio === 'string'
                  ? data.expectedContrastRatio.replace(/:1$/, '')
                  : '4.5'
              const bg = typeof data.bgColor === 'string' ? data.bgColor : null
              const fg = typeof data.fgColor === 'string' ? data.fgColor : null
              const ratioText = ratio
                ? `${ratio}:1${bg ? ` on ${bg}` : ''}, needs ${expected}:1`
                : `low contrast${fg && bg ? ` (${fg} on ${bg})` : ''}, needs ${expected}:1`
              pushContrast(el, ratioText)
            }
          } else if (checkControlName && ['button-name', 'link-name', 'label', 'select-name', 'image-alt'].includes(violation.id)) {
            for (const node of violation.nodes) {
              const el = resolveNode(node.target)
              const source = sourceOf(el)
              const tag = el ? el.tagName.toLowerCase() : 'control'
              if (el) unnamed.add(el)
              const ruleHint =
                violation.id === 'image-alt'
                  ? 'add an alt attribute (or alt="" if decorative)'
                  : violation.id === 'label'
                    ? 'add a <label> or aria-label for this form control'
                    : 'add visible text or aria-label'
              out.push({
                check: 'control-name',
                ...(source ? { source } : {}),
                tags: violation.tags,
                message: `<${tag}> has no accessible name (${violation.id})`,
                fix: ruleHint,
              })
            }
          } else if (checkTap && violation.id === 'target-size') {
            for (const node of violation.nodes) {
              const el = resolveNode(node.target)
              if (!el || isCovered(el)) continue
              const source = sourceOf(el)
              const rect = el.getBoundingClientRect()
              const w = Math.round(rect.width)
              const h = Math.round(rect.height)
              out.push({
                check: 'tap-size',
                ...(source ? { source } : {}),
                message: `target ${labelOf(el)} is ${w}x${h} px with too little spacing (needs at least 24x24 px)`,
                fix: 'increase the target size or add spacing around it',
              })
            }
          }
        }

        for (const { id, tags, nodes } of results.violations) {
          const nameFix = extraNameFixes[id]
          const ariaFix = ariaFixes[id]
          const fix = nameFix ?? ariaFix
          if (!fix) continue
          for (const node of nodes) {
            const el = resolveNode(node.target)
            if (nameFix && el && unnamed.has(el)) continue
            const source = sourceOf(el)
            const role = el?.getAttribute('role')
            const tag = `<${el ? el.tagName.toLowerCase() : 'element'}${role ? ` role="${role}"` : ''}>`
            const failed = [...(node.all ?? []), ...(node.none ?? []), ...(node.any ?? [])][0]?.message
            out.push({
              check: nameFix ? ('control-name' as const) : ('aria-valid' as const),
              ...(source ? { source } : {}),
              rule: id,
              tags,
              message: nameFix
                ? `${tag} has no accessible name (${id})`
                : `${tag} ${(failed ?? 'has invalid ARIA').replace(/\s+/g, ' ').slice(0, 120)} (${id})`,
              fix,
            })
          }
        }

        // axe-core skips some Arabic text nodes in color-contrast; check them directly.
        if (checkContrast || checkDisabled) {
          const seenAr = new Set<Element>()
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent?.trim() ?? ''
            if (text.length < 2 || !/[\u0600-\u06FF]/.test(text)) continue
            const el = node.parentElement
            if (!el || seenAr.has(el) || checkedByAxe.has(el) || gradientText.has(el)) continue
            seenAr.add(el)
            if (!isShown(el)) continue
            const s = getComputedStyle(el)
            const rawFg = parseRgba(s.color)
            if (!rawFg) {
              incompleteContrast += 1
              continue
            }
            const pair = computePair(el, rawFg)
            if (pair === 'image' || pair === 'unknown') {
              incompleteContrast += 1
              continue
            }
            const ratio = ratioOf(pair.fg, pair.bg)
            const needed = neededFor(s)
            if (ratio < needed) {
              pushContrast(el, `${ratio.toFixed(2)}:1 on ${toHex(pair.bg)}, needs ${needed}:1`)
            }
          }
        }

        for (const { animation, time, rate } of held) {
          animation.currentTime = time
          animation.playbackRate = rate
        }
        return { out, incompleteContrast }
      },
      {
        rules: axeRules,
        checkContrast: levels['text-contrast'] !== 'off',
        checkDisabled: levels['disabled-not-marked'] !== 'off',
        checkControlName: needControlName,
        checkTap: needTapSize && tapMin <= 24,
        extraNameFixes: EXTRA_NAME_FIXES,
        ariaFixes: ARIA_FIXES,
      },
    )
    findings.push(
      ...axeOutput.out.map(({ tags, ...finding }) =>
        tags ? { ...finding, wcag: criteriaOf(finding.check, tags) } : finding,
      ),
    )
    notMeasuredContrast = axeOutput.incompleteContrast
  }

  // Custom DOM checks: tap-size > 24, focus-visible, text-cut, font-count.
  const customFindings = await world.run(
    ({ checkTapLarge, tapMin, checkFocus, checkTextCut, checkFontCount, isPhone }) => {
      const out: Array<{
        check: 'tap-size' | 'focus-visible' | 'text-cut' | 'font-count'
        source?: string
        message: string
        fix: string
        wcag?: string[]
      }> = []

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

      const isVisible = (el: Element): boolean => {
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return false
        const style = getComputedStyle(el)
        return style.display !== 'none' && style.visibility !== 'hidden'
      }

      const isCovered = (el: Element): boolean => {
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return true
        const cx = rect.left + rect.width / 2
        const cy = rect.top + rect.height / 2
        if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) return true
        const hit = document.elementFromPoint(cx, cy)
        if (!hit) return false
        return hit !== el && !el.contains(hit) && !hit.contains(el)
      }

      if (checkTapLarge && (isPhone || tapMin > 24)) {
        const controls = document.querySelectorAll(
          'button:not([disabled]), a[href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), [role="button"], [role="link"], [role="tab"]',
        )
        for (const el of controls) {
          if (!isVisible(el) || isCovered(el)) continue
          const rect = el.getBoundingClientRect()
          if (rect.width < tapMin || rect.height < tapMin) {
            const source = sourceOf(el)
            out.push({
              check: 'tap-size',
              ...(source ? { source } : {}),
              message: `target ${labelOf(el)} is ${Math.round(rect.width)}x${Math.round(rect.height)} px, needs at least ${tapMin}x${tapMin} px`,
              fix: `increase the target size to at least ${tapMin}x${tapMin} px`,
              wcag: [],
            })
          }
        }
      }

      if (checkFocus) {
        const snapshot = (el: Element) => {
          const s = getComputedStyle(el)
          return [
            s.outlineStyle,
            s.outlineWidth,
            s.outlineColor,
            s.boxShadow,
            s.borderTopColor,
            s.borderRightColor,
            s.borderBottomColor,
            s.borderLeftColor,
            s.backgroundColor,
          ].join('|')
        }
        const focusable = [
          ...document.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ].filter((el) => {
          if (!(el instanceof HTMLElement)) return false
          if (el.getAttribute('aria-disabled') === 'true') return false
          if (!isVisible(el) || isCovered(el)) return false
          return true
        }) as HTMLElement[]

        const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null
        for (const el of focusable.slice(0, 60)) {
          const parent = el.parentElement
          const beforeSelf = snapshot(el)
          const beforeParent = parent ? snapshot(parent) : ''
          try {
            el.focus({ focusVisible: true } as FocusOptions)
          } catch {
            el.focus()
          }
          if (document.activeElement === el) {
            const afterSelf = snapshot(el)
            const afterParent = parent ? snapshot(parent) : ''
            if (afterSelf === beforeSelf && afterParent === beforeParent) {
              const source = sourceOf(el)
              out.push({
                check: 'focus-visible',
                ...(source ? { source } : {}),
                message: `control ${labelOf(el)} shows no visible focus indicator`,
                fix: 'add a :focus-visible outline, box-shadow, border, or background change',
              })
            }
          }
          el.blur()
        }
        prev?.focus?.()
      }

      if (checkTextCut) {
        const isScreenReaderOnly = (el: Element): boolean => {
          const s = getComputedStyle(el)
          const r = el.getBoundingClientRect()
          if (r.width <= 1 && r.height <= 1) return true
          if (s.clip === 'rect(0px, 0px, 0px, 0px)') return true
          if (s.clipPath && s.clipPath.includes('inset(50%')) return true
          return false
        }
        const reported = new Set<Element>()
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent || node.textContent.trim() === '') continue
          const el = node.parentElement
          if (!el || reported.has(el)) continue
          if (el.closest('[aria-hidden="true"]')) continue
          if (isScreenReaderOnly(el)) continue
          const s = getComputedStyle(el)
          if (s.display === 'none' || s.visibility === 'hidden') continue
          const clips = (overflow: string) => overflow === 'hidden' || overflow === 'clip'
          const clamped = Boolean(s.webkitLineClamp) && s.webkitLineClamp !== 'none'
          const cutX =
            clips(s.overflowX) && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 2
          const cutY = clips(s.overflowY) && !clamped && el.scrollHeight > el.clientHeight + 2
          if (cutX || cutY) {
            reported.add(el)
            const source = sourceOf(el)
            const lost = [
              ...(cutX ? [`${Math.round(el.scrollWidth - el.clientWidth)} px wide`] : []),
              ...(cutY ? [`${Math.round(el.scrollHeight - el.clientHeight)} px tall`] : []),
            ].join(' and ')
            out.push({
              check: 'text-cut',
              ...(source ? { source } : {}),
              message: `text ${labelOf(el)} is cut off (${lost}) with no ellipsis or line clamp`,
              fix: 'widen or grow the box, allow wrapping, or add text-overflow: ellipsis',
            })
          }
        }
      }

      if (checkFontCount) {
        const MONO = /\b(?:mono|monospace|courier|consolas|menlo|monaco|fira code|jetbrains)\b/i
        const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'inherit'])
        const primaryFont = (family: string): string => {
          const first = family.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '').toLowerCase() ?? ''
          return first
        }
        const families = new Set<string>()
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent || node.textContent.trim() === '') continue
          const el = node.parentElement
          if (!el || !isVisible(el)) continue
          const raw = getComputedStyle(el).fontFamily
          const primary = primaryFont(raw)
          if (!primary || MONO.test(raw) || GENERIC.has(primary)) continue
          families.add(primary)
        }
        if (families.size > 2) {
          out.push({
            check: 'font-count',
            message: `${families.size} font families used (${[...families].slice(0, 4).join(', ')}), more than 2 non-monospace families`,
            fix: 'use at most 2 non-monospace font families on a board',
          })
        }
        const bodyFont = primaryFont(getComputedStyle(document.body).fontFamily)
        const defaults = new Set(['arial', 'times new roman', 'sans-serif', 'serif'])
        if (bodyFont && !GENERIC.has(bodyFont) && !defaults.has(bodyFont)) {
          const controls = document.querySelectorAll('button, input, select, textarea')
          for (const el of controls) {
            if (!isVisible(el) || isCovered(el)) continue
            const font = primaryFont(getComputedStyle(el).fontFamily)
            if (font && defaults.has(font) && font !== bodyFont) {
              const source = sourceOf(el)
              out.push({
                check: 'font-count',
                ...(source ? { source } : {}),
                message: `control ${labelOf(el)} uses browser default font "${font}" instead of "${bodyFont}"`,
                fix: 'set font-family: inherit on form controls',
              })
            }
          }
        }
      }

      return out
    },
    {
      checkTapLarge: needTapSize && tapMin > 24,
      tapMin,
      checkFocus: needFocus,
      checkTextCut: needTextCut,
      checkFontCount: needFontCount,
      isPhone: opts.width !== undefined ? isPhoneSize(opts.width) : false,
    },
  )

  findings.push(...customFindings)

  const dataFlags = {
    'text-spill': levels['text-spill'] !== 'off',
    'text-overlap': levels['text-overlap'] !== 'off',
    squashed: levels.squashed !== 'off',
    'broken-value': levels['broken-value'] !== 'off',
  }
  if (dataFlags['text-spill'] || dataFlags['text-overlap'] || dataFlags.squashed || dataFlags['broken-value']) {
    findings.push(...(await runDataChecks(world, dataFlags)))
  }

  const clutterFlags = {
    'crowded-item': levels['crowded-item'] !== 'off',
    'group-spacing': levels['group-spacing'] !== 'off',
    'uneven-cards': levels['uneven-cards'] !== 'off',
    'highlight-padding': levels['highlight-padding'] !== 'off',
    'line-end': levels['line-end'] !== 'off',
    'crowded-area': levels['crowded-area'] !== 'off',
    'accent-count': levels['accent-count'] !== 'off',
    'squeezed-text': levels['squeezed-text'] !== 'off',
    'ragged-inset': levels['ragged-inset'] !== 'off',
    'label-beside-tall-box': levels['label-beside-tall-box'] !== 'off',
    'crushed-bar': levels['crushed-bar'] !== 'off',
    'rounded-sticky': levels['rounded-sticky'] !== 'off',
    'nested-radius': levels['nested-radius'] !== 'off',
    'line-measure': levels['line-measure'] !== 'off',
  }
  if (Object.values(clutterFlags).some(Boolean)) {
    findings.push(
      ...(await runClutterChecks(world, clutterFlags, {
        isPhone: opts.width !== undefined ? isPhoneSize(opts.width) : false,
      })),
    )
  }

  const phoneFlags = {
    'sideways-scroll': levels['sideways-scroll'] !== 'off',
    'wrapped-label': levels['wrapped-label'] !== 'off',
    'covered-content': levels['covered-content'] !== 'off',
    'tight-targets': levels['tight-targets'] !== 'off',
    'tiny-text': levels['tiny-text'] !== 'off',
    'input-zoom': levels['input-zoom'] !== 'off',
    'phone-table': levels['phone-table'] !== 'off',
  }
  const phoneMaxW = phoneFlags['phone-table'] ? 480 : 430
  if (Object.values(phoneFlags).some(Boolean) && (opts.width === undefined || opts.width <= phoneMaxW)) {
    findings.push(
      ...(await runPhoneChecks(world, phoneFlags, {
        crushedBarEnabled: levels['crushed-bar'] !== 'off',
      })),
    )
  }

  if (levels['rtl-text'] !== 'off') {
    findings.push(...(await runRtlChecks(world, { 'rtl-text': true })))
  }

  const liveMotionFlags = {
    'live-state-name': levels['live-state-name'] !== 'off',
    'motion-tempo': levels['motion-tempo'] !== 'off',
    'motion-sync': levels['motion-sync'] !== 'off',
    'tabular-numbers': levels['tabular-numbers'] !== 'off',
  }
  if (opts.markup !== false && Object.values(liveMotionFlags).some(Boolean)) {
    findings.push(...(await runLiveMotionChecks(world, liveMotionFlags)))
  }

  return {
    findings: findings.map((f) => ({
      ...f,
      level: 'warning',
      board,
      ...(opts.theme && !f.rule ? { theme: opts.theme } : {}),
    })),
    notMeasuredContrast,
  }
}

const exceptionMatches = (ex: RuleException, finding: PageCheckFinding): boolean => {
  if (ex.check !== finding.check) return false
  if (typeof ex.board === 'string' && ex.board !== '' && ex.board !== '*') {
    if (ex.board !== finding.board && ex.board !== `${finding.board}.html`) return false
  }
  if (typeof ex.match === 'string' && ex.match !== '') {
    const needle = ex.match.toLowerCase()
    const hay = `${finding.source ?? ''} ${finding.message}`.toLowerCase()
    if (!hay.includes(needle)) return false
  }
  return true
}

/** The index of each exception that matches one of the findings. */
export const matchedExceptions = (findings: PageCheckFinding[], { exceptions }: PageCheckConfig): number[] =>
  exceptions.flatMap((ex, index) => (findings.some((finding) => exceptionMatches(ex, finding)) ? [index] : []))

/** Formats a single finding line with source location and theme when present. */
export const formatFindingLine = (finding: PageCheckFinding): string => {
  const prefix = finding.source ? `${finding.source} ` : ''
  const themes = finding.themes ?? (finding.theme ? [finding.theme] : [])
  const theme = themes.length > 0 ? ` [${themes.join(', ')}]` : ''
  const seen =
    finding.boards && finding.boards.length > 1 ? ` (seen on ${finding.boards.length} boards)` : ''
  const criteria = finding.wcag ?? CHECK_DEFAULTS[finding.check]?.wcag ?? []
  const wcag = criteria.length > 0 ? ` (WCAG ${criteria.join(', ')})` : ''
  return `${finding.check}: ${prefix}${finding.message}${theme}${seen}${wcag} (fix: ${finding.fix})`
}

/** Applies check levels and exceptions. */
export const resolvePageFindings = (
  findings: PageCheckFinding[],
  config: PageCheckConfig,
): PageCheckFinding[] => {
  const resolved: PageCheckFinding[] = []
  for (const finding of findings) {
    const configured = config.levels[finding.check] ?? 'warning'
    if (configured === 'off') continue
    if (config.exceptions.some((ex) => exceptionMatches(ex, finding))) continue
    resolved.push({ ...finding, level: configured })
  }
  return resolved
}

/**
 * Lists a problem once, on the first board that has it, with every board and theme it is on. The same check on
 * the same source line, or with the same text when there is no line, is the same problem. A contrast problem is
 * one for each theme, because each theme has its own colors to fix. Two axe rules on one line are two problems.
 */
export const groupPageFindings = (findings: PageCheckFinding[]): PageCheckFinding[] => {
  const byKey = new Map<string, PageCheckFinding & { boards: string[]; themes: Array<'light' | 'dark'> }>()
  for (const finding of findings) {
    const theme = finding.check === 'text-contrast' ? finding.theme : undefined
    const key = [finding.check, finding.level, finding.source ?? finding.message, theme ?? '', finding.rule ?? ''].join('\0')
    const entry = byKey.get(key) ?? { ...finding, boards: [], themes: [] }
    byKey.set(key, entry)
    if (!entry.boards.includes(finding.board)) entry.boards.push(finding.board)
    if (finding.theme && !entry.themes.includes(finding.theme)) entry.themes.push(finding.theme)
  }
  return [...byKey.values()]
}

export const splitFindingsByLevel = (
  findings: PageCheckFinding[],
  notMeasuredContrast: number,
): { errors: string[]; warnings: string[]; notes: string[] } => {
  const errors: string[] = []
  const warnings: string[] = []
  const notes: string[] = []
  for (const finding of findings) {
    const line = cleanText(formatFindingLine(finding), 300)
    if (finding.level === 'error') errors.push(line)
    else if (finding.level === 'note') notes.push(line)
    else warnings.push(line)
  }
  if (notMeasuredContrast > 0) {
    notes.push(
      `text-contrast: ${notMeasuredContrast} ${notMeasuredContrast === 1 ? 'text' : 'texts'} on a picture or gradient not measured`,
    )
  }
  return { errors, warnings, notes }
}
