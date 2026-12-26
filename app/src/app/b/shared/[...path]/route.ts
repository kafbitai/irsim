import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { sharedHeaders } from '../../../../lib/board-access'
import { etagMatches } from '../../../../lib/etag'
import { assetSegments, typeOfAsset } from '../../../../lib/shared-asset'
import { sharedDir } from '../../../../lib/shared-folder'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** A file of `design/shared/`, served as it is so a board can reference it as `./shared/<path>`. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const segments = assetSegments((await params).path)
  if (segments === null) return new Response('invalid path', { status: 400 })
  const file = join(sharedDir(), ...segments)
  let info
  try {
    info = await stat(file)
  } catch {
    return new Response('not found', { status: 404 })
  }
  if (!info.isFile()) return new Response('not found', { status: 404 })
  const etag = `"${info.mtimeMs}-${info.size}"`
  const headers = { ...sharedHeaders(request), 'Cache-Control': 'no-cache', ETag: etag }
  if (etagMatches(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers })
  }
  const body = await readFile(file)
  return new Response(new Uint8Array(body), { headers: { ...headers, 'Content-Type': typeOfAsset(file) } })
}
