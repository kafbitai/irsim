import { filesAt } from '../../../../../lib/approved-versions'
import { BOARD_POLICY, boardKey, sharedHeaders } from '../../../../../lib/board-access'
import { BOARD_NAME, boardNameOf } from '../../../../../lib/board-name'
import { frameIn } from '../../../../../lib/design-versions'
import { etagMatches } from '../../../../../lib/etag'
import { frameDocument } from '../../../../../lib/frame-document'
import { assetSegments, typeOfAsset } from '../../../../../lib/shared-asset'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Bump when the frame document's shape changes: a commit never changes, but the runtime does.
const FORMAT = 'v2'

/**
 * `/b/at/<commit>/<Board>` is the board as it was at that commit, with the imports and the shared
 * files of the same commit. `<commit>` can also be `approval-<Board>-<hash>`, the approved version of a
 * board, or `council-<id>-<round>-<hash>`, a round of a climb. The commit is in the path, so `./shared/<file>` in the board reaches
 * `/b/at/<commit>/shared/<file>`.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ commit: string; path: string[] }> },
): Promise<Response> {
  const { commit, path } = await params
  const files = await filesAt(commit)
  if (files === null) return new Response('no such version', { status: 404 })
  if (path[0] === 'shared' && path.length > 1) {
    const segments = assetSegments(path.slice(1))
    if (segments === null) return new Response('invalid path', { status: 400 })
    const content = files.get(['shared', ...segments].join('/'))
    if (content === undefined) return new Response('not found', { status: 404 })
    return new Response(new Uint8Array(Buffer.from(content as Uint8Array)), {
      headers: { ...sharedHeaders(request), 'Content-Type': typeOfAsset(segments.at(-1) ?? ''), 'Cache-Control': 'private, max-age=86400, immutable' },
    })
  }
  const board = boardNameOf(path[0] ?? '')
  if (path.length !== 1 || !BOARD_NAME.test(board)) return new Response('invalid board name', { status: 400 })
  const theme = new URL(request.url).searchParams.get('theme')
  const themed = theme === 'dark' || theme === 'light' ? theme : null
  const etag = `"${FORMAT}-${boardKey()}-${commit}-${board}-${themed ?? ''}"`
  const headers = { 'Cache-Control': 'no-cache', ETag: etag }
  if (etagMatches(request.headers.get('if-none-match'), etag)) return new Response(null, { status: 304, headers })
  const frame = frameIn(files, board)
  if (frame === null) return new Response(`no board named ${board} at ${commit}`, { status: 404 })
  const props = themed ? { theme: themed, ...frame.props } : frame.props
  return new Response(frameDocument(board, frame.root, { ...frame, props }, frame.fileOf, boardKey()), {
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': BOARD_POLICY },
  })
}
