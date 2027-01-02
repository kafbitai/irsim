import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { boardFileName, boardFileNameIn, hasLegacyForm, keepsScriptTag, listBoards, listBoardsIn, textOfFile } from './board-file.mjs'
import { clusterProblem } from './clusters.mjs'
import { lintDesignRules, lintDesignRulesFromFiles, resolveDesignRules, resolveDesignRulesFromFiles, splitBoard } from './design-rules.mjs'
import { DEVICE_ERROR, deviceBodyOf, deviceOf, isDevice, isTurn } from './device-frame.mjs'
import { lintBoardLinks } from './link-rules.mjs'
import { areaProblem, colorProblem, layoutProblems, parentProblem } from './section-rules.mjs'

const NAME = /^[A-Za-z][A-Za-z0-9]*$/
const ICON = /^[a-z0-9]+(-[a-z0-9]+)*$/
const MIN_WIDTH = 240
const MIN_HEIGHT = 160
const DEFAULT_SIZE = { width: 1440, height: 900 }
const FIX_BUILD = 'run irsim build'
const KEPT_SCRIPT_FIX = 'irsim lint --fix rewrites only type="text/x-dc" data-dc-script: write type="text/x-board" in this <script> by hand, then approve the board again'
const IMPORT_ATTRIBUTES = /^(name$|hint-size$|hint-placeholder-)/
const attributeOf = (key) => key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)

const NAMED = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' }

const decode = (text) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(quot|apos|lt|gt|amp));/gi, (match, dec, hex, named) => {
    if (named) return NAMED[named.toLowerCase()]
    try {
      return String.fromCodePoint(dec !== undefined ? Number(dec) : parseInt(hex, 16))
    } catch {
      return match
    }
  })

const SCRIPT_TAG = /<script\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g

/** The raw `data-props` of the `text/x-board` or `text/x-dc` script, or `undefined` when there is none or it has no data-props. */
const dataProps = (source) => {
  for (const tag of source.matchAll(SCRIPT_TAG)) {
    if (!/(?:^|\s)type=(?:"text\/x-board"|'text\/x-board'|"text\/x-dc"|'text\/x-dc')/.test(tag[1])) continue
    const attribute = /\bdata-props=(?:'([^']*)'|"([^"]*)")/.exec(tag[1])
    return attribute?.[1] ?? attribute?.[2]
  }
  return undefined
}

/** The title and preview size of a board source. Throws when the `data-props` JSON does not parse. */
export const readBoardMeta = (source) => {
  const title = decode(/<title>([^<]*)<\/title>/.exec(source)?.[1] ?? '').trim()
  const raw = dataProps(source)
  const props = raw ? JSON.parse(decode(raw)) : {}
  return {
    title,
    width: props.$preview?.width ?? DEFAULT_SIZE.width,
    height: props.$preview?.height ?? DEFAULT_SIZE.height,
  }
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value) => typeof value === 'string' && value.trim() !== ''
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)

const isStringMap = (value) => isObject(value) && Object.values(value).every((one) => typeof one === 'string')

const OVERRIDES_FIX = 'set "overrides": {"colors": {}, "radius": {}, "type": {}}'
const BINDINGS_FIX = 'set "bindings": {}'

/** The shared area of two rects, or 0 on an axis where they do not overlap. */
const overlapOn = (a, b, start, extent) =>
  Math.max(0, Math.min(a[start] + a[extent], b[start] + b[extent]) - Math.max(a[start], b[start]))

/**
 * Warns for every pair of boards of a page whose rects share area. The board under the pair cannot be
 * seen or approved, but a person can drop a frame on top of another and the canvas leaves it there,
 * so this is a hint to tidy the page and not a broken folder. Frames close but clear of each other are
 * fine: a page groups related boards with small gaps on purpose.
 */
const lintFrameOverlaps = (file, rects, add) => {
  rects.forEach((first, i) => {
    rects.slice(i + 1).forEach((second) => {
      const width = overlapOn(first, second, 'x', 'width')
      const height = overlapOn(first, second, 'y', 'height')
      if (width === 0 || height === 0) return
      add(
        'warning',
        file,
        second.spot,
        'board-overlap',
        `boards ${first.name} and ${second.name} cover ${Math.round(width)}x${Math.round(height)} px of each other`,
        "use the page's Arrange, or move one of them, so both frames are visible",
      )
    })
  })
}

