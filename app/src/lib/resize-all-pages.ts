import { arrangeCanvasPage } from './arrange-canvas'
import {
  applyEdit,
  type BoardEdit,
  type CanvasEdit,
  type CanvasFile,
  type SectionEntry,
} from './canvas-layout'
import {
  type ConvertBoardInput,
  type ConvertProjectSummary,
  buildConvertEdits,
  findTallDeviceBoards,
  findTallDeviceBoardsInProject,
} from './device-convert'
import type { Device, DeviceTurn } from './device-frame'

export type PageEditBatchItem = {
  page: string
  edit: CanvasEdit
}

export type ResizeAllPageResult = {
  pageId: string
  title: string
  resizedCount: number
  arrangedCount: number
  before: CanvasEdit
  after: CanvasEdit
}

export type ResizeAllResult = {
  totalPages: number
  resizedPages: number
  resizedBoards: number
  arrangedPages: number
  arrangedBoards: number
  phoneCount: number
  tabletCount: number
  pages: ResizeAllPageResult[]
  before: PageEditBatchItem[]
  after: PageEditBatchItem[]
}

type RawBoard = Record<string, unknown> & {
  name: string
  title?: string
  x?: number
  y?: number
  width?: number
  height?: number
  device?: Device
  turn?: DeviceTurn
  placed?: 'hand'
}

const toConvertBoard = (board: RawBoard): ConvertBoardInput | null => {
  if (typeof board.width !== 'number' || typeof board.height !== 'number') return null
  if (!Number.isFinite(board.width) || !Number.isFinite(board.height)) return null
  return {
    name: board.name,
    title: typeof board.title === 'string' ? board.title : undefined,
    width: board.width,
    height: board.height,
    deviceFlag: board.device,
    turn: board.turn,
  }
}

/**
 * Summarizes eligible tall phone and tablet boards across all pages of `canvas`
 * without mutating it.
 */
export function summarizeProjectResize(canvas: CanvasFile): ConvertProjectSummary {
  const pages = canvas.pages.map((page) => ({
    id: page.id,
    title: typeof page.title === 'string' && page.title.length > 0 ? page.title : page.id,
    boards: (page.boards as RawBoard[])
      .map(toConvertBoard)
      .filter((board): board is ConvertBoardInput => board !== null),
  }))
  return findTallDeviceBoardsInProject(pages)
}

const mergeBoardEdits = (
  first: readonly BoardEdit[] = [],
  second: readonly BoardEdit[] = [],
): BoardEdit[] => {
  const merged = new Map<string, BoardEdit>()
  for (const edit of first) merged.set(edit.name, { ...edit })
  for (const edit of second) merged.set(edit.name, { ...merged.get(edit.name), ...edit })
  return [...merged.values()]
}

const combineEdits = (first: CanvasEdit, second: CanvasEdit): CanvasEdit => {
  const boards = mergeBoardEdits(first.boards, second.boards)
  const sections = second.sections ?? first.sections
  return {
    ...(boards.length > 0 ? { boards } : {}),
    ...(sections ? { sections } : {}),
    existingOnly: true,
  }
}

/**
 * Resizes all eligible tall phone and tablet boards across all pages of `canvas`,
 * then runs the algorithmic auto layout (`arrangeCanvasPage`) on every page.
 * Returns the updated canvas plus reversible per-page `before` and `after` edit batches
 * so Undo and Redo restore all pages as one atomic action.
 */
