import { randomBytes } from 'node:crypto'
import { duplicatePreview } from '../../../../../lib/duplicates'
import { readShared } from '../../../../../lib/shared-folder'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** One duplicate drawn on its own, for the sandboxed frame of its row. */
export async function GET(request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams
  const nonce = randomBytes(16).toString('base64')
  const html = duplicatePreview(query.get('id') ?? '', {
    theme: query.get('theme') === 'dark' ? 'dark' : 'light',
    nonce,
    sharedCss: (await readShared()).css,
  })
  if (html === null) return new Response('no such element', { status: 404 })
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; script-src 'nonce-${nonce}'; sandbox allow-scripts`,
    },
  })
}
