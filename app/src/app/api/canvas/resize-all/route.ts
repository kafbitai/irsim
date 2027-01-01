import { editCanvas, linksOfUnplaced, readCanvas } from '../../../../lib/canvas-file'
import type { CanvasEdit, CanvasFile } from '../../../../lib/canvas-layout'
import { DEVICE_ERROR, isDevice, isTurn } from '../../../../lib/device-frame'
import {
  applyPageEdits,
  type PageEditBatchItem,
  type ResizeAllResult,
  resizeAndArrangeAllPages,
  summarizeProjectResize,
} from '../../../../lib/resize-all-pages'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function validatePageEdit(edit: Record<string, unknown>): CanvasEdit | string {
  if (edit.boards !== undefined) {
    if (
      !Array.isArray(edit.boards) ||
      !edit.boards.every((item) => isRecord(item) && typeof item.name === 'string')
    ) {
      return 'boards must be a list of objects with a string name'
    }
    for (const item of edit.boards) {
      if (item.device !== undefined && item.device !== null && !isDevice(item.device)) {
        return `board device ${DEVICE_ERROR}`
      }
      if (item.turn !== undefined && item.turn !== null && !isTurn(item.turn)) {
        return 'board turn must be landscape or null'
      }
    }
  }
  if (edit.sections !== undefined && !isRecord(edit.sections)) {
    return 'sections must be an object'
  }
  return edit as CanvasEdit
}

/**
 * Returns the project-wide summary of eligible tall phone and tablet boards across all pages.
 */
export async function GET(): Promise<Response> {
  try {
    const canvas = await readCanvas()
    if (!canvas || !Array.isArray((canvas as Partial<CanvasFile>).pages)) {
      return Response.json({ error: 'canvas.json not found' }, { status: 404 })
    }
    return Response.json(summarizeProjectResize(canvas as CanvasFile))
  } catch (failure) {
    return Response.json({ error: String((failure as Error)?.message ?? failure) }, { status: 500 })
  }
}

/**
 * Resizes all eligible tall phone and tablet boards across all pages and runs algorithmic
 * auto layout across every page under one lock. Returns the summary and reversible per-page
 * `before` / `after` edit batches so Undo and Redo restore all pages atomically.
 */
export async function POST(): Promise<Response> {
  let result: ResizeAllResult | null = null
  try {
    const failure = await editCanvas(async (canvas) => {
      const linksByPage = new Map<string, [string, string][]>()
      for (const page of canvas.pages) {
        const unplaced = {
          ...page,
          boards: page.boards.map(({ x: _x, y: _y, ...board }) => board),
        }
        const links = await linksOfUnplaced({
          ...canvas,
          pages: [unplaced] as typeof canvas.pages,
        })
        if (links.length > 0) linksByPage.set(page.id, links)
      }
      const outcome = resizeAndArrangeAllPages(canvas, linksByPage)
      if ('error' in outcome) return outcome
      result = outcome.result
      return { canvas: outcome.canvas }
    }, true)
    if (failure) return Response.json({ error: failure.error }, { status: failure.status })
  } catch (failure) {
    return Response.json({ error: String((failure as Error)?.message ?? failure) }, { status: 500 })
  }
  return Response.json(result)
}

/**
 * Applies a batch of per-page edits atomically (used by Undo and Redo after Resize all).
 */
export async function PATCH(request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'body is not valid JSON' }, { status: 400 })
  }
  if (!isRecord(body) || !Array.isArray(body.pages)) {
    return Response.json({ error: 'pages must be a list of { page, edit } objects' }, { status: 400 })
  }
  const edits: PageEditBatchItem[] = []
  for (const item of body.pages) {
    if (!isRecord(item) || typeof item.page !== 'string' || !isRecord(item.edit)) {
      return Response.json({ error: 'each entry must have a string page and object edit' }, { status: 400 })
    }
    const valid = validatePageEdit(item.edit)
    if (typeof valid === 'string') {
      return Response.json({ error: valid }, { status: 400 })
    }
    edits.push({ page: item.page, edit: valid })
  }
  let skipped: string[] = []
  try {
    const failure = await editCanvas((canvas) => {
      const outcome = applyPageEdits(canvas, edits)
      if ('error' in outcome) return outcome
      skipped = outcome.skipped
      return { canvas: outcome.canvas }
    }, true)
    if (failure) return Response.json({ error: failure.error }, { status: failure.status })
  } catch (failure) {
    return Response.json({ error: String((failure as Error)?.message ?? failure) }, { status: 500 })
  }
  return Response.json({ ok: true, skipped })
}
