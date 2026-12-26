import { BOARD_POLICY, boardKey } from '../../../lib/board-access'
import { BOARD_NAME, boardNameOf } from '../../../lib/board-name'
import { boardFileName } from '../../../lib/board-file.mjs'
import { closureOf } from '../../../lib/closure'
import { designDir } from '../../../lib/design-dir'
import { etagMatches } from '../../../lib/etag'
import { frameDocument } from '../../../lib/frame-document'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const fileOf = (name: string): string => boardFileName(designDir(), name) ?? `${name}.html`

// Bump when the frame document's shape changes: the closure hash covers the boards, not this
// route, and a stale 304 hands the new runtime a document it cannot read.
const FORMAT = 'f8'

/** A board of the design folder as the frame loads it, see `frameDocument`. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ board: string }> },
): Promise<Response> {
  // Boards link to each other as `X.html` (or the legacy `X.dc.html`), and a click loads that URL into the frame.
  const board = boardNameOf((await params).board)
  if (!BOARD_NAME.test(board)) {
    return new Response('invalid board name', { status: 400 })
  }
  const { boards, missing, hash, shared, source: sourceBoard, props: frameProps } = await closureOf(board)
  const source = boards[board]
  if (source === undefined) {
    return new Response(`no board named ${board}`, { status: 404 })
  }
  if (new URL(request.url).searchParams.get('raw') === '1') {
    return new Response(source, {
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' },
    })
  }
  const theme = new URL(request.url).searchParams.get('theme')
  const props = theme === 'dark' || theme === 'light' ? { theme, ...frameProps } : frameProps
  const etag = `"${FORMAT}-${boardKey()}-${hash}${props === frameProps ? '' : `-${theme}`}"`
  const headers = { 'Cache-Control': 'no-cache', ETag: etag }
  if (etagMatches(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers })
  }
  const html = frameDocument(board, source, { boards, missing, shared, source: sourceBoard, props }, fileOf, boardKey())
  return new Response(html, {
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': BOARD_POLICY },
  })
}
