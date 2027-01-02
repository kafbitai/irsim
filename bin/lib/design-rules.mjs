import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isSafeRelativePath, textOfFile } from './board-file.mjs'

/** The lint code that checks each starter rule. A `rules.json` from before the checks holds the rule without a `lintCode`. */
export const RULE_CHECKS = {
  'use-design-tokens-only': 'board-raw-value',
  'support-light-dark-themes': 'board-theme',
}

/** Allowed levels for automatic checks in `design/rules.json`. */
export const CHECK_LEVELS = new Set(['error', 'warning', 'note', 'off'])

/** Default level and description for every automatic check. */
export const CHECK_DEFAULTS = {
  'board-raw-value': {
    level: 'warning',
    ruleId: 'use-design-tokens-only',
    title: 'Use design tokens only',
    description:
      'Take every color and radius from the project tokens. Do not write a hex color in a board.',
  },
  'board-theme': {
    level: 'warning',
    ruleId: 'support-light-dark-themes',
    title: 'Support light and dark',
    description: 'Give every board a theme option and pass it to the components it imports.',
  },
  'text-contrast': {
    level: 'warning',
    title: 'Text contrast',
    wcag: ['1.4.3 AA'],
    description: 'Keep text contrast at least 4.5:1, or 3:1 for large text, in light and dark.',
  },
  'disabled-not-marked': {
    level: 'warning',
    title: 'Disabled controls marked',
    wcag: ['1.4.3 AA'],
    description: 'Mark dimmed controls with disabled or aria-disabled so they are not flagged as low contrast.',
  },
  'control-name': {
    level: 'warning',
    title: 'Controls have names',
    wcag: ['1.1.1 A', '4.1.2 A'],
    description: 'Give every control, field, link and meaningful image an accessible name or alt text.',
  },
  'aria-valid': {
    level: 'warning',
    title: 'Valid ARIA',
    wcag: ['1.3.1 A', '4.1.2 A'],
    description:
      'Use ARIA roles that exist, with the states and child roles they need, and do not hide a control that takes focus.',
  },
  'tap-size': {
    level: 'warning',
    title: 'Tap target size',
    wcag: ['2.5.8 AA'],
    description: 'Keep interactive targets at least 24 px with enough spacing (or set min: 44 for phone boards).',
  },
  'focus-visible': {
    level: 'warning',
    title: 'Visible focus indicator',
    wcag: ['2.4.7 AA'],
    description: 'Show a visible outline, shadow, border, or background change when a control has keyboard focus.',
  },
  'text-cut': {
    level: 'warning',
    title: 'Text not cut off',
    description: 'Do not clip text inside a hidden-overflow box without an ellipsis or line clamp.',
  },
  'font-count': {
    level: 'warning',
    title: 'Font families',
    description: 'Use at most 2 non-monospace font families, and avoid controls in the browser default font.',
  },
  'text-spill': {
    level: 'warning',
    title: 'Text inside its box',
    description: 'Keep text and controls inside their own box and inside the frame.',
  },
  'text-overlap': {
    level: 'warning',
    title: 'Text does not overlap',
    description: 'Keep drawn text lines clear of each other in the same stacking layer.',
  },
  squashed: {
    level: 'warning',
    title: 'No squashed avatars or icons',
    description: 'Keep round elements and icons in flex rows at their square aspect ratio.',
  },
  'broken-value': {
    level: 'warning',
    title: 'No broken values',
    description: 'Do not render NaN, undefined, null, [object Object], Invalid Date, or raw {{...}} holes.',
  },
  'worst-data-missing': {
    level: 'note',
    title: 'Worst-case data state',
    description: 'Give each screen with a list a data prop and a frame with "data": "worst".',
  },
  'crowded-item': {
    level: 'warning',
    title: 'Focused cards and rows',
    description: 'Keep repeated cards at 12 texts or fewer, and on a phone at most half the device height.',
  },
  'group-spacing': {
    level: 'warning',
    title: 'Space between groups',
    description: 'Keep the space between groups larger than the largest space inside them.',
  },
  'uneven-cards': {
    level: 'warning',
    title: 'Even card heights',
    description: 'Keep cards of the same kind in one row within 4 px of the same height.',
  },
  'highlight-padding': {
    level: 'warning',
    title: 'Highlight side padding',
    description: 'Give highlighted phrases at least 3 px of horizontal padding in total.',
  },
  'line-end': {
    level: 'note',
    title: 'Lines end at boxes',
    description: 'End drawn connector lines within 6 px of a box instead of in empty space.',
  },
  'motion-reduced': {
    level: 'warning',
    title: 'Respect reduced motion',
    wcag: ['2.3.3 AAA'],
    description: 'Keep only opacity fades (or stop motion) when prefers-reduced-motion is reduce.',
  },
  'live-state-name': {
    level: 'note',
    title: 'Live states have names',
    wcag: ['4.1.2 A'],
    description: 'Give live regions and non-hidden animated agent-state indicators an accessible name or status label.',
  },
  'motion-tempo': {
    level: 'note',
    title: 'Calm animation tempo',
    description: 'Keep infinite pulses and loops around 1.2–3 s (or 0.7–1 s for spinners); avoid frantic or strobe-like speeds.',
  },
  'motion-sync': {
    level: 'note',
    title: 'Synchronized sibling motion',
    description: 'Keep sibling animations in the same group on the same duration and either the same delay or a uniform stagger.',
  },
  'tabular-numbers': {
    level: 'note',
    title: 'Tabular numerals for live or aligned numbers',
    description: 'Use font-variant-numeric: tabular-nums on timers, live counters, and numeric table columns so digits do not jump or misalign.',
  },
  'device-height': {
    level: 'warning',
    title: 'Fit device height',
    description: 'Keep a phone or tablet frame no taller than its device height (scroll inside instead).',
  },
  'crowded-area': {
    level: 'note',
    title: 'Crowded screen area',
    description: 'Keep 400x400 px areas at 40 texts or fewer and 50 boxes or fewer.',
  },
  'accent-count': {
    level: 'note',
    title: 'Strong color count',
    description: 'Use one strong accent color on at most 12 elements per screen.',
  },
  'squeezed-text': {
    level: 'warning',
    title: 'Text not squeezed beside a control',
    description: 'On narrow screens, stack a wide button or control below a text block instead of squeezing it into a narrow column.',
  },
  'ragged-inset': {
    level: 'note',
    title: 'Consistent row text edge',
    description: 'Align stacked row labels in one card or list on the same leading edge unless an icon, avatar, checkbox, or indent shifts them.',
  },
  'label-beside-tall-box': {
    level: 'note',
    title: 'Stack short labels above taller boxes',
    description: 'Do not place a short single-line label inline beside a taller multi-line box; stack the label above the full-width box so it keeps the shared leading edge.',
  },
  'crushed-bar': {
    level: 'warning',
    title: 'Uncongested navigation bars on narrow screens',
    description: 'Keep top bars, tab bars, and toolbars readable at 430 px or less with no wrapped, truncated, overlapping, or tightly squeezed controls.',
  },
  'nested-radius': {
    level: 'warning',
    title: 'Nested corners match',
    description: 'Give a box near a rounded corner the outer radius minus the space between them, up to 24 px of space.',
  },
  'line-measure': {
    level: 'note',
    title: 'Readable line length',
    description: 'Keep body text about 60 to 75 characters per line with a line height of 1.5 to 1.6.',
  },
  'input-zoom': {
    level: 'warning',
    title: 'Fields do not zoom on phones',
    description: 'Give inputs, selects and text areas at least 16 px text on phone boards (430 px or less), so iOS does not zoom.',
  },
  'phone-table': {
    level: 'warning',
    title: 'Readable summary tables on phones',
    description: 'On narrow boards (480 px or less), keep table headers adjacent to their values, limit each card to 2–3 key figures with inline labels, or scroll wide tables sideways.',
  },
  'sideways-scroll': {
    level: 'warning',
    title: 'No sideways page scroll on phones',
    wcag: ['1.4.10 AA'],
    description: 'Keep phone boards (430 px or less) from scrolling sideways; use a marked horizontal scroller for wide strips.',
  },
  'wrapped-label': {
    level: 'warning',
    title: 'Short labels stay on one line on phones',
    description: 'Keep 1 to 3 word badge, chip, pill, tab, and button labels on one line without breaking inside a word at 430 px or less.',
  },
  'covered-content': {
    level: 'warning',
    title: 'Fixed bars leave content reachable on phones',
    description: 'Give scrollable content enough padding so text and controls can scroll out from under fixed or sticky bars at 430 px or less.',
  },
  'tight-targets': {
    level: 'warning',
    title: 'Spacing between small touch targets on phones',
    description: 'Keep controls at least 8 px apart on phones when either target is smaller than 44 px, except segmented controls and joined button groups.',
  },
  'tiny-text': {
    level: 'note',
    title: 'Readable text size on phones',
    description: 'Keep readable text at least 12 px on phone boards (430 px or less).',
  },
  'rtl-side': {
    level: 'warning',
    title: 'Logical sides in RTL',
    description: 'Use logical CSS properties and classes (inline-start/end, ms-/me-, ps-/pe-, text-start/end) on right-to-left boards.',
  },
  'rtl-text': {
    level: 'warning',
    title: 'RTL text and direction',
    description: 'On right-to-left boards, avoid positive letter-spacing on Arabic text, avoid left-aligned Arabic text, and set dir="rtl" and lang="ar".',
  },
}

