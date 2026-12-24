import { readCanvasPages } from '../../../lib/canvas-pages'
import { approvalChanges, branchChanges } from '../../../lib/changes'
import { designRevision, REVISION_HEADER } from '../../../lib/design-revision'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * `?page=<id>`: the boards of the page that differ from the commit where the branch left the main
 * branch. With `&with=approval` they are compared with the version the user approved last.
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const page = params.get('page') ?? ''
  const revision = await designRevision()
  if (!(await readCanvasPages()).some(({ id }) => id === page)) {
    return Response.json({ error: `no page named ${page}` }, { status: 404 })
  }
  try {
    const changes = params.get('with') === 'approval' ? await approvalChanges(page) : await branchChanges(page, revision)
    return Response.json(changes, { headers: { [REVISION_HEADER]: revision } })
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 })
  }
}
