import { roundChanges } from '../../../../../lib/council/council-versions'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** The rounds of a full climb, each against the version it was judged against. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const found = await roundChanges((await params).id)
  return found ? Response.json(found) : Response.json({ error: 'no such climb' }, { status: 404 })
}