/** The starter rules that apply when a project has no `design/rules.json`. */
export const STARTER_RULES = [
  {
    id: 'reuse-repeated-elements',
    title: 'Reuse repeated elements',
    category: 'Components',
    severity: 'warning',
    enforcement: 'agent-only',
    enabled: true,
    description: 'Draw an element once as a component when two or more boards need it, then import it.',
  },
  {
    id: 'use-design-tokens-only',
    title: 'Use design tokens only',
    category: 'Tokens',
    severity: 'error',
    enforcement: 'auto-lint',
    enabled: true,
    description:
      'Take every color and radius from the project tokens. Do not write a hex color in a board.',
    lintCode: RULE_CHECKS['use-design-tokens-only'],
  },
  {
    id: 'support-light-dark-themes',
    title: 'Support light and dark',
    category: 'Tokens',
    severity: 'error',
    enforcement: 'auto-lint',
    enabled: true,
    description: 'Give every board a theme option and pass it to the components it imports.',
    lintCode: RULE_CHECKS['support-light-dark-themes'],
  },
  {
    id: 'keep-within-preview-bounds',
    title: 'Fit the frame',
    category: 'Layout',
    severity: 'warning',
    enforcement: 'agent-only',
    enabled: false,
    description: 'Keep the content inside the frame so nothing is cut off.',
  },
  {
    id: 'no-decorative-slop',
    title: 'Keep surfaces calm',
    category: 'Visual identity',
    severity: 'guidance',
    enforcement: 'agent-only',
    enabled: true,
    description: 'Use thin borders and light shadows. Do not add decorative gradients.',
  },
]

