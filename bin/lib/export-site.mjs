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
import { boardFileName } from './board-file.mjs'
import { boardsOnDisk, buildCanvas, readBoard } from './build-canvas.mjs'
import { compareDesigns } from './compare-designs.mjs'
import { withDesignAt } from './design-at-ref.mjs'

const BOARD_NAME = /^[A-Za-z][A-Za-z0-9]*$/
const UNSORTED = { id: 'unsorted', title: 'Unsorted' }
const GAP = 80
const ROW_WIDTH = 12000
export const FAVICON = "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20256%20256%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22bg%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%22%20stop-color%3D%22%23181b27%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%2307080c%22%2F%3E%3C%2FlinearGradient%3E%3ClinearGradient%20id%3D%22rim%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%22%20stop-color%3D%22%23fff%22%20stop-opacity%3D%22.35%22%2F%3E%3Cstop%20offset%3D%22.5%22%20stop-color%3D%22%23fff%22%20stop-opacity%3D%22.04%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23fff%22%20stop-opacity%3D%22.2%22%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Crect%20x%3D%228%22%20y%3D%228%22%20width%3D%22240%22%20height%3D%22240%22%20rx%3D%2256%22%20fill%3D%22url(%23bg)%22%2F%3E%3Crect%20x%3D%229.5%22%20y%3D%229.5%22%20width%3D%22237%22%20height%3D%22237%22%20rx%3D%2254.5%22%20fill%3D%22none%22%20stroke%3D%22url(%23rim)%22%20stroke-width%3D%223%22%2F%3E%3Cg%3E%3Crect%20x%3D%2240%22%20y%3D%22139%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%2240%22%20y%3D%22136%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(252%2090%25%2058%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%2242%22%20y%3D%22138%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%2256%22%20y%3D%22123%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%2256%22%20y%3D%22120%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(234.5%2090%25%2059%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%2258%22%20y%3D%22122%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%2272%22%20y%3D%22107%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%2272%22%20y%3D%22104%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(217%2090%25%2060%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%2274%22%20y%3D%22106%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%2288%22%20y%3D%2291%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%2288%22%20y%3D%2288%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(199.5%2090%25%2061%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%2290%22%20y%3D%2290%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%22104%22%20y%3D%2275%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%22104%22%20y%3D%2272%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(182%2090%25%2062%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%22106%22%20y%3D%2274%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%22120%22%20y%3D%2259%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%22120%22%20y%3D%2256%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(164.5%2090%25%2063%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%22122%22%20y%3D%2258%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3Cg%3E%3Crect%20x%3D%22136%22%20y%3D%2243%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22%23000%22%20opacity%3D%22.35%22%2F%3E%3Crect%20x%3D%22136%22%20y%3D%2240%22%20width%3D%2280%22%20height%3D%2280%22%20rx%3D%2213%22%20fill%3D%22hsl(147%2090%25%2064%25)%22%20stroke%3D%22%230a0c12%22%20stroke-width%3D%223.5%22%2F%3E%3Crect%20x%3D%22138%22%20y%3D%2242%22%20width%3D%2276%22%20height%3D%2222%22%20rx%3D%2211%22%20fill%3D%22%23fff%22%20opacity%3D%22.16%22%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E"
const ASSETS = join(import.meta.dirname, 'preview')

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const jsonForScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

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

/**
 * The board and every board it imports, read from `design/`. A missing import is returned in
 * `missing` instead of failing the export.
 */
export const readClosure = (sources, board) => {
  const boards = {}
  const missing = []
  const seen = new Set()
  const queue = [board]
  while (queue.length > 0) {
    const name = queue.shift()
    if (seen.has(name)) continue
    seen.add(name)
    const source = sources.get(name)
    if (source === undefined) {
      missing.push(name)
      continue
    }
    boards[name] = source
    for (const match of source.matchAll(/<(?:dc-import|import)\s+name=(?:"([^"]*)"|'([^']*)')/g)) {
      const imported = match[1] ?? match[2]
      if (imported) queue.push(imported)
    }
  }
  return { boards, missing }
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
  let css = ''
  const modules = []
  for (const path of files) {
    if (path.endsWith('.css')) css += `/* ${path} */\n${readFileSync(join(root, path), 'utf8')}\n`
    else if (path.endsWith('.js') || path.endsWith('.mjs')) modules.push(path)
  }
  return { css, modules }
}