export function resizeAndArrangeAllPages(
  canvas: CanvasFile,
  linksByPage: ReadonlyMap<string, [string, string][]> = new Map(),
): { canvas: CanvasFile; result: ResizeAllResult } | { error: string; status: 400 | 404 } {
  let current: CanvasFile = canvas
  const pageResults: ResizeAllPageResult[] = []
  const beforeBatch: PageEditBatchItem[] = []
  const afterBatch: PageEditBatchItem[] = []

  let resizedPages = 0
  let resizedBoards = 0
  let arrangedPages = 0
  let arrangedBoards = 0
  let phoneCount = 0
  let tabletCount = 0

  for (const originalPage of canvas.pages) {
    const pageId = originalPage.id
    const pageTitle =
      typeof originalPage.title === 'string' && originalPage.title.length > 0
        ? originalPage.title
        : pageId

    const rawBoards = originalPage.boards as RawBoard[]
    const convertInputs = rawBoards
      .map(toConvertBoard)
      .filter((board): board is ConvertBoardInput => board !== null)
    const candidates = findTallDeviceBoards(convertInputs)

    let pageBefore: CanvasEdit = {}
    let pageAfter: CanvasEdit = {}

    if (candidates.length > 0) {
      const byName = new Map(convertInputs.map((board) => [board.name, board]))
      const resizeEdits = buildConvertEdits(candidates, byName)
      const applied = applyEdit(current, pageId, { ...resizeEdits.after, existingOnly: true })
      if ('error' in applied) return applied
      current = applied.canvas
      pageBefore = combineEdits(pageBefore, resizeEdits.before)
      pageAfter = combineEdits(pageAfter, resizeEdits.after)
      resizedPages += 1
      resizedBoards += candidates.length
      for (const candidate of candidates) {
        if (candidate.device === 'tablet') tabletCount += 1
        else phoneCount += 1
      }
    }

    const links = linksByPage.get(pageId) ?? []
    const arrangedOut = arrangeCanvasPage(current, pageId, null, links)
    if ('error' in arrangedOut) return arrangedOut
    const { arranged } = arrangedOut
    if (arranged.moves.length > 0) {
      current = arrangedOut.canvas
      const arrangeBeforeBoards: BoardEdit[] = arranged.moves.map((move) => ({
        name: move.name,
        x: move.before.x,
        y: move.before.y,
        placed: move.before.placed === 'hand' ? 'hand' : null,
      }))
      const arrangeBefore: CanvasEdit = {
        boards: arrangeBeforeBoards,
        ...(arranged.sections.length > 0
          ? { sections: { set: arranged.sections as SectionEntry[] } }
          : {}),
        existingOnly: true,
      }
      const arrangeAfter: CanvasEdit = {
        ...arranged.after,
        existingOnly: true,
      }
      pageBefore = combineEdits(arrangeBefore, pageBefore)
      pageAfter = combineEdits(pageAfter, arrangeAfter)
      arrangedPages += 1
      arrangedBoards += arranged.moves.length
    }

    if (candidates.length > 0 || arranged.moves.length > 0) {
      pageResults.push({
        pageId,
        title: pageTitle,
        resizedCount: candidates.length,
        arrangedCount: arranged.moves.length,
        before: pageBefore,
        after: pageAfter,
      })
      beforeBatch.push({ page: pageId, edit: pageBefore })
      afterBatch.push({ page: pageId, edit: pageAfter })
    }
  }

  return {
    canvas: current,
    result: {
      totalPages: canvas.pages.length,
      resizedPages,
      resizedBoards,
      arrangedPages,
      arrangedBoards,
      phoneCount,
      tabletCount,
      pages: pageResults,
      before: beforeBatch,
      after: afterBatch,
    },
  }
}

/**
 * Applies a batch of per-page edits (such as the `before` or `after` snapshot from
 * `resizeAndArrangeAllPages`) atomically in a single pass.
 */
export function applyPageEdits(
  canvas: CanvasFile,
  edits: readonly PageEditBatchItem[],
): { canvas: CanvasFile; skipped: string[] } | { error: string; status: 400 | 404 } {
  let current = canvas
  const skipped: string[] = []
  for (const item of edits) {
    const applied = applyEdit(current, item.page, { ...item.edit, existingOnly: true })
    if ('error' in applied) {
      // If a page was deleted since the snapshot was taken, skip it rather than failing the whole undo.
      if (applied.status === 404 && item.edit.existingOnly) {
        skipped.push(item.page)
        continue
      }
      return applied
    }
    current = applied.canvas
    if (applied.skipped) skipped.push(...applied.skipped)
  }
  return { canvas: current, skipped }
}
