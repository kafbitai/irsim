import { readCanvasPages } from '../../../../../lib/canvas-pages'
import { checkPageRoute } from '../../../../../lib/check-route'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Checks every board of a page, or with `?rest=1` only the boards that have no check of their current version. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ pageId: string }> },
): Promise<Response> {
  const { pageId } = await params
  const pages = await readCanvasPages()
  const page = pages.find((candidate) => candidate.id === pageId)
  if (!page) return Response.json({ error: `no page named ${pageId}` }, { status: 404 })
  return checkPageRoute(request, page, pages)
}