/**
 * One board as a frame the runtime can boot: the board's own head (with `./support.js` pointed at
 * the exported runtime), an empty `<board>` or `<x-dc>` matching the source, the canvas env, the root source once in
 * `<template id="irsim-root">` and every imported board in `#irsim-bundle`, so the frame fetches nothing
 * else. Mirrors `app/src/app/b/[board]/route.ts`.
 */
export const frameDocument = (
  source,
  board,
  closure,
  runtimeHref = '../runtime/support.js',
  shared = { css: '', modules: [] },
  props,
  sourceBoard = board,
) => {
  const imports = Object.fromEntries(
    Object.entries(closure.boards).filter(([name]) => name !== sourceBoard),
  )
  const bundle = jsonForScript({
    root: board,
    boards: imports,
    missing: closure.missing,
    shared: shared.modules,
  })
  const env = {
    board,
    ...(sourceBoard !== board ? { source: sourceBoard } : {}),
    ...(props && typeof props === 'object' && !Array.isArray(props) ? { props } : {}),
    locale: 'ar',
    rev: 0,
    tokens: {},
    strings: {},
    values: {},
  }
  const root = /<(x-dc|board)[\s>]/.exec(source)?.[1] ?? 'board'
  const open = source.search(/<(?:x-dc|board)[\s>]/)
  const shell = open < 0 ? source : `${source.slice(0, open)}<${root}></${root}>\n</body>\n</html>\n`
  const style = shared.css
    ? `<style data-irsim-shared>${shared.css.replace(/<\/style/gi, '<\\/style')}</style>`
    : ''
  const head = /<head(?:\s[^>]*)?>/i.exec(shell)
  const styled =
    head && style
      ? `${shell.slice(0, head.index + head[0].length)}${style}${shell.slice(head.index + head[0].length)}`
      : shell
  const document = styled.replace(
    /<script\s+src="\.\/support\.js"\s*><\/script>/g,
    `<script type="module" src="${runtimeHref}"></script>`,
  )
  const injected =
    (head ? '' : style) +
    `<script>window.__CANVAS_ENV__=${jsonForScript(env)}</script>` +
    `<script type="application/json" id="irsim-bundle">${bundle}</script>` +
    `<template id="irsim-root">${source.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</template>`
  return document.includes('</head>')
    ? document.replace('</head>', () => `${injected}</head>`)
    : document
}

const NOINDEX = '<meta name="robots" content="noindex, nofollow">'

/** A frame can be opened on its own, so it asks search engines to stay away like the index does. */
const unlisted = (document) => document.replace(/<head(?:\s[^>]*)?>/i, (head) => `${head}${NOINDEX}`)

