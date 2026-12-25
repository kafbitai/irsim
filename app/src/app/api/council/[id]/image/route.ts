import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { evidenceDir, readCouncil } from '../../../../../lib/council/council-store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** `?name=light-1440.png`: one picture the judges see. A climb also needs `version=`, where 0 is the baseline. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const query = new URL(request.url).searchParams
  const name = query.get('name') ?? ''
  const council = await readCouncil((await params).id)
  const version = council?.climb ? Number(query.get('version')) : undefined
  const images = version === undefined ? council?.images : council?.climb?.versions[version]?.images
  if (!council || !images?.includes(name)) return Response.json({ error: 'no such picture' }, { status: 404 })
  const bytes = await readFile(join(evidenceDir(council.id, version), name)).catch(() => null)
  if (!bytes) return Response.json({ error: 'the picture is gone' }, { status: 404 })
  return new Response(new Uint8Array(bytes), {
    headers: { 'content-type': 'image/png', 'Cache-Control': 'private, max-age=31536000, immutable' },
  })
}