const BOARD_CODES = new Set([...Object.values(RULE_CHECKS), 'rtl-side'])
const RULE_ID_FOR_CODE = new Map(Object.entries(RULE_CHECKS).map(([id, code]) => [code, id]))
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const severityToLevel = (severity) =>
  severity === 'error' ? 'error' : severity === 'warning' ? 'warning' : severity === 'guidance' ? 'note' : undefined
const COMMENT = /<!--[\s\S]*?-->/g
const CSS_COMMENT = /\/\*[\s\S]*?\*\//g
const LINE_COMMENT = /(?<=^|\s)\/\/.*$/gm
const STYLE = /<style\b[^>]*>([\s\S]*?)<\/style>/gi
const SCRIPT = /<script\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/script>/gi
const SVG = /<svg\b[\s\S]*?<\/svg>/gi
const STYLE_ATTRIBUTE = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
const IMPORT = /<(?:dc-import|import)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi
const DECLARATION = /(?:^|[;{\s])(-{0,2}[a-z][\w-]*)\s*:\s*((?:\([^)]*\)|[^;{}()])+)/gi
const COLOR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|oklch|oklab)\([^()]*\)|(?<![\w-])(?:white|black)(?![\w-])/gi
const ONE_COLOR = new RegExp(`^(?:${COLOR.source})$`, 'i')
/** Parts of a value that name something else: a token with its fallback, and a link to an SVG element. */
const REFERENCE = /(?:var|url)\((?:[^()]|\([^()]*\))*\)/g
const LENGTH = /(?<![\w.-])(\d*\.?\d+)(px|rem)(?![\w-])/g
const LITERAL = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g
/** Object keys that hold a color as text, such as a palette board that names its swatches. */
const TEXT_KEY = /\b(?:value|hex|code|label|text|title|name|raw)['"]?\s*:\s*$/i
const THEMED_SELECTOR = /\.(?:theme-|mode-)?(?:dark|light)(?:-theme|-mode)?(?![\w-])|\[[^\]]*(?:theme|mode|scheme)[^\]]*(?:dark|light)[^\]]*\]|prefers-color-scheme/i
/** Colors that also mean "on top of a solid color", so only a surface painted with one is a break. */
const PLAIN = new Set(['#ffffff', '#000000'])
/** A white or black mark up to this size, such as a resize handle, keeps its color in both themes. */
const MARK = 16
const MAX_LISTED = 4
const RTL_LANG = /^(?:ar|he|fa|ur)(?:-[a-z0-9-]+)?$/i
const RTL_CHAR = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/g
const RTL_WORD = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]{2,}/g
const LATIN_CHAR = /[A-Za-z]/g
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
const RTL_QUIET_SELECTOR = /\[dir\s*=\s*["']?ltr["']?\]|:dir\(\s*ltr\s*\)|\[data-rtl-keep|\[role\s*=\s*["']?img["']?\]|(?:^|[\s>+~,(])(?:code|pre|svg)(?=$|[\s>+~,.#[:)])|\.map(?=$|[\s>+~,.#[:)])|\.leaflet-container(?=$|[\s>+~,.#[:)])|\.ltr(?=$|[\s>+~,.#[:)])/i
const RTL_LOGICAL_CSS = {
  'margin-left': 'margin-inline-start',
  'margin-right': 'margin-inline-end',
  'padding-left': 'padding-inline-start',
  'padding-right': 'padding-inline-end',
  'border-left': 'border-inline-start',
  'border-left-width': 'border-inline-start-width',
  'border-left-color': 'border-inline-start-color',
  'border-left-style': 'border-inline-start-style',
  'border-right': 'border-inline-end',
  'border-right-width': 'border-inline-end-width',
  'border-right-color': 'border-inline-end-color',
  'border-right-style': 'border-inline-end-style',
  left: 'inset-inline-start',
  right: 'inset-inline-end',
}
const RTL_PAIR = {
  'margin-left': 'margin-right',
  'margin-right': 'margin-left',
  'padding-left': 'padding-right',
  'padding-right': 'padding-left',
  'border-left': 'border-right',
  'border-right': 'border-left',
  'border-left-width': 'border-right-width',
  'border-right-width': 'border-left-width',
  'border-left-color': 'border-right-color',
  'border-right-color': 'border-left-color',
  'border-left-style': 'border-right-style',
  'border-right-style': 'border-left-style',
  left: 'right',
  right: 'left',
}
const TW_SIDE = /^(-?)(ml|mr|pl|pr)-(\d+(?:\.\d+)?|px|auto|\[[^\]]+\])$/
const TW_LOGICAL = { ml: 'ms', mr: 'me', pl: 'ps', pr: 'pe' }
const TW_OPPOSITE = { ml: 'mr', mr: 'ml', pl: 'pr', pr: 'pl' }

/** One spelling per color, so `#FFF`, `white` and `#ffffff` are equal. */
const colorKey = (color) => {
  const text = color.toLowerCase().replace(/\s+/g, '')
  if (text === 'white') return '#ffffff'
  if (text === 'black') return '#000000'
  return /^#[0-9a-f]{3,4}$/.test(text) ? text.replace(/[0-9a-f]/g, '$&$&') : text
}

const pixels = (number, unit) => `${Number(number) * (unit === 'rem' ? 16 : 1)}px`

/** The rules of a style sheet as `{ selector, body }`. The selector of a nested rule holds its parents. */
const cssRules = (css) => {
  const rules = []
  const open = []
  let text = ''
  for (const char of css.replace(CSS_COMMENT, '')) {
    if (char === '{') {
      const cut = text.lastIndexOf(';') + 1
      if (open.length > 0) open.at(-1).body += text.slice(0, cut)
      open.push({ selector: `${open.at(-1)?.selector ?? ''} ${text.slice(cut).trim()}`, body: '' })
      text = ''
    } else if (char === '}') {
      const rule = open.pop()
      if (rule) rules.push({ selector: rule.selector, body: rule.body + text })
      text = ''
    } else text += char
  }
  return rules
}

const isThemed = (selector) => THEMED_SELECTOR.test(selector.replace(/:not\([^)]*\)/g, ''))

