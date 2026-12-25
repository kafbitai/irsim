import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { boardFileName, importsOf } from './board-file.mjs'
import { boardsOnDisk, buildCanvas, readBoard } from './build-canvas.mjs'
import { compareDesigns } from './compare-designs.mjs'
import { withDesignAt } from './design-at-ref.mjs'
import { makePictures } from './pictures.mjs'
import { frameDocument, jsonForScript, NOINDEX } from './frame-document.mjs'
import { inlineSharedCss } from './shared-css.mjs'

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

/**
 * Writes board sources to `src/`, named by their content. Hundreds of frames import the same few
 * boards, and most of them are the same in the old and the new version, so each is stored once.
 */
const sourceStore = (outDir) => {
  const written = new Set()
  return (source) => {
    const path = `src/${createHash('sha256').update(source).digest('hex').slice(0, 20)}.txt`
    if (!written.has(path)) {
      written.add(path)
      mkdirSync(join(outDir, 'src'), { recursive: true })
      writeFileSync(join(outDir, path), source)
    }
    return path
  }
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

/** Copies `shared/` without names that start with `.` and without links, which can point out of the project. */
const copyShared = (designDir, outDir, css) => {
  const root = join(designDir, 'shared')
  if (!existsSync(root)) return
  for (const path of listShared(root)) {
    mkdirSync(dirname(join(outDir, path)), { recursive: true })
    copyFileSync(join(root, path), join(outDir, path))
  }
  if (css) writeFileSync(`${outDir}.css`, css)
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

/** The page that renders the old version of the board in `?board=`, with what it needs to find the sources. */
const oldFrameHtml = (data) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
${NOINDEX}
<script type="application/json" id="irsim-old">${jsonForScript(data)}</script>
<script type="module" src="../../runtime/old-frame.js"></script>
</head>
<body></body>
</html>
`

/**
 * Writes `changes.json`, and `base/b/index.html`, which renders the old version of each board that
 * changed, was renamed or was removed. `pageOf` gives the page of a board in the exported viewer,
 * `store` writes a source, and `rootOf` gives the board file whose source the frame `b/<name>.html` holds.
 */
const writeChanges = ({ design, out, base, sources, pageOf, store, rootOf }) =>
  withDesignAt(design, base, ({ commit, dir }) => {
    const about = { version: 2, base: { ref: base, commit } }
    const write = (changes) => writeFileSync(join(out, 'changes.json'), `${JSON.stringify({ ...about, ...changes }, null, 2)}\n`)
    const compared = compareDesigns(dir === null ? null : designFiles(dir), designFiles(design))
    if (compared.status === 'no-baseline') {
      write({ status: compared.status })
      return { status: compared.status, commit }
    }

    const oldSources = sourcesOf(dir, boardsOnDisk(dir).filter((name) => BOARD_NAME.test(name)))
    const oldFrames = framesIn(dir, oldSources)
    const newFrames = framesIn(design, sources)
    const boards = {}
    const frames = {}
    const addBoard = (name, isRoot) => {
      const source = oldSources.get(name)
      const same = source === sources.get(name)
      const known = boards[name]
      if (known && (isRoot || known.src.startsWith('src/'))) return
      const uses = importsOf(source)
      // A root that did not change is already in its new frame. An import needs a plain file.
      const src = isRoot && same && rootOf.get(name) === name ? `b/${name}.html` : store(source)
      boards[name] = { src, ...(uses.length > 0 ? { uses } : {}) }
    }

    const place = (info, frame, path) => ({ ...info, width: frame.width, height: frame.height, frame: path })
    const after = (info) => {
      const frame = newFrames.get(info.name)
      return frame && { ...place(info, frame, `b/${info.name}.html`), page: pageOf(info.name) }
    }
    const before = (info) => {
      const frame = oldFrames.get(info.name)
      if (!frame) return undefined
      addBoard(frame.from, true)
      for (const name of closureOf(oldSources, frame.from).found) addBoard(name, false)
      frames[info.name] = { ...(frame.from === info.name ? {} : { file: frame.from }), ...(isObject(frame.props) ? { props: frame.props } : {}) }
      return place(info, frame, `base/b/?board=${info.name}`)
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
    if (Object.keys(frames).length > 0) {
      const { css, modules } = readSharedSync(dir)
      mkdirSync(join(out, 'base', 'b'), { recursive: true })
      writeFileSync(join(out, 'base', 'b', 'index.html'), oldFrameHtml({ boards, frames, modules, css: css !== '' }))
      copyShared(dir, join(out, 'base', 'b', 'shared'), css)
    }
    write(changes)
    return {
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

/**
 * Turns a design folder into a standalone static site: `index.html`, the viewer assets, a frame
 * per board under `b/`, and the runtime under `runtime/`. Every URL is relative, so the folder
 * works from any static host and any subpath. With `base`, a git ref, it also writes what changed
 * since that ref.
 */
export const exportSite = ({ designDir, outDir, runtimeDir, title = 'irsim preview', base }) => {
  const design = resolve(designDir)
  const out = resolve(outDir)
  if (!existsSync(design)) throw new Error(`no design folder at ${design}`)
  if (overlaps(out, design)) {
    throw new Error(`refusing to write ${out}: it overlaps the design folder ${design}`)
  }
  if (!existsSync(join(runtimeDir, 'support.js'))) {
    throw new Error(`no board runtime at ${runtimeDir}`)
  }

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
      })),
    })),
  }

  rmSync(join(out, 'b'), { recursive: true, force: true })
  rmSync(join(out, 'runtime'), { recursive: true, force: true })
  rmSync(join(out, 'base'), { recursive: true, force: true })
  rmSync(join(out, 'src'), { recursive: true, force: true })
  rmSync(join(out, 'pictures'), { recursive: true, force: true })
  rmSync(join(out, 'changes.json'), { force: true })
  mkdirSync(join(out, 'b'), { recursive: true })

  const shared = readSharedSync(design)
  const missing = []
  const store = sourceStore(out)
  const rootOf = new Map()
  const writeFrame = (board, file, props) => {
    if (rootOf.has(board)) return
    rootOf.set(board, file)
    const closure = closureOf(sources, file)
    for (const importName of closure.missing) missing.push(`${board} imports missing ${importName}`)
    const html = frameDocument({
      source: sources.get(file),
      board,
      file,
      props,
      imports: Object.fromEntries(closure.found.map((name) => [name, `../${store(sources.get(name))}`])),
      missing: closure.missing,
      modules: shared.modules,
      css: shared.css !== '',
      runtime: '../runtime/support.js',
    })
    writeFileSync(join(out, 'b', `${board}.html`), html)
  }
  for (const page of pages) for (const board of page.boards) writeFrame(board.name, sourceOf(board), board.props)
  for (const name of names) writeFrame(name, name)

  copyShared(design, join(out, 'b', 'shared'), shared.css)
  cpSync(runtimeDir, join(out, 'runtime'), { recursive: true })
  if (base !== undefined) {
    copyFileSync(join(ASSETS, 'old-frame.js'), join(out, 'runtime', 'old-frame.js'))
    copyFileSync(join(import.meta.dirname, 'frame-document.mjs'), join(out, 'runtime', 'frame-document.js'))
  }
  copyFileSync(join(ASSETS, 'preview.css'), join(out, 'preview.css'))
  copyFileSync(join(ASSETS, 'preview.js'), join(out, 'preview.js'))
  for (const file of REVIEW_FILES) {
    if (data.review) copyFileSync(join(ASSETS, file), join(out, file))
    else rmSync(join(out, file), { force: true })
  }

  writeData(out, data)
  writeFileSync(join(out, 'index.html'), indexHtml(title, data.review))
  // Read by Cloudflare Workers static assets and Pages; other hosts serve it as a plain file.
  writeFileSync(join(out, '_headers'), '/*\n  X-Robots-Tag: noindex, nofollow\n/src/*\n  Cache-Control: private, max-age=31536000, immutable\n/pictures/*\n  Cache-Control: private, max-age=31536000, immutable\n')

  const pageIds = new Map()
  for (const page of data.pages) for (const { name } of page.boards) if (!pageIds.has(name)) pageIds.set(name, page.id)
  const changes = base === undefined
    ? undefined
    : writeChanges({ design, out, base, sources, store, rootOf, pageOf: (name) => pageIds.get(name) ?? null })

  return {
    outDir: out,
    data,
    pages: data.pages.length,
    boards: names.length,
    frames: names.length,
    missing: [...new Set(missing)],
    ...(changes ? { changes } : {}),
  }
}

const writeData = (out, data) => writeFileSync(join(out, 'data.js'), `window.__IRSIM_PREVIEW__ = ${jsonForScript(data)};\n`)

/** Gives each board of the site at `result.outDir` a picture, and names it in `data.js` for the viewer. */
export const addPictures = async ({ outDir, data }, options) => {
  const boards = data.pages.flatMap((page) => page.boards)
  const frames = [...new Map(boards.map(({ name, width, height }) => [name, { name, ...sizeOf(width, height) }])).values()]
  const made = await makePictures({ ...options, outDir, frames })
  for (const board of boards) Object.assign(board, made.pictures.get(board.name))
  writeData(outDir, data)
  return made
}

const REVIEW_FILES = ['review.css', 'review.js']

const indexHtml = (title, review) => `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="irsim">
${NOINDEX}
<link rel="icon" href="${FAVICON}">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="preview.css">${review ? '\n<link rel="stylesheet" href="review.css">' : ''}
</head>
<body>
<div class="pv-app" id="pv-app">
<aside class="pv-sidebar" id="pv-sidebar"></aside>
<main class="pv-main" id="pv-main"></main>
</div>
<div class="pv-backdrop" id="pv-backdrop"></div>
<script src="data.js"></script>
${review ? '<script src="review.js"></script>\n' : ''}<script src="preview.js"></script>
</body>
</html>
`
