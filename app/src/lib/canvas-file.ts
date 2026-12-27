import { existsSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { boardFileName } from './board-file.mjs'
import { type CanvasFile, syncFromDisk } from './canvas-layout'
import { designDir, projectRoot } from './design-dir'
import { isPlaced, linksIn, needsLinks } from './layout-engine.mjs'
import { committedBefore, sectionRecordFile, writeSectionRecord } from './section-record.mjs'
import { readBoardMeta } from './lint-design.mjs'
import { emit } from './events'
import { forgetReplaced, keepPlacements, recordEdit } from './person-edits'

export type EditFailure = { error: string; status: 400 | 404 | 500 }
export type EditResult = { canvas: CanvasFile } | EditFailure

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isStringMap = (value: unknown): boolean =>
  isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string')

const isNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value)

const isOptionalString = (value: unknown): boolean => value === undefined || typeof value === 'string'

const isOptionalRecord = (value: unknown): boolean => value === undefined || isRecord(value)

const isBoard = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value.name === 'string' &&
  typeof value.title === 'string' &&
  isNumber(value.x) &&
  isNumber(value.y) &&
  isNumber(value.width) &&
  isNumber(value.height) &&
  isOptionalString(value.board) &&
  isOptionalRecord(value.props) &&
  isOptionalString(value.section) &&
  isOptionalString(value.cluster) &&
  isOptionalString(value.variantOf) &&
  isOptionalString(value.variantLabel) &&
  isOptionalString(value.baseHash)

const isSection = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.title === 'string' &&
  isOptionalString(value.variantOf)

const hasSections = (value: Record<string, unknown>): boolean => {
  if (value.sections === undefined) return true
  if (!Array.isArray(value.sections) || !value.sections.every(isSection)) return false
  const ids = (value.sections as { id: string }[]).map((entry) => entry.id)
  return new Set(ids).size === ids.length
}

const isPage = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.title === 'string' &&
  isOptionalString(value.icon) &&
  hasSections(value) &&
  Array.isArray(value.boards) &&
  value.boards.every(isBoard)

export const invalid = (body: unknown): string | null => {
  if (!isRecord(body)) return 'body must be an object'
  if (body.version !== 1) return 'version must be 1'
  if (!Array.isArray(body.pages) || !body.pages.every(isPage)) return 'pages is malformed'
  const overrides = body.overrides
  if (
    !isRecord(overrides) ||
    !isStringMap(overrides.colors) ||
    !isStringMap(overrides.radius) ||
    !isStringMap(overrides.type)
  ) {
    return 'overrides must hold colors, radius and type string maps'
  }
  if (!isStringMap(body.bindings)) return 'bindings must be a string map'
  return null
}

const canvasFile = (): string => join(designDir(), 'canvas.json')

const sourceOfEntry = (board: Record<string, unknown>): string =>
  typeof board.board === 'string' && board.board !== '' ? board.board : String(board.name)

/** Fills a missing title, width and height from the board files, so a board an agent listed by name only can be laid out. */
export const completed = async (canvas: unknown): Promise<unknown> => {
  if (!isRecord(canvas) || !Array.isArray(canvas.pages)) return canvas
  const fill = async (board: unknown): Promise<unknown> => {
    if (!isRecord(board) || typeof board.name !== 'string') return board
    if (typeof board.title === 'string' && isNumber(board.width) && isNumber(board.height)) return board
    const file = boardFileName(designDir(), sourceOfEntry(board))
    if (file === null) return board
    const meta = readBoardMeta(await readFile(join(designDir(), file), 'utf8'))
    return { title: meta.title, width: meta.width, height: meta.height, ...board }
  }
  const pages = await Promise.all(
    canvas.pages.map(async (page) =>
      isRecord(page) && Array.isArray(page.boards) ? { ...page, boards: await Promise.all(page.boards.map(fill)) } : page,
    ),
  )
  return { ...canvas, pages }
}

/** `invalid` for a canvas that may hold boards without x and y, which the layout then places. */
export const unreadable = (canvas: unknown): string | null => {
  if (!isRecord(canvas) || !Array.isArray(canvas.pages)) return invalid(canvas)
  const pages = canvas.pages.map((page) =>
    isRecord(page) && Array.isArray(page.boards)
      ? {
          ...page,
          boards: page.boards.map((board) =>
            isRecord(board) && board.x === undefined && board.y === undefined ? { ...board, x: 0, y: 0 } : board,
          ),
        }
      : page,
  )
  return invalid({ ...canvas, pages })
}

/** The parsed `canvas.json`, or `null` when the file does not exist yet. */
export const readCanvas = async (): Promise<unknown | null> => {
  const file = canvasFile()
  if (!existsSync(file)) return null
  return JSON.parse(await readFile(file, 'utf8'))
}

type SnapshotHolder = { __irsimCanvasSnapshot?: CanvasFile | null }