const declarationsOf = (body) => [...body.matchAll(DECLARATION)].map((one) => [one[1].toLowerCase(), one[2].trim(), one[1]])

/** The tokens of the rules: `base` holds colors and radii, `themed` every value set for one theme. */
const tokensOf = (rules) => {
  const base = new Map()
  const themed = new Map()
  for (const { selector, body } of rules) {
    const forTheme = isThemed(selector)
    const target = forTheme ? themed : base
    for (const [, written, name] of declarationsOf(body)) {
      if (!name.startsWith('--')) continue
      const value = written.replace(/\s*!important$/i, '')
      if (/light-dark\(/i.test(value)) themed.set(name, value)
      else if (ONE_COLOR.test(value)) target.set(name, colorKey(value))
      else if (name.includes('radius')) {
        const length = /^(\d*\.?\d+)(px|rem)$/.exec(value)
        if (length) target.set(name, pixels(length[1], length[2]))
      } else if (forTheme) themed.set(name, value)
    }
  }
  return { base, themed }
}

const attribute = (attributes, name) => {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attributes)
  return found?.[1] ?? found?.[2]
}

const kebab = (name) => name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)

/** The option of a board that switches light and dark, `theme` first, or `null`. */
const themeOption = (props) => {
  const both = Object.keys(props).filter((name) => {
    const options = props[name]?.options
    return Array.isArray(options) && options.includes('light') && options.includes('dark')
  })
  return both.includes('theme') ? 'theme' : (both[0] ?? null)
}

/** The parts of a board source without its comments: `clean` holds all of it, `markup` what is left without styles and scripts. */
export const splitBoard = (source) => {
  const clean = source.replace(COMMENT, '')
  const css = [...clean.matchAll(STYLE)].map((one) => one[1]).join('\n')
  const script = [...clean.matchAll(SCRIPT)]
    .filter((one) => /text\/x-(?:board|dc)/.test(one[1]))
    .map((one) => one[2])
    .join('\n')
    .replace(LINE_COMMENT, '')
  return { clean, css, script, markup: clean.replace(STYLE, '').replace(SCRIPT, '') }
}

const readBoard = ({ name, file, source, props }) => {
  const { clean, css, script, markup } = splitBoard(source)
  const rules = cssRules(css)
  return {
    name,
    file,
    clean,
    script,
    markup,
    rules,
    tokens: tokensOf(rules),
    option: themeOption(props),
    imports: [...markup.matchAll(IMPORT)].map((one) => one[1]),
    linked: [...clean.matchAll(/<link\b[^>]*>/gi)].some((one) => /stylesheet/i.test(one[0]) && !/shared\//.test(one[0])),
  }
}

const sharedCss = (dir) => {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return ''
  }
  return entries
    .filter((entry) => !entry.name.startsWith('.'))
    .map((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return sharedCss(path)
      if (!entry.name.endsWith('.css')) return ''
      try {
        return readFileSync(path, 'utf8')
      } catch {
        return ''
      }
    })
    .join('\n')
}

/** Every value of the folder that has a token, with the names of its tokens. */
const valuesOf = (sources) => {
  const values = new Map()
  for (const { base, themed } of sources) {
    for (const [name, value] of [...base, ...themed]) {
      if (!values.has(value)) values.set(value, new Set())
      values.get(value).add(name)
    }
  }
  return values
}

const RADIUS = /^border(?:-[a-z]+)*-radius$|^borderradius$/
const SURFACE = /^background(?:-?color)?$/

/** The raw values in the board that a token of the folder holds, with how often each is written. */
const rawValues = (board, values) => {
  const found = new Map()
  const add = (written, key, radius) => {
    const names = [...(values.get(key) ?? [])].filter((name) => name.includes('radius') === radius)
    if (names.length === 0) return
    const own = names.find((name) => board.tokens.base.has(name) || board.tokens.themed.has(name))
    const entry = found.get(key) ?? { written, token: own ?? names[0], count: 0 }
    entry.count++
    found.set(key, entry)
  }
  const scan = (body) => {
    const declarations = declarationsOf(body)
    const isMark = declarations.some(([property, value]) => property === 'width' && /^\d+px$/.test(value) && parseInt(value, 10) <= MARK)
    for (const [property, value] of declarations) {
      if (property.startsWith('--') || property.includes('mask')) continue
      const raw = value.replace(REFERENCE, '')
      if (RADIUS.test(property)) {
        for (const [written, number, unit] of raw.matchAll(LENGTH)) add(written, pixels(number, unit), true)
        continue
      }
      for (const [written] of raw.matchAll(COLOR)) {
        const key = colorKey(written)
        if (!PLAIN.has(key) || (SURFACE.test(property) && !isMark)) add(written, key, false)
      }
    }
  }
  for (const { body } of board.rules) scan(body)
  for (const match of board.markup.replace(SVG, '').matchAll(STYLE_ATTRIBUTE)) scan(match[1] ?? match[2])
  for (const match of board.script.replace(SVG, '').matchAll(LITERAL)) {
    const text = match[2]
    if (!ONE_COLOR.test(text)) scan(text)
    else if (!PLAIN.has(colorKey(text)) && !TEXT_KEY.test(board.script.slice(Math.max(0, match.index - 40), match.index))) {
      add(text, colorKey(text), false)
    }
  }
  return [...found.values()]
}

