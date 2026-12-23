import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The lint code that checks each starter rule. A `rules.json` from before the checks holds the rule without a `lintCode`. */
export const RULE_CHECKS = {
  'use-design-tokens-only': 'board-raw-value',
  'support-light-dark-themes': 'board-theme',
}

const BOARD_CODES = new Set(Object.values(RULE_CHECKS))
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

/** The codes of the board checks that are on. Without a readable `rules.json` the starter rules apply, and they are on. */
export const activeChecks = (designDir) => {
  let rules
  try {
    const parsed = JSON.parse(readFileSync(join(designDir, 'rules.json'), 'utf8'))
    rules = Array.isArray(parsed) ? parsed : parsed?.rules
  } catch {
    return BOARD_CODES
  }
  if (!Array.isArray(rules)) return BOARD_CODES
  return new Set(rules.filter((rule) => rule?.enabled).map(checkOf).filter((code) => BOARD_CODES.has(code)))
}

/** The lint code that checks a design rule, or `undefined` for a rule only agents read. */
export const checkOf = (rule) =>
  (Object.hasOwn(RULE_CHECKS, rule.id) ? RULE_CHECKS[rule.id] : undefined) ??
  (rule.enforcement === 'agent-only' ? undefined : rule.lintCode)

/**
 * Warns once per board and rule. `boards` holds the name, file, source and parsed `data-props` of
 * each board. A value that no token of the folder holds is not reported: there is nothing to replace it with.
 */
export const lintDesignRules = (designDir, boards, add) => {
  const active = activeChecks(designDir)
  if (active.size === 0) return
  const read = boards.map(readBoard)
  const sharedRules = cssRules(sharedCss(join(designDir, 'shared')))
  const shared = tokensOf(sharedRules)
  const sources = [shared, ...read.map((board) => board.tokens)]

  if (active.has('board-raw-value')) {
    const values = valuesOf(sources)
    for (const board of read) {
      const raw = rawValues(board, values)
      if (raw.length === 0) continue
      const text = listed(raw.map(({ written, token, count }) => `${written} (${token}${count > 1 ? `, ${count} times` : ''})`))
      add('warning', board.file, '', 'board-raw-value', `${board.file} writes raw values that have a token: ${text}`, 'write var(--token) instead of the value')
    }
  }

  if (!active.has('board-theme') || !read.some((board) => board.option)) return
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
    add('warning', board.file, '', 'board-theme', `${board.file} ${problems.join(', and ')}`, 'give the board a theme option with light and dark, a dark value for each color token, and pass the option to its imports')
  }
}
