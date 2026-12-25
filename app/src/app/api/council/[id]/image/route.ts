import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { evidenceDir, readCouncil } from '../../../../../lib/council/council-store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** `?name=light-1440.png`: one picture the judges see. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const name = new URL(request.url).searchParams.get('name') ?? ''
  const council = await readCouncil((await params).id)
  if (!council?.images.includes(name)) return Response.json({ error: 'no such picture' }, { status: 404 })
  const bytes = await readFile(join(evidenceDir(council.id), name)).catch(() => null)
  if (!bytes) return Response.json({ error: 'the picture is gone' }, { status: 404 })
  return new Response(new Uint8Array(bytes), {
    headers: { 'content-type': 'image/png', 'Cache-Control': 'private, max-age=31536000, immutable' },
  })
}
