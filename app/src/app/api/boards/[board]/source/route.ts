import { BOARD_NAME, boardNameOf, boardSource } from '../../../../../lib/board-name'
import { readCanvasPages } from '../../../../../lib/canvas-pages'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const NO_STORE = { 'Cache-Control': 'no-store' }

/** The source of a board's file, which Copy as HTML puts on the clipboard. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ board: string }> },
): Promise<Response> {
  const name = boardNameOf((await params).board)
  if (!BOARD_NAME.test(name)) return new Response('invalid board name', { status: 400, headers: NO_STORE })
  const placed = (await readCanvasPages())
    .flatMap((page) => page.boards)
    .find((board) => board.name === name)
  const source = boardSource(placed?.board || name)
  if (source === null) return new Response(`no board named ${name}`, { status: 404, headers: NO_STORE })
  return new Response(source, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', ...NO_STORE },
  })
}