export const listed = (items) =>
  items.length > MAX_LISTED ? `${items.slice(0, MAX_LISTED).join(', ')} and ${items.length - MAX_LISTED} more` : items.join(', ')

const normValue = (value) => value.replace(/\s*!important$/i, '').replace(/\s+/g, ' ').trim().toLowerCase()
const isZeroLength = (value) => /^0(?:px|rem|em|%)?$/.test(value)

const isRtlBoard = (clean, markup) => {
  const htmlTag = /<html\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/i.exec(clean)?.[1] ?? ''
  if (/^rtl$/i.test(attribute(htmlTag, 'dir') ?? '')) return true
  if (RTL_LANG.test(attribute(htmlTag, 'lang') ?? '')) return true
  const boardMatch = /<(?:board|x-dc)\b[^>]*>([\s\S]*)/i.exec(markup)
  if (boardMatch) {
    const firstTag = /<([a-z][a-z0-9-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/i.exec(boardMatch[1])
    if (firstTag) {
      if (/^rtl$/i.test(attribute(firstTag[2], 'dir') ?? '')) return true
      if (RTL_LANG.test(attribute(firstTag[2], 'lang') ?? '')) return true
    }
  }
  const visibleText = markup
    .replace(SVG, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{\{[^}]*\}\}/g, ' ')
  const rtlCount = (visibleText.match(RTL_CHAR) ?? []).length
  const rtlWords = (visibleText.match(RTL_WORD) ?? []).length
  const latinCount = (visibleText.match(LATIN_CHAR) ?? []).length
  return rtlCount >= 12 && rtlWords >= 3 && rtlCount >= latinCount
}

const isQuietAttrs = (tag, attrs) => {
  if (tag === 'code' || tag === 'pre' || tag === 'svg') return true
  if (/^ltr$/i.test(attribute(attrs, 'dir') ?? '')) return true
  if (/(?:^|\s)data-rtl-keep(?:\s|=|$)/i.test(attrs)) return true
  if (/^img$/i.test(attribute(attrs, 'role') ?? '')) return true
  const cls = attribute(attrs, 'class') ?? attribute(attrs, 'className') ?? ''
  if (/(?:^|\s)(?:map|leaflet-container)(?:\s|$)/i.test(cls)) return true
  return false
}

const scanRtlDeclarations = (body, hits) => {
  const decls = declarationsOf(body)
  const map = new Map()
  for (const [prop, raw] of decls) map.set(prop, normValue(raw))
  for (const [prop, raw] of decls) {
    const val = normValue(raw)
    if (prop === 'text-align' && (val === 'left' || val === 'right')) {
      const fix = val === 'left' ? 'text-align: start' : 'text-align: end'
      hits.add(`text-align: ${val} (use ${fix})`)
      continue
    }
    const logical = RTL_LOGICAL_CSS[prop]
    if (!logical) continue
    if (prop === 'left' || prop === 'right') {
      if (val === 'auto' || val === '50%') continue
    } else if (prop.startsWith('border-')) {
      if (val === 'none' || isZeroLength(val)) continue
    } else if (isZeroLength(val)) {
      continue
    }
    const pair = RTL_PAIR[prop]
    if (pair && map.has(pair) && map.get(pair) === val) continue
    hits.add(`${prop}: ${val} (use ${logical})`)
  }
}

const scanRtlClasses = (rawClass, hits) => {
  const tokens = rawClass
    .replace(/\{\{[^}]*\}\}/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  const tokenSet = new Set(tokens)
  for (const token of tokens) {
    const colon = token.lastIndexOf(':')
    const prefix = colon >= 0 ? token.slice(0, colon + 1) : ''
    if (/(?:^|:)(?:ltr|rtl):/.test(prefix)) continue
    const base = colon >= 0 ? token.slice(colon + 1) : token
    if (base === 'text-left' || base === 'text-right') {
      hits.add(`${token} (use ${prefix}${base === 'text-left' ? 'text-start' : 'text-end'})`)
      continue
    }
    const m = TW_SIDE.exec(base)
    if (!m) continue
    const [, sign, side, rest] = m
    if (rest === '0') continue
    const opposite = `${prefix}${sign}${TW_OPPOSITE[side]}-${rest}`
    if (tokenSet.has(opposite)) continue
    hits.add(`${token} (use ${prefix}${sign}${TW_LOGICAL[side]}-${rest})`)
  }
}

/** Finds physical left/right CSS properties and Tailwind classes in an RTL board. */
const rtlSideProblems = (board) => {
  if (!isRtlBoard(board.clean, board.markup)) return []
  const hits = new Set()
  for (const { selector, body } of board.rules) {
    if (RTL_QUIET_SELECTOR.test(selector)) continue
    scanRtlDeclarations(body, hits)
  }
  const TAG = /<\/?([a-z][a-z0-9-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)(\/?)>/gi
  const stack = []
  let quietDepth = 0
  for (const match of board.markup.matchAll(TAG)) {
    const full = match[0]
    const tag = match[1].toLowerCase()
    const attrs = match[2]
    const selfClosing = match[3] === '/' || VOID_TAGS.has(tag)
    if (full.startsWith('</')) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          const popped = stack.splice(i)
          for (const item of popped) {
            if (item.quiet) quietDepth--
          }
          break
        }
      }
      continue
    }
    const quiet = isQuietAttrs(tag, attrs)
    if (quietDepth === 0 && !quiet) {
      const styleVal = attribute(attrs, 'style')
      if (styleVal) scanRtlDeclarations(styleVal, hits)
      const classVal = attribute(attrs, 'class') ?? attribute(attrs, 'className')
      if (classVal) scanRtlClasses(classVal, hits)
    }
    if (!selfClosing) {
      stack.push({ tag, quiet })
      if (quiet) quietDepth++
    }
  }
  return [...hits]
}