/** Copies `shared/` without names that start with `.` and without links, which can point out of the project. */
const copyShared = (designDir, outDir) => {
  const root = join(designDir, 'shared')
  if (!existsSync(root)) return
  for (const path of listShared(root)) {
    mkdirSync(dirname(join(outDir, path)), { recursive: true })
    copyFileSync(join(root, path), join(outDir, path))
  }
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

/**
 * Writes `changes.json`, and under `base/` the old frame of each board that changed, was renamed or
 * was removed. `pageOf` gives the page of a board in the exported viewer.
 */
const writeChanges = ({ design, out, base, sources, pageOf }) =>
  withDesignAt(design, base, ({ commit, dir }) => {
    const about = { version: 1, base: { ref: base, commit } }
    const write = (changes) => writeFileSync(join(out, 'changes.json'), `${JSON.stringify({ ...about, ...changes }, null, 2)}\n`)
    const compared = compareDesigns(dir === null ? null : designFiles(dir), designFiles(design))
    if (compared.status === 'no-baseline') {
      write({ status: compared.status })
      return { status: compared.status, commit }
    }

    const oldSources = sourcesOf(dir, boardsOnDisk(dir).filter((name) => BOARD_NAME.test(name)))
    const oldFrames = framesIn(dir, oldSources)
    const newFrames = framesIn(design, sources)
    const oldShared = readSharedSync(dir)
    mkdirSync(join(out, 'base', 'b'), { recursive: true })

    const place = (info, frame, folder) => ({ ...info, width: frame.width, height: frame.height, frame: `${folder}/${info.name}.html` })
    const after = (info) => {
      const frame = newFrames.get(info.name)
      return frame && { ...place(info, frame, 'b'), page: pageOf(info.name) }
    }
    const before = (info) => {
      const frame = oldFrames.get(info.name)
      if (!frame) return undefined
      const closure = readClosure(oldSources, frame.from)
      const document = frameDocument(oldSources.get(frame.from), info.name, closure, '../../runtime/support.js', oldShared, frame.props, frame.from)
      writeFileSync(join(out, 'base', 'b', `${info.name}.html`), unlisted(document))
      return place(info, frame, 'base/b')
    }
    const pairs = (list) =>
      list
        .map((pair) => ({ changes: pair.changes, before: before(pair.before), after: after(pair.after) }))
        .filter((pair) => pair.before && pair.after)

    const changes = {
      status: compared.status,
      changed: pairs(compared.changed),
      added: compared.added.map(after).filter(Boolean),
      removed: compared.removed.map(before).filter(Boolean),
      renamed: pairs(compared.renamed),
      unchanged: compared.unchanged.length,
      sharedFiles: compared.sharedFiles,
    }
    if (changes.changed.length + changes.removed.length + changes.renamed.length > 0) copyShared(dir, join(out, 'base', 'b', 'shared'))
    else rmSync(join(out, 'base'), { recursive: true, force: true })
    write(changes)
    return {
      status: compared.status,
      commit,
      changed: changes.changed.length,
      added: changes.added.length,
      removed: changes.removed.length,
      renamed: changes.renamed.length,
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
  rmSync(join(out, 'changes.json'), { force: true })
  mkdirSync(join(out, 'b'), { recursive: true })

  const shared = readSharedSync(design)
  const missing = []
  const written = new Set()
  for (const page of pages) {
    for (const board of page.boards) {
      if (written.has(board.name)) continue
      written.add(board.name)
      const sourceBoard = sourceOf(board)
      const closure = readClosure(sources, sourceBoard)
      for (const importName of closure.missing) missing.push(`${board.name} imports missing ${importName}`)
      writeFileSync(
        join(out, 'b', `${board.name}.html`),
        unlisted(frameDocument(sources.get(sourceBoard), board.name, closure, undefined, shared, board.props, sourceBoard)),
      )
    }
  }
  for (const name of names) {
    if (written.has(name)) continue
    written.add(name)
    const closure = readClosure(sources, name)
    for (const importName of closure.missing) missing.push(`${name} imports missing ${importName}`)
    writeFileSync(join(out, 'b', `${name}.html`), unlisted(frameDocument(sources.get(name), name, closure, undefined, shared)))
  }

  copyShared(design, join(out, 'b', 'shared'))
  cpSync(runtimeDir, join(out, 'runtime'), { recursive: true })
  copyFileSync(join(ASSETS, 'preview.css'), join(out, 'preview.css'))
  copyFileSync(join(ASSETS, 'preview.js'), join(out, 'preview.js'))

  writeFileSync(join(out, 'data.js'), `window.__IRSIM_PREVIEW__ = ${jsonForScript(data)};\n`)
  writeFileSync(join(out, 'index.html'), indexHtml(title))
  // Read by Cloudflare Workers static assets and Pages; other hosts serve it as a plain file.
  writeFileSync(join(out, '_headers'), '/*\n  X-Robots-Tag: noindex, nofollow\n')

  const pageIds = new Map()
  for (const page of data.pages) for (const { name } of page.boards) if (!pageIds.has(name)) pageIds.set(name, page.id)
  const changes = base === undefined
    ? undefined
    : writeChanges({ design, out, base, sources, pageOf: (name) => pageIds.get(name) ?? null })

  return {
    outDir: out,
    pages: data.pages.length,
    boards: names.length,
    frames: names.length,
    missing: [...new Set(missing)],
    ...(changes ? { changes } : {}),
  }
}

const indexHtml = (title) => `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="irsim">
${NOINDEX}
<link rel="icon" href="${FAVICON}">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="preview.css">
</head>
<body>
<div class="pv-app" id="pv-app">
<aside class="pv-sidebar" id="pv-sidebar"></aside>
<main class="pv-main" id="pv-main"></main>
</div>
<div class="pv-backdrop" id="pv-backdrop"></div>
<script src="data.js"></script>
<script src="preview.js"></script>
</body>
</html>
`
