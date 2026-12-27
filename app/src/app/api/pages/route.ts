import { readCanvasPages, withCanvasProblem } from '../../../lib/canvas-pages'
import { designRevision, REVISION_HEADER } from '../../../lib/design-revision'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const answer = async (): Promise<Response> => {
  const revision = await designRevision()
  const pages = await readCanvasPages()
  return Response.json(
    pages.map((page) => ({
      id: page.id,
      title: page.title,
      ...(page.icon ? { icon: page.icon } : {}),
      boardCount: page.boards.length,
      boards: page.boards.slice(0, 6).map((board) => board.name),
      boardTitles: page.boards.slice(0, 24).map((board) => board.title || board.name),
    })),
    { headers: { [REVISION_HEADER]: revision } },
  )
}

export const GET = (): Promise<Response> => withCanvasProblem(answer)
