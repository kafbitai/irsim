import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { boardFileName, importsOf } from './board-file.mjs'
import { boardsOnDisk, buildCanvas, readBoard } from './build-canvas.mjs'
import { compareDesigns } from './compare-designs.mjs'
import { withDesignAt } from './design-at-ref.mjs'
import { makePictures } from './pictures.mjs'
import { frameDocument, jsonForScript, NOINDEX } from './frame-document.mjs'
import { inlineSharedCss, moveSharedCss } from './shared-css.mjs'

const BOARD_NAME = /^[A-Za-z][A-Za-z0-9]*$/
const UNSORTED = { id: 'unsorted', title: 'Unsorted' }
const GAP = 80
const ROW_WIDTH = 12000
export const FAVICON = "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20256%20256%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22bg%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%22%20stop-color%3D%22%23181b27%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%2307080c%22%2F%3E%3C%2FlinearGradient%3E%3ClinearGradient%20id%3D%22rim%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%22%20stop-color%3D%22%23fff%22%20stop-opacity%3D%22.35%22%2F%3E%3Cstop%20offset%3D%22.5%22%20stop-color%3D%22%23fff%22%20stop-opacity%3D%22.04%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23fff%22%20stop-opacity%3D%22.2%22%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Crect%20x%3D%228%22%20y%3D%228%22%20width%3D%22240%22%20height%3D%22240%22%20rx%3D%2256%22%20fill%3D%22url(%23bg)%22%2F%3E%3Crect%20x%3D%229.5%22%20y%3D%229.5%22%20width%3D%22237%22%20height%3D%22237%22%20rx%3D%2254.5%22%20fill%3D%22none%22%20stroke%3D%22url(%23rim)%22%20stroke-width%3D%223%22%2F%3E%3Cg%3E%3Crect%20x%3D%2240%22%20y%3D%22139%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%2240%22%20y%3D%22136%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(252%2090%25%2058%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%2242%22%20y%3D%22138%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%2256%22%20y%3D%22123%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%2256%22%20y%3D%22120%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(234.5%2090%25%2059%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%2258%22%20y%3D%22122%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%2272%22%20y%3D%22107%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%2272%22%20y%3D%22104%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(217%2090%25%2060%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%2274%22%20y%3D%22106%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%2288%22%20y%3D%2291%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%2288%22%20y%3D%2288%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(199.5%2090%25%2061%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%2290%22%20y%3D%2290%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%22104%22%20y%3D%2275%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%22104%22%20y%3D%2272%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(182%2090%25%2062%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%22106%22%20y%3D%2274%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%22120%22%20y%3D%2259%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%22120%22%20y%3D%2256%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(164.5%2090%25%2063%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%22122%22%20y%3D%2258%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%22136%22%20y%3D%2243%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%22136%22%20y%3D%2240%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(147%2090%25%2064%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%22138%22%20y%3D%2242%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E"
/** The size the viewer gives a frame. */
const sizeOf = (width, height) => ({
  width: Number.isFinite(width) && width >= 1 ? Math.round(width) : 1440,
  height: Number.isFinite(height) && height >= 1 ? Math.round(height) : 900,
})
const ASSETS = join(import.meta.dirname, 'preview')

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** `child` is `parent` or below it, whether or not `parent` ends with a separator. */
const within = (parent, child) =>
  child === parent || child.startsWith(parent.endsWith(sep) ? parent : `${parent}${sep}`)

/** Either path is the other, or one holds the other. */
const overlaps = (a, b) => within(a, b) || within(b, a)

const sourcesOf = (designDir, names) => {
  const sources = new Map()
  for (const name of names) sources.set(name, readFileSync(join(designDir, boardFileName(designDir, name) ?? `${name}.html`), 'utf8'))
  return sources
}

/** The names of the boards that `board` imports, directly or through another one: with a file, and without. */
const closureOf = (sources, board) => {
  const names = new Set([board])
  for (const name of names) for (const next of importsOf(sources.get(name) ?? '')) names.add(next)
  names.delete(board)
  return { found: [...names].filter((name) => sources.has(name)), missing: [...names].filter((name) => !sources.has(name)) }
}

