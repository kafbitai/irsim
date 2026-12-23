import { type Arranged, arrangeCanvasPage } from '../../../../lib/arrange-canvas'
import { editCanvas, linksOfUnplaced } from '../../../../lib/canvas-file'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Arranges `page`, or one `section` of it, with the layout engine and writes `canvas.json` under the
 * lock. Answers with what moved, so the canvas can record one undo step.
 */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { page?: unknown; section?: unknown } | null
  if (typeof body?.page !== 'string') return Response.json({ error: 'page must be a string' }, { status: 400 })
  if (body.section != null && typeof body.section !== 'string') {
    return Response.json({ error: 'section must be a string' }, { status: 400 })
  }
  const { page } = body
  const section = body.section ?? null
  let arranged: Arranged | null = null
  try {
    const failure = await editCanvas(async (canvas) => {
      const target = canvas.pages.filter((entry) => entry.id === page)
      // The links are read for a page with an unplaced board, and an arrange places every board again.
      const unplaced = target.map((entry) => ({ ...entry, boards: entry.boards.map(({ x: _x, y: _y, ...board }) => board) }))
      const links = await linksOfUnplaced({ ...canvas, pages: unplaced as typeof canvas.pages })
      const result = arrangeCanvasPage(canvas, page, section, links)
      if ('error' in result) return result
      arranged = result.arranged
      return { canvas: result.canvas }
    }, true)
    if (failure) return Response.json({ error: failure.error }, { status: failure.status })
  } catch (failure) {
    return Response.json({ error: String((failure as Error)?.message ?? failure) }, { status: 500 })
  }
  return Response.json(arranged)
}
