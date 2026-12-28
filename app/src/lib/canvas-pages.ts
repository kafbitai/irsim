import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { boardFileName } from './board-file.mjs'
import type { SectionLayout } from './canvas-layout'
import { linksOfUnplaced } from './canvas-file'
import { isPlaced, layoutPage } from './layout-engine.mjs'
import { designDir, projectRoot } from './design-dir'
import { type FileProblem, jsonProblem } from './json-problem'
import type { Device, DeviceTurn } from './device-frame'
import { readBoardMeta } from './lint-design.mjs'
import { lucideNames } from './lucide-names'
import { usableSection } from './section-rules.mjs'

export type CanvasBoard = {
  name: string
  /** Source board file name when this frame renders another board with custom props. */
  board?: string
  /** Prop overrides passed to the board component when rendering this frame. */
  props?: Record<string, unknown>
  title: string
  x: number
  y: number
  width: number
  height: number
  /** Set by hand to override the guess from the board source. */
  interactive?: boolean
  /** `"fill"`: a web page, which fills the window in full screen play. */
  expand?: string
  /** The device id or `"none"` to override the device frame guess. */
  device?: Device
  /** `"landscape"` when turned sideways. */
  turn?: DeviceTurn
  /** Default vertical scroll offset in px (whole number >= 0; 0 or omitted means the top). */
  scroll?: number
  /** The id of a section of the same page. */
  section?: string
  /** The group an arrange puts the board in, in place of the one its name gives. */
  cluster?: string
  /** The base board this board is a variant of. */
  variantOf?: string
  variantLabel?: string
  /** The render hash of the base when the variant was copied. */
  baseHash?: string
  /** Written by the canvas when a person moves the board. */
  placed?: 'hand'
}
export type CanvasSection = {
  id: string
  title: string
  variantOf?: string
  baseSection?: string
  parent?: string
  color?: 'gray' | 'blue' | 'green' | 'amber' | 'purple' | 'red'
  /** A stored area; a section without one fits its boards. */
  x?: number
  y?: number
  width?: number
  height?: number
  layout?: SectionLayout
}
export type CanvasPage = {
  id: string
  title: string
  icon?: string
  sections?: CanvasSection[]
  boards: CanvasBoard[]
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const metaOf = async (dir: string, file: string): Promise<{ title: string; width: number; height: number } | null> => {
  try {
    return readBoardMeta(await readFile(join(dir, file), 'utf8'))
  } catch {
    return null
  }
}

const normalizeSection = (raw: unknown): CanvasSection | null => {
  if (!isObject(raw) || typeof raw.id !== 'string') return null
  const title = typeof raw.title === 'string' && raw.title.trim() !== '' ? raw.title : raw.id
  return usableSection({ ...(raw as CanvasSection), title })
}

const normalizePage = async (dir: string, raw: unknown): Promise<CanvasPage | null> => {
  if (!isObject(raw)) return null
  const rawBoards = Array.isArray(raw.boards) ? raw.boards : []
  const resolved: { board: Record<string, unknown>; name: string; meta: Awaited<ReturnType<typeof metaOf>> }[] = []
  for (const entry of rawBoards) {
    if (!isObject(entry) || typeof entry.name !== 'string') continue
    const sourceName = typeof entry.board === 'string' && entry.board !== '' ? entry.board : entry.name
    const file = boardFileName(dir, sourceName)
    if (file === null) continue
    const complete =
      typeof entry.title === 'string' &&
      entry.title.trim() !== '' &&
      isNumber(entry.width) &&
      isNumber(entry.height) &&
      isNumber(entry.x) &&
      isNumber(entry.y)
    resolved.push({ board: entry, name: entry.name, meta: complete ? null : await metaOf(dir, file) })
  }
  const sized = resolved.map(({ board, name, meta }) => {
    const title =
      typeof board.title === 'string' && board.title.trim() !== '' ? board.title : meta?.title || name
    const width = isNumber(board.width) ? board.width : meta?.width ?? 1440
    const height = isNumber(board.height) ? board.height : meta?.height ?? 900
    return { ...board, name, title, width, height } as CanvasBoard & { x?: number; y?: number }
  })
  const sections = Array.isArray(raw.sections)
    ? raw.sections.map(normalizeSection).filter((section): section is CanvasSection => section !== null)
    : []
  if (sized.every(isPlaced)) return { ...(raw as CanvasPage), ...(raw.sections === undefined ? {} : { sections }), boards: sized as CanvasBoard[] }
  const id = String(raw.id)
  const before = { id, sections, boards: sized.filter(isPlaced) }
  const page = { id, sections, boards: sized }
  const laid = layoutPage(before, page, await linksOfUnplaced({ pages: [page] }))
  const boards = laid.boards as CanvasBoard[]
  return { ...(raw as CanvasPage), ...(raw.sections === undefined ? {} : { sections: laid.sections }), boards }
}

/** `canvas.json` is not valid JSON, so there are no pages to show. */
class CanvasFileError extends Error {
  constructor(readonly problem: FileProblem) {
    super(`${problem.file} is not valid JSON: line ${problem.line}, column ${problem.column}`)
  }
}

const parseCanvas = (file: string, text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch (error) {
    const problem = jsonProblem(text)
    if (!problem) throw error
    throw new CanvasFileError({ file: relative(projectRoot(), file), ...problem })
  }
}

/** Answers with the place of the error in `canvas.json`. Any other failure is not handled here. */
export const withCanvasProblem = async (answer: () => Promise<Response>): Promise<Response> => {
  try {
    return await answer()
  } catch (error) {
    if (!(error instanceof CanvasFileError)) throw error
    return Response.json({ error: error.message, problem: error.problem }, { status: 500 })
  }
}

/**
 * The pages of `canvas.json`, or `[]` when the file does not exist yet. The file on disk stays as
 * written: boards without a file are dropped, and a missing title, size or position is filled from
 * the board source so a hand written file does not break the canvas.
 */
export const readCanvasPages = async (): Promise<CanvasPage[]> => {
  const dir = designDir()
  const file = join(dir, 'canvas.json')
  if (!existsSync(file)) return []
  const canvas = parseCanvas(file, await readFile(file, 'utf8')) as { pages?: unknown }
  if (!Array.isArray(canvas?.pages)) return []
  const pages: CanvasPage[] = []
  for (const raw of canvas.pages) {
    const page = await normalizePage(dir, raw)
    if (page) pages.push(page)
  }
  return pages
}

const knownIcons = new Set(lucideNames)

export const isLucideIcon = (name: string): boolean => knownIcons.has(name)