const hashOf = (content) => createHash('sha256').update(content).digest('hex').slice(0, 32)

/**
 * Writes a file under the hash of its content and returns its name. The same content has the same name in
 * every export, so a browser and a host keep one copy, and a host can check a file against its name.
 */
const contentStore = (dir) => {
  mkdirSync(dir, { recursive: true })
  const written = new Set()
  return (content, extension) => {
    const name = `${hashOf(content)}${extension}`
    if (!written.has(name)) writeFileSync(join(dir, name), content)
    written.add(name)
    return name
  }
}

/**
 * Stores a script and the scripts it imports, each under the hash of its own content, and returns the names
 * of all of them, `entry` first. `pathOf` gives the file of an imported name.
 */
const storeScripts = (entry, pathOf, store) => {
  const names = new Map()
  const add = (name) => {
    if (names.has(name)) return names.get(name)
    names.set(name, undefined)
    const script = readFileSync(pathOf(name), 'utf8').replace(/(\bfrom\s*)'\.\/([\w-]+\.js)'/g, (_, from, used) => {
      const stored = add(used)
      if (!stored) throw new Error(`the scripts ${name} and ${used} import each other`)
      return `${from}'./${stored}'`
    })
    names.set(name, store(script, '.js'))
    return names.get(name)
  }
  const first = add(entry)
  return [first, ...[...names.values()].filter((name) => name !== first)]
}

const listShared = (root, prefix = '') => {
  const found = []
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) found.push(...listShared(root, path))
    else if (entry.isFile()) found.push(path)
  }
  return found
}

/** The CSS and the script modules of `<design>/shared`, as `readShared` in the app reads them. */
export const readSharedSync = (designDir) => {
  const root = join(designDir, 'shared')
  if (!existsSync(root)) return { css: '', modules: [] }
  const files = listShared(root).sort((a, b) => (a < b ? -1 : 1))
  const known = new Set(files)
  let css = ''
  const modules = []
  for (const path of files) {
    if (path.endsWith('.css')) css += `/* ${path} */\n${inlineSharedCss(readFileSync(join(root, path), 'utf8'), path, known)}\n`
    else if (path.endsWith('.js') || path.endsWith('.mjs')) modules.push(path)
  }
  return { css, modules }
}

/** Reads `canvas.json`, building it first when the design folder has none yet. */
const readCanvas = (designDir) => {
  const file = join(designDir, 'canvas.json')
  if (!existsSync(file)) buildCanvas(designDir)
  const canvas = JSON.parse(readFileSync(file, 'utf8'))
  const pages = Array.isArray(canvas?.pages) ? canvas.pages : []
  return pages
    .filter((page) => page && typeof page.id === 'string' && typeof page.title === 'string')
    .map((page) => ({
      id: page.id,
      title: page.title,
      boards: Array.isArray(page.boards) ? page.boards : [],
    }))
}

/** Lays unlisted boards out in a grid, after the boards already on the `unsorted` page. */
const unorderedPage = (names, designDir, pages) => {
  const existing = pages.find((page) => page.id === UNSORTED.id)
  const bottom = existing
    ? existing.boards.reduce((max, board) => Math.max(max, (board.y || 0) + (board.height || 0)), 0)
    : 0
  const boards = []
  let x = 0
  let y = existing && existing.boards.length > 0 ? bottom + GAP : 0
  let rowHeight = 0
  for (const name of names) {
    const meta = readBoard(readFileSync(join(designDir, boardFileName(designDir, name) ?? `${name}.html`), 'utf8'))
    if (x > 0 && x + meta.width > ROW_WIDTH) {
      y += rowHeight + GAP
      x = 0
      rowHeight = 0
    }
    boards.push({ name, title: meta.title, x, y, width: meta.width, height: meta.height })
    x += meta.width + GAP
    rowHeight = Math.max(rowHeight, meta.height)
  }
  return { id: UNSORTED.id, title: UNSORTED.title, boards }
}

