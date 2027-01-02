import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const BOARD_SUFFIX = '.html'
export const LEGACY_SUFFIX = '.dc.html'

const NAME = /^[A-Za-z][A-Za-z0-9]*$/
const MARKER = /<x-dc[\s>]|<board[\s>]|type=["']text\/x-dc["']|type=["']text\/x-board["']/
const SCRIPT_OPEN = /<script\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g
// Only this spelling is rewritten: legacyFormOf must restore the exact bytes, because closure.ts hashes them.
const LEGACY_TYPE = /(\s)type=(["'])text\/x-dc\2 data-dc-script(?=[\s/>])/
const PLAIN_TYPE = /(\s)type=(["'])text\/x-board\2(?! data-dc-script)/
const PROPS_ATTRIBUTE = /\sdata-props=(?:"[^"]*"|'[^']*')/
const decoder = new TextDecoder()

/** True when `path` is a non-empty relative POSIX path with no traversal, backslashes or null bytes. */
export const isSafeRelativePath = (path) => {
  if (typeof path !== 'string' || path === '' || path.startsWith('/') || path.includes('\\') || path.includes('\0')) {
    return false
  }
  const parts = path.split('/')
  return parts.every((part) => part !== '' && part !== '.' && part !== '..')
}

/** Decodes a file entry value (string or bytes) as UTF-8 text. */
export const textOfFile = (value) => (typeof value === 'string' ? value : decoder.decode(value))

/** `Leads.html`, `Leads.dc.html` and `Leads` all name the board `Leads`. */
export const boardNameOf = (value) => value.replace(/\.dc\.html$/, '').replace(/\.html$/, '')

/** True for the source of a board: it holds a `<board>` or `<x-dc>` root or a `text/x-board` or `text/x-dc` script. */
export const isBoardSource = (source) => MARKER.test(source)

export const currentFormOf = (source) =>
  source
    .replace(/<dc-import(?=[\s>])/g, '<import')
    .replace(/<\/dc-import>/g, '</import>')
    .replace(/<x-dc(?=[\s>])/g, '<board')
    .replace(/<\/x-dc>/g, '</board>')
    .replace(SCRIPT_OPEN, (tag) => tag.replace(LEGACY_TYPE, '$1type=$2text/x-board$2'))
    .replace(/\bextends DCLogic\b/g, 'extends BoardLogic')

export const legacyFormOf = (source) =>
  source
    .replace(/<import(?=[\s>])/g, '<dc-import')
    .replace(/<\/import>/g, '</dc-import>')
    .replace(/<board(?=[\s>])/g, '<x-dc')
    .replace(/<\/board>/g, '</x-dc>')
    .replace(SCRIPT_OPEN, (tag) => tag.replace(PLAIN_TYPE, '$1type=$2text/x-dc$2 data-dc-script'))
    .replace(/\bextends BoardLogic\b/g, 'extends DCLogic')

export const hasLegacyForm = (source) =>
  ['<dc-import', '<x-dc', 'text/x-dc', 'data-dc-script', 'extends DCLogic'].some((token) =>
    source.includes(token),
  )

export const keepsScriptTag = (source) =>
  (currentFormOf(source).match(SCRIPT_OPEN) ?? []).some((tag) =>
    /text\/x-dc|data-dc-script/.test(tag.replace(PROPS_ATTRIBUTE, '')),
  )

const IMPORT = /<(?:dc-import|import)\s+name=(?:"([^"]*)"|'([^']*)')/g

/** The `name` of every `<import>` or `<dc-import>` in a board source, unique, in order of first use. */
export const importsOf = (source) => {
  const names = new Set()
  for (const match of source.matchAll(IMPORT)) {
    const name = match[1] ?? match[2]
    if (name) names.add(name)
  }
  return [...names]
}

const readable = (path) => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

/**
 * The file name of the board `name` in `files`: `<name>.html` when that entry exists and its source
 * is a board, else the legacy `<name>.dc.html`, else `null`.
 */
export const boardFileNameIn = (files, name) => {
  if (!NAME.test(name)) return null
  const current = `${name}${BOARD_SUFFIX}`
  const legacy = `${name}${LEGACY_SUFFIX}`
  if (files.has(current) && isBoardSource(textOfFile(files.get(current)))) return current
  if (files.has(legacy)) return legacy
  return null
}

/**
 * The boards in `files` (top-level entries only), sorted by name: every `<Name>.dc.html`, and every
 * `<Name>.html` whose source holds the board marker. `legacy` is true for a `.dc.html` file. A name
 * in both forms is listed once, as the `.html` file.
 */
export const listBoardsIn = (files) => {
  const found = new Map()
  for (const [file, value] of files.entries()) {
    if (!isSafeRelativePath(file) || file.includes('/')) continue
    if (file.endsWith(LEGACY_SUFFIX)) {
      const name = file.slice(0, -LEGACY_SUFFIX.length)
      if (NAME.test(name) && !found.has(name)) found.set(name, { name, file, legacy: true })
    } else if (file.endsWith(BOARD_SUFFIX)) {
      const name = file.slice(0, -BOARD_SUFFIX.length)
      if (!NAME.test(name)) continue
      if (isBoardSource(textOfFile(value))) found.set(name, { name, file, legacy: false })
    }
  }
  return [...found.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/**
 * The file name of the board `name` in `dir`: `<name>.html` when that file exists and its source is
 * a board, else the legacy `<name>.dc.html`, else `null`. A `<name>.html` that is not a board does
 * not hide a legacy file, and gives `null` when there is no legacy file.
 */
export const boardFileName = (dir, name) => {
  if (!NAME.test(name)) return null
  const current = `${name}${BOARD_SUFFIX}`
  const legacy = `${name}${LEGACY_SUFFIX}`
  const source = readable(join(dir, current))
  if (source !== null && isBoardSource(source)) return current
  if (existsSync(join(dir, legacy))) return legacy
  return null
}

/**
 * The boards in `dir`, sorted by name: every `<Name>.dc.html`, and every `<Name>.html` whose source
 * holds the board marker. `legacy` is true for a `.dc.html` file. A name in both forms is listed
 * once, as the `.html` file.
 */
export const listBoards = (dir) => {
  if (!existsSync(dir)) return []
  const found = new Map()
  for (const file of readdirSync(dir)) {
    if (file.endsWith(LEGACY_SUFFIX)) {
      const name = file.slice(0, -LEGACY_SUFFIX.length)
      if (NAME.test(name) && !found.has(name)) found.set(name, { name, file, legacy: true })
    } else if (file.endsWith(BOARD_SUFFIX)) {
      const name = file.slice(0, -BOARD_SUFFIX.length)
      if (!NAME.test(name)) continue
      const source = readable(join(dir, file))
      if (source !== null && isBoardSource(source)) found.set(name, { name, file, legacy: false })
    }
  }
  return [...found.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}
