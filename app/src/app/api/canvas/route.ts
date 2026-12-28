import { isLucideIcon } from '../../../lib/canvas-pages'
import type { ClearedBoard } from '../../../lib/canvas-layout'
import { DEVICE_ERROR, isDevice, isTurn } from '../../../lib/device-frame'
import { applyEdit, type CanvasEdit, type CanvasFile, editPage, placeBoard } from '../../../lib/canvas-layout'
import { canvasSnapshot, editCanvas, invalid, locked, readCanvas, writeCanvas } from '../../../lib/canvas-file'
import { keepPlacements } from '../../../lib/person-edits'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export async function GET(): Promise<Response> {
  const canvas = await readCanvas()
  if (canvas === null) return Response.json({ error: 'canvas.json not found' }, { status: 404 })
  return Response.json(canvas)
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'body is not valid JSON' }, { status: 400 })
  }
  const problem = invalid(body)
  if (problem) return Response.json({ error: problem }, { status: 400 })
  await locked(async () => {
    const current = canvasSnapshot()
    const kept = current ? await keepPlacements(current, body as CanvasFile, false) : null
    const canvas = kept?.canvas ?? (body as CanvasFile)
    await writeCanvas(canvas)
    kept?.report(canvas)
  })
  return Response.json({ ok: true })
}

const editOf = (body: Record<string, unknown>): CanvasEdit | string => {
  if (body.boards !== undefined) {
    if (!Array.isArray(body.boards) || !body.boards.every((item) => isRecord(item) && typeof item.name === 'string')) {
      return 'boards must be a list of objects with a string name'
    }
    for (const item of body.boards) {
      if (item.device !== undefined && item.device !== null && !isDevice(item.device)) {
        return `board device ${DEVICE_ERROR}`
      }
      if (item.turn !== undefined && item.turn !== null && !isTurn(item.turn)) {
        return 'board turn must be landscape or null'
      }
      if (
        item.scroll !== undefined &&
        item.scroll !== null &&
        (typeof item.scroll !== 'number' || !Number.isFinite(item.scroll) || item.scroll < 0)
      ) {
        return 'board scroll must be a non-negative number or null'
      }
    }
  }
  if (body.sections !== undefined && !isRecord(body.sections)) return 'sections must be an object'
  const { covers, existingOnly } = body
  if (existingOnly !== undefined && typeof existingOnly !== 'boolean') return 'existingOnly must be true or false'
  const isPair = (pair: unknown) =>
    Array.isArray(pair) && pair.length === 4 && pair.every((value, at) => (at < 2 ? typeof value === 'string' : Number.isFinite(value)))
  if (covers !== undefined && !(Array.isArray(covers) && covers.every(isPair))) return 'covers must be a list of two board names, a width and a height'
  return { boards: body.boards, sections: body.sections, covers, existingOnly } as CanvasEdit
}

/**
 * Applies one layout edit. The body is either `{ page, board, x, y, width, height }` (one board) or
 * `{ page, boards?, sections? }` (several boards and section edits). Without `board`, `boards` and
 * `sections`, `{ page, title?, icon? }` edits the page: `icon` is a Lucide icon name, `null` removes it. Runs under one lock so two
 * requests cannot lose each other's edit. The answer to an undo or a redo, an edit with `covers`, lists in
 * `cleared` the boards that went elsewhere because their place was taken, and in `skipped`
 * the boards of an undone or redone arrange that are gone.
 */
export async function PATCH(request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'body is not valid JSON' }, { status: 400 })
  }
  if (!isRecord(body) || typeof body.page !== 'string') {
    return Response.json({ error: 'page must be a string' }, { status: 400 })
  }
  const { page } = body
  let apply: Parameters<typeof editCanvas>[0]
  let cleared: ClearedBoard[] | undefined
  let skipped: string[] | undefined
  if (typeof body.board === 'string') {
    const { board } = body
    const rect = { x: body.x, y: body.y, width: body.width, height: body.height }
    apply = (canvas) => placeBoard(canvas, page, board, rect)
  } else if (body.boards === undefined && body.sections === undefined) {
    const edit = { title: body.title, icon: body.icon }
    apply = (canvas) => editPage(canvas, page, edit, isLucideIcon)
  } else {
    const edit = editOf(body)
    if (typeof edit === 'string') return Response.json({ error: edit }, { status: 400 })
    apply = (canvas) => {
      const result = applyEdit(canvas, page, edit)
      if ('canvas' in result) ({ cleared, skipped } = result)
      return result
    }
  }
  const failure = await editCanvas(apply)
  if (failure) return Response.json({ error: failure.error }, { status: failure.status })
  return Response.json({ ok: true, ...(cleared ? { cleared } : {}), ...(skipped ? { skipped } : {}) })
}