/** The files `compareDesigns` reads: the boards, `canvas.json` and `shared/`. */
const designFiles = (designDir) => {
  const files = new Map()
  for (const entry of readdirSync(designDir, { withFileTypes: true })) {
    if (!entry.isFile() || !(entry.name.endsWith('.html') || entry.name === 'canvas.json')) continue
    files.set(entry.name, readFileSync(join(designDir, entry.name)))
  }
  const shared = join(designDir, 'shared')
  if (existsSync(shared)) for (const path of listShared(shared)) files.set(`shared/${path}`, readFileSync(join(shared, path)))
  return files
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Every frame of a design folder by name: the entry of `canvas.json`, or the board file itself. */
const framesIn = (designDir, sources) => {
  const file = join(designDir, 'canvas.json')
  const canvas = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  const frames = new Map()
  const add = (name, entry) => {
    const from = typeof entry.board === 'string' && BOARD_NAME.test(entry.board) ? entry.board : name
    const source = sources.get(from)
    if (!BOARD_NAME.test(name) || source === undefined || frames.has(name)) return
    const meta = readBoard(source)
    frames.set(name, {
      from,
      props: entry.props,
      width: Number.isFinite(entry.width) ? entry.width : meta.width,
      height: Number.isFinite(entry.height) ? entry.height : meta.height,
    })
  }
  for (const page of Array.isArray(canvas?.pages) ? canvas.pages : []) {
    for (const entry of Array.isArray(page?.boards) ? page.boards : []) {
      if (isObject(entry) && typeof entry.name === 'string') add(entry.name, entry)
    }
  }
  for (const name of sources.keys()) add(name, {})
  return frames
}

/** A change that comes from another file. An image or font that the board itself names is an edit of the board. */
const isInherited = ({ kind, own }) => kind === 'import' || (kind === 'shared' && !own)

/**
 * The boards nobody edited, by the file that changed them. A board is listed under each such file.
 * Files that reach the same boards, such as the fonts of one stylesheet, share an entry.
 */
const reachedByCause = (pairs) => {
  const byCause = new Map()
  for (const { after, changes } of pairs) {
    for (const change of changes) {
      const key = JSON.stringify(change)
      byCause.set(key, [...(byCause.get(key) ?? []), after.name])
    }
  }
  const byBoards = new Map()
  for (const [cause, boards] of byCause) {
    const key = boards.join()
    if (!byBoards.has(key)) byBoards.set(key, { causes: [], boards })
    byBoards.get(key).causes.push(JSON.parse(cause))
  }
  return [...byBoards.values()].sort((a, b) => b.boards.length - a.boards.length)
}

const IMPORT_STRING = /@import\s+(?:"([^"]*)"|'([^']*)')/gi
const URL_REF = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)/gi
const SVG_REF = /\b(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
const isRelativeRef = (ref) => Boolean(ref) && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|[/#?])/i.test(ref)

/**
 * True when moving the stylesheet into `store/` would break a relative reference that `moveSharedCss` does not
 * rewrite: an `@import "..."` without `url()`, or a referenced `.css`/`.svg` file in `shared/` that names another
 * file by a relative path. Those stylesheets stay in `site/<tree>/`, next to `shared/`.
 */
const keepsSharedBase = (css, contents) => {
  for (const [, double, single] of css.matchAll(IMPORT_STRING)) {
    if (isRelativeRef(double ?? single ?? '')) return true
  }
  for (const [, double, single, bare] of css.matchAll(URL_REF)) {
    const [, raw] = /^(?:\.\/)?shared\/([^?#]+)/s.exec(double ?? single ?? bare ?? '') ?? []
    if (!raw) continue
    let path
    try {
      path = decodeURIComponent(raw)
    } catch {
      continue
    }
    if (!/\.(?:css|svg)$/i.test(path) || !contents.has(path)) continue
    const text = contents.get(path).toString('utf8')
    if (/\.css$/i.test(path)) {
      for (const [, d, s] of text.matchAll(IMPORT_STRING)) if (isRelativeRef(d ?? s ?? '')) return true
      for (const [, d, s, b] of text.matchAll(URL_REF)) if (isRelativeRef(d ?? s ?? b ?? '')) return true
    } else {
      for (const [, d, s] of text.matchAll(SVG_REF)) if (isRelativeRef(d ?? s ?? '')) return true
      for (const [, d, s, b] of text.matchAll(URL_REF)) if (isRelativeRef(d ?? s ?? b ?? '')) return true
    }
  }
  return false
}

const cssAddress = (base, css) => (css.startsWith('./') ? css : `${base}${css}`)

/**
 * The page that renders each board of one version of the design, the one in `?board=`. It is a file of the site
 * itself, never of a shared store, because the scripts of a board run on the host of this page.
 */
const framePage = ({ store, loader, preload, ...version }) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
${NOINDEX}
${version.css ? `<link rel="preload" as="style" href="${escapeHtml(cssAddress(store, version.css))}">\n` : ''}${[...preload.map((name) => `${store}${name}`), ...version.modules.map((path) => `./shared/${encodeURI(path)}`)].map((path) => `<link rel="modulepreload" href="${escapeHtml(path)}">`).join('\n')}
<script type="application/json" id="irsim-frames">${jsonForScript({ store, ...version })}</script>
<script type="module" src="${store}${loader}"></script>
</head>
<body></body>
</html>
`

/** A page at an address that stays the same in every export, for links from outside the site. */
const forwardPage = (page) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
${NOINDEX}
<script>location.replace(${jsonForScript(page)} + location.search)</script>
</head>
<body></body>
</html>
`

/**
 * Normalizes `--store`: accepts http://, https:// or a path, adds a trailing slash, and refuses other schemes or
 * protocol-relative URLs.
 */
export const normalizeStoreUrl = (value) => {
  if (typeof value !== 'string' || value === '' || /[\s\\?"'<>#]/.test(value)) {
    throw new Error('--store needs an http:// or https:// address, or a path')
  }
  const withSlash = value.endsWith('/') ? value : `${value}/`
  if (/^https?:\/\//i.test(withSlash)) {
    if (!/^https?:\/\/[\w.:-]+(?:\/[\w.~:@!$&()*+,;=-]+)*\/$/i.test(withSlash)) {
      throw new Error('--store needs an http:// or https:// address, or a path')
    }
    return withSlash
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(withSlash) || withSlash.startsWith('//')) {
    throw new Error('--store needs an http:// or https:// address, or a path')
  }
  if (!/^(?:\/|\.\.?\/|[\w.~-]+\/)(?:[\w.~-]+\/)*$/.test(withSlash)) {
    throw new Error('--store needs an http:// or https:// address, or a path')
  }
  return withSlash
}

const frameStoreUrl = (storeUrl) => {
  if (storeUrl === undefined) return '../../store/'
  return /^(?:https?:\/\/|\/)/i.test(storeUrl) ? storeUrl : `../../${storeUrl}`
}

/**
 * Writes one version of the design: the source of each board of `boards` and of the boards it imports, the
 * shared files, and the frame page. `frames` has the file and props of each frame that is not just the board of
 * its name. The files of `shared/` stay together under a name for all of them, because a board or a script can
 * build the name of one. The stylesheet names its fonts and images by content.
 */
const writeVersion = ({ design, out, sources, boards, frames, scripts, store, storeUrl }) => {
  const root = join(design, 'shared')
  const files = existsSync(root) ? listShared(root).sort((a, b) => (a < b ? -1 : 1)) : []
  const contents = new Map(files.map((path) => [path, readFileSync(join(root, path))]))
  const tree = hashOf(JSON.stringify([...contents].map(([path, content]) => [path, hashOf(content)])))
  for (const [path, content] of contents) {
    const file = join(out, 'site', tree, 'shared', path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  const { css, modules } = readSharedSync(design)
  let cssRef = ''
  if (css && keepsSharedBase(css, contents)) {
    const name = `${hashOf(css)}.css`
    mkdirSync(join(out, 'site', tree), { recursive: true })
    writeFileSync(join(out, 'site', tree, name), css)
    cssRef = `./${name}`
  } else if (css) {
    const moved = moveSharedCss(css, (path) => contents.has(path) ? store(contents.get(path), extname(path)) : undefined)
    cssRef = store(moved, '.css')
  }
  // No prototype: `constructor` is a valid board name.
  const listed = Object.create(null)
  for (const board of boards) {
    for (const name of [board, ...closureOf(sources, board).found]) {
      const uses = importsOf(sources.get(name))
      listed[name] ??= { src: store(sources.get(name), '.txt'), ...(uses.length > 0 ? { uses } : {}) }
    }
  }
  const version = { boards: listed, frames, modules, css: cssRef, runtime: scripts.runtime[0] }
  const page = framePage({ store: frameStoreUrl(storeUrl), loader: scripts.loader[0], preload: [...scripts.runtime, ...scripts.loader.slice(1)], ...version })
  const path = `site/${tree}/${hashOf(page)}.htm`
  mkdirSync(join(out, 'site', tree), { recursive: true })
  writeFileSync(join(out, path), page)
  /** The whole frame as one file, for a picture. A frame with the same content is the same in every export. */
  const pictureOf = (board) => {
    const { file = board, props } = frames[board] ?? {}
    const { found, missing } = closureOf(sources, file)
    const imports = Object.fromEntries(found.map((name) => [name, sources.get(name)]))
    const at = '../../store/'
    return { folder: `site/${tree}`, html: frameDocument({ source: sources.get(file), board, file, props, imports, missing, modules, css: version.css && cssAddress(at, version.css), runtime: `${at}${version.runtime}` }) }
  }
  return { page: path, pictureOf }
}

const frameEntry = (board, { from, props }) => (from === board && !isObject(props) ? undefined : { ...(from === board ? {} : { file: from }), ...(isObject(props) ? { props } : {}) })

/**
 * Writes `changes.json`, and the frame page of the old version of each board that changed, was renamed or was
 * removed. `pageOf` gives the page of a board in the exported viewer, and `writeOld` writes that version.
 */
const writeChanges = ({ design, out, base, sources, pageOf, writeOld }) =>
  withDesignAt(design, base, ({ commit, dir }) => {
    const about = { version: 2, base: { ref: base, commit } }
    const compared = compareDesigns(dir === null ? null : designFiles(dir), designFiles(design))
    if (compared.status === 'no-baseline') return { status: compared.status, commit, json: { ...about, status: compared.status } }

    const oldSources = sourcesOf(dir, boardsOnDisk(dir).filter((name) => BOARD_NAME.test(name)))
    const oldFrames = framesIn(dir, oldSources)
    const newFrames = framesIn(design, sources)
    const boards = new Set()
    const frames = {}

    const place = (info, frame, path) => ({ ...info, width: frame.width, height: frame.height, frame: path })
    const scrollParam = (info) =>
      typeof info?.scroll === 'number' && Number.isFinite(info.scroll) && info.scroll > 0
        ? `&scroll=${Math.round(info.scroll)}`
        : ''
    const after = (info) => {
      const frame = newFrames.get(info.name)
      return frame && { ...place(info, frame, `b/?board=${info.name}${scrollParam(info)}`), page: pageOf(info.name) }
    }
    const before = (info) => {
      const frame = oldFrames.get(info.name)
      if (!frame) return undefined
      boards.add(frame.from)
      const entry = frameEntry(info.name, frame)
      if (entry) frames[info.name] = entry
      return place(info, frame, `base/b/?board=${info.name}${scrollParam(info)}`)
    }
    const pairs = (list) =>
      list
        .map((pair) => ({ changes: pair.changes, before: before(pair.before), after: after(pair.after) }))
        .filter((pair) => pair.before && pair.after)

    const all = pairs(compared.changed)
    const isReached = ({ changes }) => changes.every(isInherited)
    const changes = {
      status: compared.status,
      changed: all.filter((pair) => !isReached(pair)),
      added: compared.added.map(after).filter(Boolean),
      removed: compared.removed.map(before).filter(Boolean),
      renamed: pairs(compared.renamed),
      reached: { count: all.filter(isReached).length, files: reachedByCause(all.filter(isReached)) },
      unchanged: compared.unchanged.length,
      sharedFiles: compared.sharedFiles,
    }
    let old
    if (boards.size > 0) {
      old = writeOld({ design: dir, sources: oldSources, boards, frames })
      mkdirSync(join(out, 'base', 'b'), { recursive: true })
      writeFileSync(join(out, 'base', 'b', 'index.html'), forwardPage(`../../${old.page}`))
    }
    return {
      json: { ...about, ...changes },
      old,
      status: compared.status,
      commit,
      changed: changes.changed.length,
      added: changes.added.length,
      removed: changes.removed.length,
      renamed: changes.renamed.length,
      reached: changes.reached.count,
      unchanged: changes.unchanged,
    }
  })

/** The files and folders that an export writes. Older versions wrote more of them. */
const WRITTEN = ['b', 'base', 'site', 'store', 'changes.json', '.assetsignore', 'src', 'pictures', 'runtime', 'data.js', 'preview.css', 'preview.js', 'review.css', 'review.js']

const YEAR = 'private, max-age=31536000, immutable'
// Read by Cloudflare Workers static assets (https://developers.cloudflare.com/workers/static-assets/headers/) and Pages;
// other hosts serve it as a plain file. Two rules that match one path join their values, so `! Cache-Control`
// (with the required space after `!`) detaches the first value before setting the new one.
const HEADERS = `/*
  X-Robots-Tag: noindex, nofollow
  Cache-Control: private, no-cache
/site/*
  ! Cache-Control
  Cache-Control: ${YEAR}
/store/*
  ! Cache-Control
  Cache-Control: ${YEAR}
`

/**
 * True when `out` is new, empty, or holds a site written by `irsim export` (this version or an earlier one).
 */
const isExportDir = (out) => {
  if (!existsSync(out)) return true
  const entries = readdirSync(out)
  if (entries.length === 0) return true
  const index = join(out, 'index.html')
  if (existsSync(index)) {
    const html = readFileSync(index, 'utf8')
    if (html.includes('<meta name="generator" content="irsim">')) return true
    if (html.includes('id="pv-app"') && (html.includes('src="data.js"') || /src="site\/[0-9a-f]{32}\.js"/.test(html))) return true
  }
  const headers = join(out, '_headers')
  if (existsSync(headers)) {
    const text = readFileSync(headers, 'utf8')
    if (text.includes('/site/*') && text.includes('/store/*') && text.includes('immutable')) return true
  }
  return false
}

/**
 * Turns a design folder into a standalone static site. `store/` has the files that every export with the same
 * content shares, `site/` has the ones of this site, and both name a file by its content, so a browser never
 * asks for one twice. `index.html` is the only file it asks for on each visit. Every URL is relative, so the
 * folder works from any static host and any subpath. With `base`, a git ref, it also writes what changed since
 * that ref. With `storeUrl`, the site loads the files of `store/` from that address.
 */
export const exportSite = ({ designDir, outDir, runtimeDir, title = 'irsim preview', base, storeUrl }) => {
  const design = resolve(designDir)
  const out = resolve(outDir)
  if (!existsSync(design)) throw new Error(`no design folder at ${design}`)
  if (overlaps(out, design)) {
    throw new Error(`refusing to write ${out}: it overlaps the design folder ${design}`)
  }
  if (!existsSync(join(runtimeDir, 'support.js'))) {
    throw new Error(`no board runtime at ${runtimeDir}`)
  }
  if (!isExportDir(out)) {
    throw new Error(`refusing to write ${out}: it holds files that irsim export did not write`)
  }
  const normalizedStore = storeUrl === undefined ? undefined : normalizeStoreUrl(storeUrl)

  const names = boardsOnDisk(design).filter((name) => BOARD_NAME.test(name)).sort()
  const sources = sourcesOf(design, names)
  const sourceOf = (board) =>
    typeof board?.board === 'string' && board.board !== '' ? board.board : board?.name
  const pages = readCanvas(design).map((page) => ({
    id: page.id,
    title: page.title,
    boards: page.boards.filter(
      (board) =>
        board &&
        typeof board.name === 'string' &&
        BOARD_NAME.test(board.name) &&
        names.includes(sourceOf(board)),
    ),
  }))
  const assigned = new Set(
    pages.flatMap((page) =>
      page.boards.flatMap((board) => {
        const src = sourceOf(board)
        return src !== board.name ? [board.name, src] : [board.name]
      }),
    ),
  )
  const loose = names.filter((name) => !assigned.has(name))
  if (loose.length > 0) {
    const unsorted = unorderedPage(loose, design, pages)
    const page = pages.find((entry) => entry.id === UNSORTED.id)
    if (page) page.boards.push(...unsorted.boards)
    else pages.push(unsorted)
  }

  const data = {
    title,
    // The viewer then opens on what changed, which it reads from `changes.json`.
    ...(base === undefined ? {} : { review: true }),
    pages: pages.map((page) => ({
      id: page.id,
      title: page.title,
      boards: page.boards.map((board) => ({
        name: board.name,
        title: board.title,
        x: board.x,
        y: board.y,
        width: board.width,
        height: board.height,
        ...(typeof board.scroll === 'number' && Number.isFinite(board.scroll) && board.scroll > 0
          ? { scroll: Math.round(board.scroll) }
          : {}),
      })),
    })),
  }

  for (const path of WRITTEN) rmSync(join(out, path), { recursive: true, force: true })
  mkdirSync(join(out, 'b'), { recursive: true })
  const store = contentStore(join(out, 'store'))
  const scriptOf = (name) => ({ 'frame.js': join(ASSETS, 'frame.js'), 'frame-document.js': join(import.meta.dirname, 'frame-document.mjs') })[name] ?? join(runtimeDir, name)
  const scripts = { runtime: storeScripts('support.js', scriptOf, store), loader: storeScripts('frame.js', scriptOf, store) }
  const writeAs = (version) => writeVersion({ out, scripts, store, storeUrl: normalizedStore, ...version })

  const placed = new Map()
  const missing = []
  for (const board of [...pages.flatMap((page) => page.boards), ...names.map((name) => ({ name }))]) {
    if (placed.has(board.name)) continue
    placed.set(board.name, { from: sourceOf(board), props: board.props })
    for (const importName of closureOf(sources, sourceOf(board)).missing) missing.push(`${board.name} imports missing ${importName}`)
  }
  const frames = Object.fromEntries([...placed].flatMap(([name, frame]) => {
    const entry = frameEntry(name, frame)
    return entry ? [[name, entry]] : []
  }))
  const current = writeAs({ design, sources, boards: names, frames })
  writeFileSync(join(out, 'b', 'index.html'), forwardPage(`../${current.page}`))

  const pageIds = new Map()
  for (const page of data.pages) for (const { name } of page.boards) if (!pageIds.has(name)) pageIds.set(name, page.id)
  const changes = base === undefined
    ? undefined
    : writeChanges({ design, out, base, sources, writeOld: writeAs, pageOf: (name) => pageIds.get(name) ?? null })
  data.frames = { after: current.page, ...(changes?.old ? { before: changes.old.page } : {}) }
  if (changes) {
    const json = `${JSON.stringify(changes.json, null, 2)}\n`
    // For tools, at an address that stays the same. The viewer reads the one that a browser keeps.
    writeFileSync(join(out, 'changes.json'), json)
    data.changes = `site/${hashOf(json)}.json`
    writeFileSync(join(out, data.changes), json)
  }

  const asset = (file) => `${normalizedStore ?? 'store/'}${store(readFileSync(join(ASSETS, file)), extname(file))}`
  const assets = ['preview.css', 'preview.js', ...(data.review ? ['review.css', 'review.js'] : [])].map(asset)
  let written
  const writeIndex = () => {
    if (written) rmSync(join(out, written))
    const script = `window.__IRSIM_PREVIEW__ = ${jsonForScript(data)};\n`
    written = `site/${hashOf(script)}.js`
    writeFileSync(join(out, written), script)
    writeFileSync(join(out, 'index.html'), indexHtml(title, written, assets, data))
  }
  writeIndex()
  writeFileSync(join(out, '_headers'), HEADERS)
  // Wrangler does not upload what this names, because the site loads it from the other address.
  if (normalizedStore) writeFileSync(join(out, '.assetsignore'), 'store\n')

  return {
    outDir: out,
    data,
    pages: data.pages.length,
    boards: names.length,
    frames: names.length,
    missing: [...new Set(missing)],
    ...(changes ? { changes } : {}),
    pictures: { store, storeUrl: normalizedStore ?? 'store/', after: current, before: changes?.old, writeIndex },
  }
}

/** The boards of the changes view, with the side each one shows there. */
const reviewed = ({ changed = [], renamed = [], added = [], removed = [] }) => [
  ...[...changed, ...renamed].flatMap(({ before, after }) => [{ side: 'before', board: before }, { side: 'after', board: after }]),
  ...added.map((board) => ({ side: 'after', board })),
  ...removed.map((board) => ({ side: 'before', board })),
]

/**
 * Makes the pictures of the site at `result.outDir`, and names them in its data for the viewer. The boards of the
 * changes view get one of each version, sharp enough for a card there. With `only` as `changes`, no other board
 * gets a picture.
 */
export const addPictures = async (result, { only, ...options }) => {
  const { outDir, data, changes, pictures: site } = result
  const wanted = new Map()
  const want = (side, { name, width, height }, sharp) => {
    if (!wanted.has(`${side} ${name}`)) wanted.set(`${side} ${name}`, { side, name, sharp, ...sizeOf(width, height), ...site[side].pictureOf(name) })
  }
  for (const { side, board } of reviewed(changes?.json ?? {})) want(side, board, true)
  const boards = data.pages.flatMap((page) => page.boards)
  if (only !== 'changes') for (const board of boards) want('after', board, false)
  const made = await makePictures({ ...options, outDir, frames: [...wanted.values()] })
  const addresses = (files) => Object.fromEntries(Object.entries(files).map(([size, content]) => [size, `${site.storeUrl}${site.store(content, '.webp')}`]))
  for (const [{ side, name }, files] of made.pictures) {
    const found = addresses(files)
    if (side === 'before') data.old = { ...data.old, [name]: found }
    else for (const board of boards) if (board.name === name) Object.assign(board, found)
  }
  site.writeIndex()
  return made
}

const indexHtml = (title, data, assets, { changes }) => {
  const styles = assets.filter((path) => path.endsWith('.css'))
  // The review starts from the viewer, so its script comes first.
  const scripts = assets.filter((path) => path.endsWith('.js')).reverse()
  return `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="irsim">
${NOINDEX}
<link rel="icon" href="${FAVICON}">
<title>${escapeHtml(title)}</title>
${[...styles.map((path) => `<link rel="stylesheet" href="${path}">`), ...(changes ? [`<link rel="preload" as="fetch" crossorigin href="${changes}">`] : [])].join('\n')}
</head>
<body>
<div class="pv-app" id="pv-app">
<aside class="pv-sidebar" id="pv-sidebar"></aside>
<main class="pv-main" id="pv-main"></main>
</div>
<div class="pv-backdrop" id="pv-backdrop"></div>
${[data, ...scripts].map((path) => `<script src="${path}"></script>`).join('\n')}
</body>
</html>
`
}