/** Why the board does not follow the theme, one text per cause. */
const themeProblems = (board, { byName, shared, sharedThemed, themedTokens }) => {
  const targets = board.imports.flatMap((attributes) => {
    const target = byName.get(attribute(attributes, 'name') ?? '')
    return target?.option ? [{ name: target.name, value: attribute(attributes, kebab(target.option)) }] : []
  })
  const themedCss = sharedThemed || board.rules.some((rule) => isThemed(rule.selector)) || board.tokens.themed.size > 0
  if (!board.option) {
    const follows = themedCss || /\sclass(?:Name)?\s*=\s*["'][^"']*\bdark:/.test(board.markup)
    const fixed = targets.length > 0 && targets.every(({ value }) => value === 'light' || value === 'dark')
    return follows || fixed ? [] : ['has no theme option']
  }
  const problems = []
  const left = [...new Set(targets.filter(({ value }) => value === undefined).map(({ name }) => name))]
  if (left.length > 0) problems.push(`does not pass ${board.option} to ${listed(left)}`)
  // Both themes side by side are a comparison, one fixed theme ignores the option.
  const literal = new Set(targets.map(({ value }) => value).filter((value) => value === 'light' || value === 'dark'))
  if (literal.size === 1) problems.push(`imports a board with a fixed ${[...literal][0]} theme`)

  const inScript = (name) => new RegExp(`${name}['"]?\\s*[:,\\]]`).test(board.script)
  const missing = [...board.tokens.base.keys()].filter(
    (name) =>
      themedTokens.get(name)?.has(board.tokens.base.get(name)) &&
      !board.tokens.themed.has(name) &&
      !shared.themed.has(name) &&
      !inScript(name),
  )
  if (missing.length > 0) problems.push(`has one value for both themes in ${listed(missing)}`)

  const reads =
    themedCss ||
    board.linked ||
    targets.some(({ value }) => value !== undefined) ||
    /\bdark:/.test(board.markup) ||
    new RegExp(COLOR.source, 'i').test(board.script) ||
    /(?<!var\()--[\w-]+/.test(board.script) ||
    /['"`](?:dark|light)['"`]\s*\?[^:]*var\(/.test(board.script)
  if (problems.length === 0 && !reads) problems.push(`looks the same in both themes: ${board.option} changes no color`)
  return problems
}

/** Concatenated CSS from `shared/` in a file map (skipping dot-segments and unsafe paths). */
const sharedCssFromFiles = (files) =>
  [...files.entries()]
    .filter(([key]) => {
      if (!key.startsWith('shared/') || !key.endsWith('.css')) return false
      const rel = key.slice('shared/'.length)
      return isSafeRelativePath(rel) && !rel.split('/').some((part) => part.startsWith('.'))
    })
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, value]) => textOfFile(value))
    .join('\n')

/** Parses `rules.json` text without throwing. */
export const parseRulesText = (text) => {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return {
      exists: true,
      rules: null,
      checks: {},
      exceptions: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }
  if (Array.isArray(parsed)) {
    return { exists: true, rules: parsed, checks: {}, exceptions: [], error: null }
  }
  if (!isObject(parsed)) {
    return {
      exists: true,
      rules: null,
      checks: {},
      exceptions: [],
      error: 'expected a JSON object or rules array',
    }
  }
  return {
    exists: true,
    rules: Array.isArray(parsed.rules) ? parsed.rules : null,
    checks: isObject(parsed.checks) ? parsed.checks : {},
    exceptions: Array.isArray(parsed.exceptions) ? parsed.exceptions.filter(isObject) : [],
    error: null,
  }
}

/** Reads `rules.json` from an in-memory file map without throwing. Missing file means defaults apply. */
export const parseRulesFromFiles = (files) => {
  if (!files.has('rules.json')) {
    return { exists: false, rules: null, checks: {}, exceptions: [], error: null }
  }
  return parseRulesText(textOfFile(files.get('rules.json')))
}

/** Reads `design/rules.json` without throwing. Missing file means defaults apply. */
export const parseRulesFile = (designDir) => {
  let text
  try {
    text = readFileSync(join(designDir, 'rules.json'), 'utf8')
  } catch {
    return { exists: false, rules: null, checks: {}, exceptions: [], error: null }
  }
  return parseRulesText(text)
}

const parseCheckEntry = (entry, fallbackLevel) => {
  if (typeof entry === 'string' && CHECK_LEVELS.has(entry)) return { level: entry }
  if (isObject(entry)) {
    const level = CHECK_LEVELS.has(entry.level) ? entry.level : fallbackLevel
    return { ...entry, level }
  }
  return { level: fallbackLevel }
}

const metaFields = (meta) => ({
  title: meta.title,
  description: meta.description,
  ...(meta.ruleId ? { ruleId: meta.ruleId } : {}),
  ...(meta.wcag ? { wcag: meta.wcag } : {}),
})

