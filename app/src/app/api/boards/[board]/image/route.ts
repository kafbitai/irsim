import { NO_CHROMIUM, inspectBoard, withBrowser } from '../../../../../lib/board-check'
import { BOARD_NAME, boardExists, boardNameOf } from '../../../../../lib/board-name'
import { readCanvasPages } from '../../../../../lib/canvas-pages'
import { selfBase, targetOf } from '../../../../../lib/check-route'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const NO_STORE = { 'Cache-Control': 'no-store' }

/**
 * Renders one board at the size it is placed at and returns the PNG, which Copy as PNG puts on the
 * clipboard or offers as a download. It is always the current board, so it is never cached.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ board: string }> },
): Promise<Response> {
  const name = boardNameOf((await params).board)
  if (!BOARD_NAME.test(name)) return new Response('invalid board name', { status: 400, headers: NO_STORE })
  const placed = (await readCanvasPages())
    .flatMap((page) => page.boards)
    .find((board) => board.name === name)
  if (!boardExists(placed?.board || name)) return new Response(`no board named ${name}`, { status: 404, headers: NO_STORE })
  try {
    const inspection = await withBrowser((browser) =>
      inspectBoard(browser, selfBase(request), targetOf(name, placed)),
    )
    if (inspection.png === undefined) {
      return new Response(inspection.fatal ?? 'the board did not render', { status: 502, headers: NO_STORE })
    }
    return new Response(new Uint8Array(inspection.png), {
      headers: { 'Content-Type': 'image/png', ...NO_STORE },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return new Response(message, { status: message === NO_CHROMIUM ? 503 : 500, headers: NO_STORE })
  }
}