const lintDeviceHeight = (resolved, canvas, add) => {
  const level = resolved.checks['device-height']?.level ?? 'warning'
  if (level === 'off') return
  const exceptions = resolved.exceptions.filter((ex) => ex.check === 'device-height')
  const isSuppressed = (name, message) =>
    exceptions.some((ex) => {
      if (typeof ex.board === 'string' && ex.board !== '' && ex.board !== '*') {
        if (ex.board !== name && ex.board !== `${name}.html`) return false
      }
      if (typeof ex.match === 'string' && ex.match !== '') {
        if (!message.toLowerCase().includes(ex.match.toLowerCase())) return false
      }
      return true
    })
  if (!isObject(canvas) || !Array.isArray(canvas.pages)) return
  canvas.pages.forEach((page, p) => {
    if (!isObject(page) || !Array.isArray(page.boards)) return
    page.boards.forEach((board, b) => {
      if (!isObject(board) || !isText(board.name)) return
      if (board.device === 'none') return
      if (!isNumber(board.width) || !isNumber(board.height) || board.width <= 0 || board.height <= 0) return
      const device = deviceOf(board.device, board.width, board.height)
      if (device === 'none') return
      const body = deviceBodyOf(device, board.width, board.height, board.turn)
      if (!body || body.spec.deck) return
      const maxHeight = body.turned ? body.spec.width : body.spec.height
      if (board.height <= maxHeight) return
      const message = `${board.name} is ${Math.round(board.height)} px tall, taller than its ${device} height (${maxHeight} px)`
      if (isSuppressed(board.name, message)) return
      add(
        level,
        'canvas.json',
        `pages[${p}].boards[${b}].height`,
        'device-height',
        message,
        `set height to ${maxHeight} or less and scroll inside the board, or set "device": "none" if it is a part`,
      )
    })
  })
}

