import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { listBoards } from './board-file.mjs'
import { designDir } from './design-dir'
import { readDesignSystemConfig } from './design-system-config'

export type Duplicate = {
  id: string
  title: string
  snippet: string
  boards: string[]
  /** The component board that already holds the same element. */
  component?: string
}

export type DuplicatesOverview = {
  duplicates: Duplicate[]
  ignored: Duplicate[]
  scannedBoards: number
}

type Node = {
  tag: string
  attrs: string
  start: number
  end: number
  parent: Node | null
  size: number
}

type Occurrence = {
  board: string
  html: string
  node: Node
  root: { className: string; style: string }
  css: string
  styles: string
  text: string
}

const COMMENT = /<!--[\s\S]*?-->/g
const TOKEN = /<(\/?)([A-Za-z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g
const VOID = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const CONTROLS = new Set(['button', 'input', 'select', 'textarea'])
const CANDIDATES = new Set([
  ...CONTROLS, 'a', 'article', 'aside', 'dl', 'div', 'footer', 'form', 'header', 'label', 'li',
  'nav', 'ol', 'p', 'section', 'span', 'table', 'ul',
])
const MAX_HTML = 6000
const MAX_NODES = 60
const MAX_TITLE = 32
/** A drawn edge or fill, which separates a UI element from a styled run of text. */
const BOX =
  /(?:^|[;{\s])(?:background(?:-color|-image)?|border(?:-(?:top|right|bottom|left|width|color))?|box-shadow)\s*:(?!\s*(?:none|transparent|inherit|initial|unset|0(?:px)?)\s*(?:!important\s*)?(?:;|\}|$))/i

const attribute = (attrs: string, name: string): string => {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attrs)
  return match?.[1] ?? match?.[2] ?? ''
}

const parse = (body: string): Node[] => {
  const nodes: Node[] = []
  const open: Node[] = []
  const close = (node: Node, end: number) => {
    node.end = end
    if (node.parent) node.parent.size += node.size
  }
  for (const match of body.matchAll(TOKEN)) {
    const tag = (match[2] ?? '').toLowerCase()
    const at = match.index
    const after = at + match[0].length
    if (match[1]) {
      const from = open.findLastIndex((node) => node.tag === tag)
      if (from === -1) continue
      while (open.length > from) close(open.pop() as Node, after)
      continue
    }
    const node: Node = { tag, attrs: match[3] ?? '', start: at, end: after, parent: open.at(-1) ?? null, size: 1 }
    nodes.push(node)
    if (VOID.has(tag) || /\/\s*$/.test(node.attrs)) close(node, after)
    else open.push(node)
  }
  while (open.length > 0) close(open.pop() as Node, body.length)
  return nodes
}

const insideOf = (node: Node, test: (parent: Node) => boolean): boolean => {
  for (let parent = node.parent; parent; parent = parent.parent) if (test(parent)) return true
  return false
}

const rulesOf = (css: string): { selector: string; body: string }[] =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: match[1] ?? '',
    body: match[2] ?? '',
  }))

/** The inline style of an element and the declarations its own classes give it. */
const stylesOf = (node: Node, rules: { selector: string; body: string }[]): string => {
  const classes = attribute(node.attrs, 'class').split(/\s+/).filter((name) => /^[\w-]+$/.test(name))
  const own = classes.map((name) => new RegExp(`\\.${name}(?:[.:[][^\\s>+~]*)?\\s*(?:,|$)`))
  return [
    attribute(node.attrs, 'style'),
    ...rules
      .filter(({ selector }) => own.some((pattern) => pattern.test(selector.trim())))
      .map(({ body }) => body),
  ].join(';')
}

/** A divider, a dot or a placeholder bar has no text and no picture, so it is not a component. */
const hasContent = (html: string): boolean =>
  /<(?:svg|img|input|select|textarea)\b/i.test(html) ||
  html.replace(/<\/?(?:"[^"]*"|'[^']*'|[^>"'])*>/g, '').trim() !== ''

const defaultsOf = (source: string): Record<string, string> => {
  try {
    const raw = /data-props='([^']*)'/.exec(source)?.[1]
    if (!raw) return {}
    return Object.fromEntries(
      Object.entries(JSON.parse(raw) as Record<string, { default?: unknown } | null>)
        .filter(([, prop]) => typeof prop?.default === 'string' || typeof prop?.default === 'number')
        .map(([name, prop]) => [name, String(prop?.default)]),
    )
  } catch {
    return {}
  }
}

