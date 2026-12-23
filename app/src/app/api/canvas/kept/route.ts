import { editCanvas } from '../../../../lib/canvas-file'
import { type TakenBack, takeRefused } from '../../../../lib/person-edits'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Applies what the last refused outside write asked for on `boards` of `page`. Answers with both sides of
 * the change, so the canvas can record one undo step, and with the boards that were deleted or changed since.
 */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { page?: unknown; boards?: unknown } | null
  if (typeof body?.page !== 'string') return Response.json({ error: 'page must be a string' }, { status: 400 })
  if (!Array.isArray(body.boards) || !body.boards.every((name) => typeof name === 'string')) {
    return Response.json({ error: 'boards must be a list of board names' }, { status: 400 })
  }
  const { page, boards } = body as { page: string; boards: string[] }
  let taken: TakenBack | null = null
  try {
    const failure = await editCanvas((canvas) => {
      const result = takeRefused(canvas, page, boards)
      taken = result.taken
      return { canvas: result.canvas }
    })
    if (failure) return Response.json({ error: failure.error }, { status: failure.status })
  } catch (failure) {
    return Response.json({ error: String((failure as Error)?.message ?? failure) }, { status: 500 })
  }
  return Response.json(taken)
}