const resolveRulesFromParsed = (file) => {
  const rules = file.rules ?? STARTER_RULES.map((rule) => ({ ...rule }))
  const ruleByCheck = new Map()
  for (const rule of rules) {
    const code = checkOf(rule)
    if (code) ruleByCheck.set(code, rule)
  }
  const hasRulesList = file.rules !== null
  const checks = {}
  const checkCodes = new Set([...Object.keys(CHECK_DEFAULTS), ...Object.keys(file.checks)])
  for (const code of checkCodes) {
    const meta = CHECK_DEFAULTS[code] ?? {
      title: code,
      description: '',
      level: 'warning',
    }
    if (Object.hasOwn(file.checks, code)) {
      const { wcag: _wcag, ...parsed } = parseCheckEntry(file.checks[code], meta.level)
      checks[code] = {
        ...parsed,
        ...metaFields(meta),
        source: 'file',
      }
      continue
    }
    if (RULE_ID_FOR_CODE.has(code) && hasRulesList) {
      const rule = ruleByCheck.get(code)
      const level =
        rule && rule.enabled ? (severityToLevel(rule.severity) ?? meta.level) : 'off'
      checks[code] = {
        level,
        ...metaFields(meta),
        source: 'rule',
      }
      continue
    }
    checks[code] = {
      level: meta.level,
      ...metaFields(meta),
      source: 'default',
    }
  }
  const values = Object.values(checks)
  const on = values.filter((one) => one.level !== 'off').length
  const off = values.length - on
  const exc = file.exceptions.length
  const summary = `Rules: ${on} ${on === 1 ? 'check' : 'checks'} on, ${off} off, ${exc} ${exc === 1 ? 'exception' : 'exceptions'}.`
  return {
    exists: file.exists,
    rules,
    checks,
    exceptions: file.exceptions,
    summary,
    ...(file.error ? { error: file.error } : {}),
  }
}

/** Resolves rules, checks (with defaults filled in), exceptions, and summary line for `files`. */
export const resolveDesignRulesFromFiles = (files) => resolveRulesFromParsed(parseRulesFromFiles(files))

/** Resolves rules, checks (with defaults filled in), exceptions, and summary line for `designDir`. */
export const resolveDesignRules = (designDir) => resolveRulesFromParsed(parseRulesFile(designDir))

/** One-line summary of active checks and exceptions. */
export const rulesSummary = (designDir) => resolveDesignRules(designDir).summary

/** Formats resolved design rules, checks, and exceptions as readable text for agents. */
export const formatRulesText = (resolved) => {
  const lines = []
  if (resolved.error) {
    lines.push(`Warning: design/rules.json could not be read (${resolved.error}); using defaults.`)
  } else if (!resolved.exists) {
    lines.push('No design/rules.json found; showing starter defaults.')
  }
  lines.push('Checks:')
  for (const [code, entry] of Object.entries(resolved.checks)) {
    const extra = Object.entries(entry)
      .filter(([key]) => !['level', 'title', 'description', 'ruleId', 'source', 'wcag'].includes(key))
      .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
      .join(', ')
    const tail = extra ? ` (${extra})` : ''
    const wcag = entry.wcag ? ` (WCAG ${entry.wcag.join(', ')})` : ''
    lines.push(`  ${code} [${entry.level}]${tail}: ${entry.title}${wcag}`)
  }
  const enabledRules = resolved.rules.filter((rule) => rule?.enabled)
  const disabledRules = resolved.rules.filter((rule) => rule && !rule.enabled)
  if (enabledRules.length > 0) {
    lines.push('Rules:')
    for (const rule of enabledRules) {
      const check = checkOf(rule)
      const level = (check && resolved.checks[check]?.level) || severityToLevel(rule.severity) || rule.severity
      const kind = check ? `check: ${check}` : 'agent-only'
      lines.push(`  ${rule.id} [${level}] (${kind}): ${rule.description || rule.title}`)
    }
  }
  if (disabledRules.length > 0) {
    lines.push(`Disabled rules: ${disabledRules.map((rule) => rule.id).join(', ')}`)
  }
  if (resolved.exceptions.length > 0) {
    lines.push('Exceptions:')
    for (const ex of resolved.exceptions) {
      const scope = [ex.board ? `on ${ex.board}` : '', ex.match ? `matching "${ex.match}"` : '']
        .filter(Boolean)
        .join(' ')
      const reason = typeof ex.reason === 'string' && ex.reason.trim() ? ` — ${ex.reason.trim()}` : ' — (missing reason)'
      lines.push(`  ${ex.check}${scope ? ` ${scope}` : ''}${reason}`)
    }
  }
  lines.push(resolved.summary)
  return lines.join('\n')
}

/**
 * Groups problems that share `(severity, rule, source)` when `source` is present.
 * Findings without a `source` field are kept as they are.
 */
export const groupProblems = (problems) => {
  const out = []
  const byKey = new Map()
  for (const problem of problems) {
    if (!problem.source) {
      out.push(problem)
      continue
    }
    const key = `${problem.severity}\0${problem.rule}\0${problem.source}`
    const existing = byKey.get(key)
    if (!existing) {
      const boards = problem.file ? [problem.file] : []
      const entry = { ...problem, boards }
      byKey.set(key, entry)
      out.push(entry)
    } else if (problem.file && !existing.boards.includes(problem.file)) {
      existing.boards.push(problem.file)
    }
  }
  return out.map((entry) => {
    if (!entry.boards || entry.boards.length <= 1) return entry
    const count = entry.boards.length
    return {
      ...entry,
      message: `${entry.message} (seen on ${count} boards)`,
    }
  })
}

/** The codes of the board checks that are on. Without a readable `rules.json` the starter rules apply, and they are on. */
export const activeChecks = (designDir) => {
  const { checks } = resolveDesignRules(designDir)
  return new Set(
    Object.entries(checks)
      .filter(([code, entry]) => BOARD_CODES.has(code) && entry.level !== 'off')
      .map(([code]) => code),
  )
}