const fill = (html: string, props: Record<string, string>): string =>
  html
    .replace(/<\/?(?:sc-if|sc-for|helmet)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi, '')
    .replace(/\{\{\s*([^}]*?)\s*\}\}/g, (_, name: string) => {
      const value = props[name]
      return value === undefined ? '…' : value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
    })

const textOf = (html: string): string =>
  html
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<\/?(?:"[^"]*"|'[^']*'|[^>"'])*>/g, '\u0000')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .split('\u0000')
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => /[\p{L}\p{N}]/u.test(part))
    .join(', ')

const kindOf = ({ node, styles, text }: Occurrence): string => {
  const role = attribute(node.attrs, 'role')
  if (node.tag === 'button' || role === 'button') return 'Button'
  if (node.tag === 'a') return 'Link'
  if (['input', 'select', 'textarea'].includes(node.tag) || role === 'textbox') return 'Field'
  if (node.tag === 'nav') return 'Navigation'
  if (node.tag === 'header') return 'Header'
  if (node.tag === 'footer') return 'Footer'
  if (node.tag === 'table') return 'Table'
  if (['ul', 'ol', 'dl'].includes(node.tag)) return 'List'
  if (node.tag === 'li') return 'List row'
  if (/^\d[\d.,]*$/.test(text)) return 'Count'
  if (/border-radius:\s*(?:999|50%|100)/.test(styles)) return 'Pill'
  return node.size > 2 ? 'Card' : 'Label'
}

const titleOf = (one: Occurrence): string => {
  const kind = kindOf(one)
  const spoken = one.text || attribute(one.node.attrs, 'aria-label') || attribute(one.node.attrs, 'placeholder')
  if (!spoken || spoken.includes('{{')) return kind
  const [first = '', ...rest] = spoken.split(', ')
  let name = first
  for (const part of rest) {
    if (name.length + part.length + 2 > MAX_TITLE) break
    name += `, ${part}`
  }
  return `${kind} “${name.length > MAX_TITLE ? `${name.slice(0, MAX_TITLE - 1).trimEnd()}…` : name}”`
}

type Group = { key: string; id: string; occurrences: Occurrence[]; within: (one: Occurrence) => string[] }

const scan = (dir: string, sharedCss: string): { groups: Group[]; scannedBoards: number } => {
  const found = new Map<string, Occurrence[]>()
  const parents = new Map<Node, string>()
  let scannedBoards = 0
  for (const { name, file } of listBoards(dir)) {
    let source: string
    try {
      source = readFileSync(join(dir, file), 'utf8').replace(COMMENT, '')
    } catch {
      continue
    }
    const raw = /<(board|x-dc)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(source)?.[2]
    if (raw === undefined) continue
    scannedBoards++
    const css = [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]).join('\n')
    const rules = rulesOf(`${sharedCss}\n${css}`)
    const body = raw
      .replace(/<helmet\b[\s\S]*?<\/helmet>/gi, '')
      .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '')
    const nodes = parse(body)
    const top = nodes.find((node) => !node.tag.startsWith('sc-'))
    const props = defaultsOf(source)
    const root = {
      className: top ? attribute(top.attrs, 'class') : '',
      style: top ? attribute(top.attrs, 'style') : '',
    }
    for (const node of nodes) {
      if (!CANDIDATES.has(node.tag) || node.size > MAX_NODES || node.end - node.start > MAX_HTML) continue
      const className = attribute(node.attrs, 'class')
      const style = attribute(node.attrs, 'style')
      if (!className && !style) continue
      // The root of a screen with content is the page, not an element of it.
      if (node === top && node.size > 1) continue
      if (insideOf(node, (parent) => parent.tag === 'svg')) continue
      const html = body.slice(node.start, node.end)
      if (/<(?:dc-)?import\b/.test(html)) continue
      if (!CONTROLS.has(node.tag) && !hasContent(html)) continue
      const styles = stylesOf(node, rules)
      if (!CONTROLS.has(node.tag) && !BOX.test(styles)) continue
      const key = `${node.tag}|${className.replace(/\s+/g, ' ').trim()}|${style.replace(/\s+/g, ' ').trim()}`
      parents.set(node, key)
      const filled = fill(html, props)
      const one = { board: name, html: filled, node, root, css, styles, text: textOf(filled) }
      const list = found.get(key)
      if (list) list.push(one)
      else found.set(key, [one])
    }
  }

  const within = ({ node }: Occurrence): string[] => {
    const keys: string[] = []
    for (let parent = node.parent; parent; parent = parent.parent) {
      const key = parents.get(parent)
      if (key !== undefined) keys.push(key)
    }
    return keys
  }
  const groups = [...found].map(([key, occurrences]) => ({
    key,
    id: createHash('sha256').update(key).digest('hex').slice(0, 16),
    occurrences,
    within,
  }))
  return { groups, scannedBoards }
}