/** Checks canvas.json and adds the name of every frame it lists to `frames`. */
const lintCanvas = (ctx, boards, frames, add) => {
  const file = 'canvas.json'
  if (!ctx.hasFile(file)) {
    if (boards.length > 0) {
      add('warning', file, '', 'canvas-json-missing', 'canvas.json does not exist but boards do', 'run irsim build')
    }
    return
  }
  let canvas
  try {
    canvas = JSON.parse(ctx.readText(file))
  } catch (error) {
    add(
      'error',
      file,
      '',
      'canvas-json-invalid',
      `canvas.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      'fix the JSON syntax, or delete canvas.json and run irsim build',
    )
    return
  }
  if (!isObject(canvas)) {
    add('error', file, '', 'canvas-json-invalid', 'canvas.json must hold a JSON object', 'write {"version":1,"pages":[]} or run irsim build')
    return
  }
  if (canvas.version !== 1) {
    add('warning', file, 'version', 'canvas-version', `version is ${JSON.stringify(canvas.version)}, expected 1`, 'set "version": 1')
  }
  if (
    !isObject(canvas.overrides) ||
    !isStringMap(canvas.overrides.colors) ||
    !isStringMap(canvas.overrides.radius) ||
    !isStringMap(canvas.overrides.type)
  ) {
    add(
      'error',
      file,
      'overrides',
      'canvas-overrides',
      'overrides must hold colors, radius and type string maps',
      canvas.overrides === undefined ? FIX_BUILD : OVERRIDES_FIX,
    )
  }
  if (!isStringMap(canvas.bindings)) {
    add('error', file, 'bindings', 'canvas-bindings', 'bindings must be a string map', canvas.bindings === undefined ? FIX_BUILD : BINDINGS_FIX)
  }
  if (!Array.isArray(canvas.pages)) {
    add('error', file, 'pages', 'canvas-json-invalid', 'pages must be an array', 'set "pages" to an array of pages')
    return
  }
  const pageIds = new Set()
  const listed = new Map()
  const referenced = new Set()
  canvas.pages.forEach((page, p) => {
    const at = `pages[${p}]`
    if (!isObject(page)) {
      add('error', file, at, 'canvas-json-invalid', 'a page must be a JSON object', 'replace it with {"id","title","boards"}')
      return
    }
    if (typeof page.id !== 'string' || page.id === '') {
      add('error', file, `${at}.id`, 'page-id-duplicate', 'page id must be a non-empty string', 'give the page a unique id')
    } else if (pageIds.has(page.id)) {
      add('error', file, `${at}.id`, 'page-id-duplicate', `page id "${page.id}" is used twice`, 'give every page its own id')
    } else pageIds.add(page.id)
    if (!isText(page.title)) {
      add('error', file, `${at}.title`, 'page-title', 'page title must be a non-empty string', 'set a title text')
    }
    if (page.icon !== undefined && !(typeof page.icon === 'string' && ICON.test(page.icon))) {
      add('warning', file, `${at}.icon`, 'page-icon', 'page icon must be a Lucide icon name in kebab-case', 'use a name such as "layout-dashboard" or remove icon')
    }
    if (!Array.isArray(page.boards)) {
      add('error', file, `${at}.boards`, 'page-boards', 'boards must be an array', 'set "boards": [] or list the boards of the page')
    }
    const sectionIds = lintSections(file, at, page.sections, add)
    const boardList = Array.isArray(page.boards) ? page.boards : []
    const rects = []
    boardList.forEach((board, b) => {
      const spot = `${at}.boards[${b}]`
      if (!isObject(board)) {
        add('error', file, spot, 'board-name', 'a board must be a JSON object', 'replace it with {"name","title","x","y","width","height"}')
        return
      }
      const name = board.name
      const source = board.board
      if (source !== undefined) {
        if (typeof source !== 'string' || !NAME.test(source)) {
          add('error', file, `${spot}.board`, 'board-source', `board source ${JSON.stringify(source)} must match ${NAME.source}`, 'set "board" to an existing board name')
        } else {
          referenced.add(source)
          if (ctx.boardFile(source) === null) {
            add('error', file, `${spot}.board`, 'board-file-missing', `board ${source} has no ${source}.html file`, `create ${source}.html or fix "board" in canvas.json`)
          }
        }
      }
      if (board.props !== undefined && !isObject(board.props)) {
        add('error', file, `${spot}.props`, 'board-props', 'props must be a JSON object', 'set "props" to an object of prop values or remove it')
      }
      if (typeof name !== 'string' || !NAME.test(name)) {
        add('error', file, `${spot}.name`, 'board-name', `board name ${JSON.stringify(name)} must match ${NAME.source}`, 'use letters and digits, starting with a letter')
      } else {
        referenced.add(name)
        if (source === undefined && ctx.boardFile(name) === null) {
          add('error', file, `${spot}.name`, 'board-file-missing', `board ${name} has no ${name}.html file`, `create ${name}.html or remove the board from canvas.json`)
        }
        if (listed.has(name)) {
          add('error', file, `${spot}.name`, 'board-duplicate', `board ${name} is also listed at ${listed.get(name)}`, 'list each board once')
        } else listed.set(name, spot)
        frames.add(name)
      }
      if (!isText(board.title)) {
        add('error', file, `${spot}.title`, 'board-title', 'board title must be a non-empty string', FIX_BUILD)
      }
      for (const key of ['x', 'y', 'width', 'height']) {
        if (!isNumber(board[key])) {
          add('error', file, `${spot}.${key}`, 'board-rect', `${key} must be a finite number`, FIX_BUILD)
        } else if ((key === 'width' || key === 'height') && board[key] <= 0) {
          add('error', file, `${spot}.${key}`, 'board-rect', `${key} must be greater than 0`, FIX_BUILD)
        } else if (key === 'width' && board[key] < MIN_WIDTH) {
          add('warning', file, `${spot}.${key}`, 'board-rect', `width is under ${MIN_WIDTH}, the smallest size a resize on the canvas allows`, `set width to ${MIN_WIDTH} or more unless the board is a small part`)
        } else if (key === 'height' && board[key] < MIN_HEIGHT) {
          add('warning', file, `${spot}.${key}`, 'board-rect', `height is under ${MIN_HEIGHT}, the smallest size a resize on the canvas allows`, `set height to ${MIN_HEIGHT} or more unless the board is a small part`)
        }
      }
      if (board.device !== undefined && !isDevice(board.device)) {
        add('error', file, `${spot}.device`, 'board-device', `device ${DEVICE_ERROR}`, 'set a known device id or remove the device field')
      }
      if (board.turn !== undefined && !isTurn(board.turn)) {
        add('error', file, `${spot}.turn`, 'board-turn', 'turn must be "landscape" when set', 'set turn to "landscape" or remove the turn field')
      }
      if (board.scroll !== undefined && (!isNumber(board.scroll) || board.scroll < 0)) {
        add('error', file, `${spot}.scroll`, 'board-scroll', 'scroll must be a non-negative number', 'set scroll to 0 or a positive number of pixels, or remove the scroll field')
      }
      if (board.section !== undefined && !sectionIds.has(board.section)) {
        add('error', file, `${spot}.section`, 'section-missing', `section ${JSON.stringify(board.section)} is not in the sections of page ${page.id}`, 'add the section to the page or remove the board section')
      }
      const cluster = clusterProblem(board)
      if (cluster) add('error', file, `${spot}.${cluster.key}`, cluster.rule, cluster.message, cluster.fix)
      // An incomplete rect is already a board-rect error; comparing it would add a second, wrong one.
      if (['x', 'y', 'width', 'height'].every((key) => isNumber(board[key])) && board.width > 0 && board.height > 0) {
        rects.push({ name: isText(name) ? name : spot, x: board.x, y: board.y, width: board.width, height: board.height, spot })
      }
    })
    lintFrameOverlaps(file, rects, add)
  })
  lintDeviceHeight(ctx.resolvedRules, canvas, add)
  for (const board of boards) {
    if (!referenced.has(board.name)) {
      add('warning', board.file, '', 'board-unlisted', `${board.file} is not listed on any page of canvas.json`, 'run irsim build')
    }
  }
}

const lintSections = (file, at, sections, add) => {
  const ids = new Set()
  if (sections === undefined) return ids
  if (!Array.isArray(sections)) {
    add('error', file, `${at}.sections`, 'section-id-duplicate', 'sections must be an array', 'set sections to an array or remove it')
    return ids
  }
  const byId = new Map()
  sections.forEach((section, s) => {
    const spot = `${at}.sections[${s}]`
    if (!isObject(section)) {
      add('error', file, spot, 'section-title', 'a section must be a JSON object', 'replace it with {"id","title"}')
      return
    }
    if (typeof section.id !== 'string' || section.id === '') {
      add('error', file, `${spot}.id`, 'section-id-duplicate', 'section id must be a non-empty string', 'give the section a unique id')
    } else if (ids.has(section.id)) {
      add('error', file, `${spot}.id`, 'section-id-duplicate', `section id "${section.id}" is used twice on the page`, 'give every section its own id')
    } else {
      ids.add(section.id)
      byId.set(section.id, section)
    }
    if (!isText(section.title)) {
      add('error', file, `${spot}.title`, 'section-title', 'section title must be a non-empty string', 'set a title text')
    }
  })
  sections.forEach((section, s) => {
    if (!isObject(section) || !isText(section.id)) return
    const problems = [colorProblem(section), areaProblem(section), ...layoutProblems(section), parentProblem(section, byId)]
    for (const problem of problems) {
      if (!problem) continue
      const { key, rule, message, fix } = problem
      add('error', file, `${at}.sections[${s}]${key && `.${key}`}`, rule, message, fix)
    }
  })
  return ids
}

const boardLanguage = (designDir) => {
  let dir = resolve(designDir)
  for (;;) {
    const file = join(dir, '.irsim.json')
    if (existsSync(file)) {
      try {
        const value = JSON.parse(readFileSync(file, 'utf8'))?.boardLanguage
        return typeof value === 'string' ? value : null
      } catch {
        return null
      }
    }
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

const isDesignSystemSection = (sectionId, sectionsById) => {
  const seen = new Set()
  let cur = sectionId
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    const section = sectionsById.get(cur)
    if (!section) break
    if (/design[\s-]*system|components?/i.test(section.id) || /design[\s-]*system|components?/i.test(section.title ?? '')) {
      return true
    }
    cur = section.parent
  }
  return false
}

const lintWorstDataMissing = (ctx, boards, add) => {
  const level = ctx.resolvedRules.checks['worst-data-missing']?.level ?? 'note'
  if (level === 'off') return
  let canvas
  try {
    canvas = JSON.parse(ctx.readText('canvas.json'))
  } catch {
    return
  }
  if (!isObject(canvas) || !Array.isArray(canvas.pages)) return

  const hasWorstFrame = new Set()
  const placementByBoard = new Map()
  for (const page of canvas.pages) {
    if (!isObject(page)) continue
    const sectionsById = new Map()
    for (const section of Array.isArray(page.sections) ? page.sections : []) {
      if (isObject(section) && isText(section.id)) sectionsById.set(section.id, section)
    }
    for (const entry of Array.isArray(page.boards) ? page.boards : []) {
      if (!isObject(entry)) continue
      const base = isText(entry.board) ? entry.board : isText(entry.name) ? entry.name : null
      if (!base) continue
      if (isObject(entry.props) && entry.props.data === 'worst') hasWorstFrame.add(base)
      if (!entry.board && !placementByBoard.has(base)) {
        placementByBoard.set(base, {
          width: entry.width,
          height: entry.height,
          inSystem: isDesignSystemSection(entry.section, sectionsById),
        })
      }
    }
  }

  const missing = []
  for (const board of boards) {
    const { markup } = splitBoard(board.source)
    if (!/<sc-for\b/i.test(markup)) continue
    const preview = board.props?.$preview
    const placed = placementByBoard.get(board.name)
    const width = isNumber(preview?.width) ? preview.width : (isNumber(placed?.width) ? placed.width : DEFAULT_SIZE.width)
    const height = isNumber(preview?.height) ? preview.height : (isNumber(placed?.height) ? placed.height : DEFAULT_SIZE.height)
    if (width < 320 || height < 240) continue
    if (placed?.inSystem) continue
    const dataProp = board.props?.data
    if (isObject(dataProp) && dataProp.default === 'worst') continue
    if (hasWorstFrame.has(board.name)) continue
    missing.push(board.name)
  }

  if (missing.length === 0) return
  if (missing.length > 5) {
    add(
      level,
      'canvas.json',
      '',
      'worst-data-missing',
      `${missing.length} screens with sc-for have no "data": "worst" frame: ${missing.slice(0, 5).join(', ')} and ${missing.length - 5} more`,
      'add a data prop with demo, worst and empty options and a frame with "props": {"data": "worst"}',
    )
    return
  }
  for (const name of missing) {
    add(
      level,
      `${name}.html`,
      '',
      'worst-data-missing',
      `${name}.html has an sc-for list and no frame with "data": "worst"`,
      'add a data prop with demo, worst and empty options and a frame with "props": {"data": "worst"}',
    )
  }
}

const lintBoardFiles = (ctx, boards, frames, add) => {
  const language = ctx.language
  const names = new Set(boards.map((board) => board.name))
  const readable = []
  for (const board of boards) {
    const { file, name } = board
    let declared = {}
    if (board.legacy) {
      add('warning', file, '', 'board-legacy-name', `${file} uses the legacy .dc.html name`, 'irsim lint --fix renames it to .html')
    } else if (ctx.hasFile(`${name}.dc.html`)) {
      add('warning', file, '', 'board-both-forms', `${name}.html and ${name}.dc.html both exist, ${name}.html is used`, `delete ${name}.dc.html`)
    }
    let source
    try {
      source = ctx.readText(file)
    } catch (error) {
      add('error', file, '', 'board-script', `cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`, 'check the file permissions')
      continue
    }
    const title = decode(/<title>([^<]*)<\/title>/.exec(source)?.[1] ?? '').trim()
    if (title === '') {
      add('error', file, '', 'board-title-tag', `${file} has no non-empty <title>`, 'add <title>Board title</title> to the head')
    }
    if (!/<(?:x-dc|board)[\s>]/.test(source)) {
      add('error', file, '', 'board-template', `${file} has no <board> element`, 'wrap the board markup in <board>...</board>')
    }
    if (hasLegacyForm(source)) {
      add('warning', file, '', 'board-legacy-format', `${file} uses the legacy board format (dc-import, x-dc, text/x-dc, data-dc-script or DCLogic)`, keepsScriptTag(source) ? KEPT_SCRIPT_FIX : 'irsim lint --fix rewrites it')
    }
    const raw = dataProps(source)
    if (raw !== undefined) {
      try {
        const props = JSON.parse(decode(raw))
        if (isObject(props)) declared = props
        for (const key of isObject(props) ? Object.keys(props) : []) {
          if (key.startsWith('$') || !IMPORT_ATTRIBUTES.test(attributeOf(key))) continue
          add('error', file, '', 'board-prop-reserved', `prop "${key}" of ${file} is an attribute <import> reads itself, so the imported board never receives it`, `rename the prop, for example to custom${key[0].toUpperCase()}${key.slice(1)}`)
        }
        const preview = props?.$preview
        if (!isNumber(preview?.width) || !isNumber(preview?.height)) {
          add('warning', file, '', 'board-preview', `$preview.width or $preview.height is missing in ${file}, 1440x900 is used`, 'add "$preview":{"width":1440,"height":900} to data-props')
        }
      } catch (error) {
        add('error', file, '', 'board-script', `data-props of ${file} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`, 'fix the JSON in data-props')
      }
    }
    for (const match of source.matchAll(/<(?:dc-import|import)\b[^>]*\bname=["']([^"']*)["']/g)) {
      const target = match[1]
      if (!names.has(target) && ctx.boardFile(target) === null) {
        add('error', file, '', 'board-import-missing', `${file} imports ${target}, which has no board file`, `create ${target}.html or remove the import`)
      }
    }
    if (language === 'en') {
      const tag = /<html\b[^>]*>/i.exec(source)?.[0] ?? ''
      if (!/\blang=["']en["']/.test(tag) || !/\bdir=["']ltr["']/.test(tag)) {
        add('warning', file, '', 'board-root-lang', `the <html> tag of ${file} lacks lang="en" dir="ltr"`, 'write <html lang="en" dir="ltr">')
      }
    }
    readable.push({ name, file, source, props: declared })
  }
  ctx.lintRules(readable, add)
  lintWorstDataMissing(ctx, readable, add)
  lintBoardLinks(readable, new Set([...names, ...frames]), add)
}

const runLint = (ctx, boards) => {
  const problems = []
  const add = (severity, file, path, rule, message, fix) =>
    problems.push({ severity, file, path, rule, message, fix })
  const frames = new Set()
  lintCanvas(ctx, boards, frames, add)
  lintBoardFiles(ctx, boards, frames, add)
  problems.sort((a, b) =>
    a.file !== b.file ? (a.file < b.file ? -1 : 1) : a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  )
  return { ok: !problems.some((problem) => problem.severity === 'error'), problems }
}

/** Checks an in-memory file map and returns every problem found; `ok` is false when one is an error. */
export const lintDesignFromFiles = (files, options = {}) =>
  runLint(
    {
      hasFile: (name) => files.has(name),
      readText: (name) => textOfFile(files.get(name)),
      boardFile: (name) => boardFileNameIn(files, name),
      resolvedRules: resolveDesignRulesFromFiles(files),
      language: typeof options.boardLanguage === 'string' ? options.boardLanguage : null,
      lintRules: (readable, add) => lintDesignRulesFromFiles(files, readable, add),
    },
    listBoardsIn(files),
  )

/** Checks the design folder and returns every problem found; `ok` is false when one is an error. */
export const lintDesign = (designDir) =>
  runLint(
    {
      hasFile: (name) => existsSync(join(designDir, name)),
      readText: (name) => readFileSync(join(designDir, name), 'utf8'),
      boardFile: (name) => boardFileName(designDir, name),
      resolvedRules: resolveDesignRules(designDir),
      language: boardLanguage(designDir),
      lintRules: (readable, add) => lintDesignRules(designDir, readable, add),
    },
    listBoards(designDir),
  )