/** The lint code that checks a design rule, or `undefined` for a rule only agents read. */
export const checkOf = (rule) =>
  (Object.hasOwn(RULE_CHECKS, rule.id) ? RULE_CHECKS[rule.id] : undefined) ??
  (rule.enforcement === 'agent-only' ? undefined : rule.lintCode)

const exceptionMatches = (ex, check, board, message) => {
  if (ex.check !== check) return false
  if (typeof ex.board === 'string' && ex.board !== '' && ex.board !== '*') {
    if (ex.board !== board.name && ex.board !== board.file) return false
  }
  if (typeof ex.match === 'string' && ex.match !== '') {
    if (!message.toLowerCase().includes(ex.match.toLowerCase())) return false
  }
  return true
}

const lintDesignRulesWith = (resolved, cssText, boards, add) => {
  const rawLevel = resolved.checks['board-raw-value']?.level ?? 'off'
  const themeLevel = resolved.checks['board-theme']?.level ?? 'off'
  const rtlSideLevel = resolved.checks['rtl-side']?.level ?? 'off'
  const activeExceptions = resolved.exceptions.map((ex, index) => ({ ex, index, used: false }))

  for (const { ex, index } of activeExceptions) {
    if (typeof ex.check !== 'string' || ex.check.trim() === '') continue
    if (typeof ex.reason !== 'string' || ex.reason.trim() === '') {
      add(
        'warning',
        'rules.json',
        `exceptions[${index}]`,
        'exception-no-reason',
        `exception for ${ex.check}${ex.board ? ` on ${ex.board}` : ''} has no reason`,
        'add a "reason" explaining why this exception exists',
      )
    }
  }

  const report = (level, board, code, message, fix) => {
    let suppressed = false
    for (const item of activeExceptions) {
      if (exceptionMatches(item.ex, code, board, message)) {
        item.used = true
        suppressed = true
      }
    }
    if (!suppressed) add(level, board.file, '', code, message, fix)
  }

  if (rawLevel !== 'off' || themeLevel !== 'off' || rtlSideLevel !== 'off') {
    const read = boards.map(readBoard)
    const sharedRules = cssRules(cssText)
    const shared = tokensOf(sharedRules)
    const sources = [shared, ...read.map((board) => board.tokens)]

    if (rtlSideLevel !== 'off') {
      for (const board of read) {
        const problems = rtlSideProblems(board)
        if (problems.length === 0) continue
        report(
          rtlSideLevel,
          board,
          'rtl-side',
          `${board.file} uses physical left/right styles on an RTL board: ${listed(problems)}`,
          'use logical CSS properties (margin-inline-start/end, padding-inline-start/end, inset-inline-start/end, text-align: start/end) or logical Tailwind classes (ms-, me-, ps-, pe-, text-start/end), or mark non-mirroring regions with dir="ltr" or data-rtl-keep',
        )
      }
    }

    if (rawLevel !== 'off') {
      const values = valuesOf(sources)
      for (const board of read) {
        const raw = rawValues(board, values)
        if (raw.length === 0) continue
        const text = listed(raw.map(({ written, token, count }) => `${written} (${token}${count > 1 ? `, ${count} times` : ''})`))
        report(rawLevel, board, 'board-raw-value', `${board.file} writes raw values that have a token: ${text}`, 'write var(--token) instead of the value')
      }
    }

    if (themeLevel !== 'off' && read.some((board) => board.option)) {
      // The base values of each token that another place gives a different value in the other theme.
      const themedTokens = new Map()
      for (const { base, themed } of sources) {
        for (const [name, value] of base) {
          if (!themed.has(name) || themed.get(name) === value) continue
          if (!themedTokens.has(name)) themedTokens.set(name, new Set())
          themedTokens.get(name).add(value)
        }
      }
      const project = {
        byName: new Map(read.map((board) => [board.name, board])),
        shared,
        sharedThemed: sharedRules.some((rule) => isThemed(rule.selector)),
        themedTokens,
      }
      for (const board of read) {
        const problems = themeProblems(board, project)
        if (problems.length === 0) continue
        report(themeLevel, board, 'board-theme', `${board.file} ${problems.join(', and ')}`, 'give the board a theme option with light and dark, a dark value for each color token, and pass the option to its imports')
      }
    }
  }

  for (const { ex, index, used } of activeExceptions) {
    if (used || !BOARD_CODES.has(ex.check)) continue
    const level = resolved.checks[ex.check]?.level ?? 'off'
    if (level === 'off') continue
    const scope = [ex.board ? ` on ${ex.board}` : '', ex.match ? ` matching "${ex.match}"` : ''].join('')
    add(
      'warning',
      'rules.json',
      `exceptions[${index}]`,
      'exception-unused',
      `exception for ${ex.check}${scope} matches nothing`,
      'remove this exception from design/rules.json',
    )
  }
}

/**
 * Checks board design rules against an in-memory file map, without reading the disk.
 */
export const lintDesignRulesFromFiles = (files, boards, add) =>
  lintDesignRulesWith(resolveDesignRulesFromFiles(files), sharedCssFromFiles(files), boards, add)

/**
 * Checks board design rules with resolved levels and exceptions. `boards` holds the name, file,
 * source and parsed `data-props` of each board. A value that no token of the folder holds is not
 * reported: there is nothing to replace it with.
 */
export const lintDesignRules = (designDir, boards, add) =>
  lintDesignRulesWith(resolveDesignRules(designDir), sharedCss(join(designDir, 'shared')), boards, add)