const sampleOf = (occurrences: Occurrence[]): Occurrence =>
  occurrences.find((one) => one.text && !one.text.includes('…')) ?? (occurrences[0] as Occurrence)

/** The elements drawn by hand in two or more boards outside `components`, the boards of the library. */
export const listDuplicates = (
  components: readonly string[] = [],
  dir: string = designDir(),
  sharedCss = '',
): DuplicatesOverview => {
  const library = new Set(components)
  const hidden = new Set(readDesignSystemConfig(dir).ignoredDuplicates)
  const { groups, scannedBoards } = scan(dir, sharedCss)
  const repeated = new Map(
    groups.flatMap(({ key, occurrences }) => {
      const screens = occurrences.filter((one) => !library.has(one.board))
      const boards = [...new Set(screens.map((one) => one.board))].sort()
      return boards.length < 2 ? [] : [[key, { screens, boards }] as const]
    }),
  )
  const all = groups
    .flatMap(({ key, id, occurrences, within }): Duplicate[] => {
      const own = repeated.get(key)
      if (!own) return []
      const { screens, boards } = own
      // A part that only appears inside another repeated element comes with that element.
      if (screens.every((one) => within(one).some((outer) => outer !== key && repeated.has(outer)))) return []
      const sample = sampleOf(screens)
      const component = occurrences.find((one) => library.has(one.board))?.board
      return [{
        id,
        title: titleOf(sample),
        snippet: sample.html.replace(/\s+/g, ' ').trim(),
        boards,
        ...(component ? { component } : {}),
      }]
    })
    .sort((a, b) => b.boards.length - a.boards.length || a.title.localeCompare(b.title))
  return {
    duplicates: all.filter((one) => !hidden.has(one.id)),
    ignored: all.filter((one) => hidden.has(one.id)),
    scannedBoards,
  }
}

const INHERITED = /^\s*(?:--[\w-]+|font(?:-[\w-]+)?|color|line-height|letter-spacing|direction)\s*:/

const attr = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/**
 * A document that draws one duplicate with the styles of its board. Board text is untrusted here:
 * the only script is `nonce`, which scales the element down to its box, and the caller sends a
 * policy that refuses every other one.
 */
export const duplicatePreview = (
  id: string,
  { theme, nonce, sharedCss = '' }: { theme: 'light' | 'dark'; nonce: string; sharedCss?: string },
  dir: string = designDir(),
): string | null => {
  const group = scan(dir, sharedCss).groups.find((one) => one.id === id)
  if (!group) return null
  const { html, root, css } = sampleOf(group.occurrences)
  const className = root.className.replace(/\{\{[^}]*\}\}/g, theme === 'dark' ? 'dark' : '')
  const inherited = root.style
    .split(';')
    .filter((entry) => INHERITED.test(entry) && !entry.includes('{{'))
    .join(';')
  const safe = (text: string) => text.replace(/<\/style/gi, '<\\/style')
  return `<!doctype html>
<html lang="en" dir="ltr" data-theme="${theme}">
<head>
<meta charset="utf-8">
<title>Element preview</title>
<style>${safe(sharedCss)}</style>
<style>${safe(css)}</style>
<style>
html{color-scheme:${theme}}
html,body{height:100%!important;margin:0!important;overflow:hidden!important;background:transparent!important}
#irsim-root{display:block!important;position:static!important;width:auto!important;min-width:0!important;height:100%!important;min-height:0!important;padding:0!important;background:transparent!important}
#irsim-fit{display:flex;align-items:center;justify-content:center;height:100%}
#irsim-item{flex-shrink:0;width:max-content;max-width:640px;pointer-events:none}
#irsim-item>*{position:relative!important;inset:auto!important;margin:0!important;transform:none!important}
</style>
</head>
<body>
<div id="irsim-root" class="${attr(className)}" style="${attr(inherited)}"><div id="irsim-fit"><div id="irsim-item" inert>${html}</div></div></div>
<script nonce="${nonce}">
const item=document.getElementById('irsim-item')
const fit=()=>{item.style.zoom=1;const r=item.getBoundingClientRect();if(r.width&&r.height)item.style.zoom=Math.min(1,(innerWidth-16)/r.width,(innerHeight-16)/r.height)}
fit();addEventListener('resize',fit)
</script>
</body>
</html>
`
}