/** The last canvas this process read or wrote, or `null` before the first one. */
export const canvasSnapshot = (): CanvasFile | null =>
  (globalThis as unknown as SnapshotHolder).__irsimCanvasSnapshot ?? null

/** Sets the last canvas this process read or wrote. */
export const setCanvasSnapshot = (canvas: CanvasFile): void => {
  ;(globalThis as unknown as SnapshotHolder).__irsimCanvasSnapshot = canvas
  forgetReplaced(canvas)
}

/** Records the sections of `canvas` for the next `irsim build`. */
export const recordSections = (canvas: CanvasFile): void => {
  const override = process.env.IRSIM_DATA_DIR || process.env.CANVAS_DATA_DIR
  writeSectionRecord(sectionRecordFile(projectRoot(), designDir(), override), designDir(), canvas)
}

export const writeCanvas = async (canvas: unknown): Promise<void> => {
  setCanvasSnapshot(canvas as CanvasFile)
  const file = canvasFile()
  const temp = `${file}.${process.pid}.tmp`
  await writeFile(temp, `${JSON.stringify(canvas, null, 2)}\n`)
  await rename(temp, file)
  recordSections(canvas as CanvasFile)
  emit({ event: 'canvas', data: {} })
}

type Lock = { queue: Promise<unknown> }

/** One lock per server process, kept on globalThis so every route module shares it in dev. */
const lock = (): Lock => {
  const holder = globalThis as unknown as { __irsimCanvasLock?: Lock }
  holder.__irsimCanvasLock ??= { queue: Promise.resolve() }
  return holder.__irsimCanvasLock
}

export const locked = <T>(task: () => Promise<T>): Promise<T> => {
  const state = lock()
  const run = state.queue.then(task, task)
  state.queue = run.catch(() => undefined)
  return run
}

/** `canvas` without the boards that have no x and y: what stood there before, when no snapshot says so. */
export const placedOnly = (canvas: CanvasFile): CanvasFile => ({
  ...canvas,
  pages: canvas.pages.map((page) => ({ ...page, boards: page.boards.filter(isPlaced) })),
})

/** The links between the boards of every page of `next` that `needsLinks` names, compared to `previous`, for a flow layout. */
export const linksOfUnplaced = async (next: CanvasFile, previous: CanvasFile = placedOnly(next)): Promise<[string, string][]> => {
  const links: [string, string][] = []
  for (const page of next.pages) {
    if (!needsLinks(previous.pages.find((entry) => entry.id === page.id), page)) continue
    const sourceOf = (board: CanvasFile['pages'][number]['boards'][number]) =>
      typeof board.board === 'string' && board.board !== '' ? board.board : board.name
    const names = new Map(page.boards.map((board) => [sourceOf(board), board.name]))
    for (const board of page.boards) {
      const file = boardFileName(designDir(), sourceOf(board))
      if (file === null) continue
      for (const target of linksIn(await readFile(join(designDir(), file), 'utf8'))) {
        const name = names.get(target)
        if (name) links.push([board.name, name])
      }
    }
  }
  return links
}

/** `syncFromDisk` with the board links, for a `next` read from disk. What git wrote since `previous` keeps its committed positions. */
export const syncDisk = async (previous: CanvasFile, next: CanvasFile): Promise<CanvasFile | null> => {
  const laid = async (before: CanvasFile) => syncFromDisk(before, next, await linksOfUnplaced(next, before))
  const synced = await laid(previous)
  if (!synced) return null
  const before = committedBefore(designDir(), previous, next)
  return before === previous ? synced : laid(before)
}

/** Reads, edits, validates and writes `canvas.json` under the lock, so two writers cannot lose each other's edit. `arranged` marks the edit as an arrange. */
export const editCanvas = (
  apply: (canvas: CanvasFile) => EditResult | Promise<EditResult>,
  arranged = false,
): Promise<EditFailure | null> =>
  locked(async () => {
    const written = await completed(await readCanvas())
    if (written === null) return { error: 'canvas.json not found', status: 404 }
    if (unreadable(written)) return { error: `canvas.json is invalid: ${unreadable(written)}`, status: 500 }
    const snapshot = canvasSnapshot()
    const kept = snapshot ? await keepPlacements(snapshot, written as CanvasFile) : null
    const current = kept?.canvas ?? written
    const previous = snapshot ?? placedOnly(current as CanvasFile)
    const synced = snapshot || invalid(current) ? await syncDisk(previous, current as CanvasFile) : null
    const base = synced ?? (current as CanvasFile)
    const stored = invalid(base)
    if (stored) return { error: `canvas.json is invalid: ${stored}`, status: 500 }
    const result = await apply(base)
    if ('error' in result) return result
    // `current` differs from the file when `keepPlacements` put back what a stale write lost, and then it has to be written.
    if (result.canvas === written) return null
    const problem = invalid(result.canvas)
    if (problem) return { error: problem, status: 400 }
    forgetReplaced(base)
    recordEdit(base, result.canvas, arranged)
    await writeCanvas(result.canvas)
    kept?.report(result.canvas)
    return null
  })
