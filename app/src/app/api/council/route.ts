import { readCanvasPages } from '../../../lib/canvas-pages'
import { selfBase, targetOf } from '../../../lib/check-route'
import { bad, isText, readBody } from '../../../lib/comments-input'
import { parseCriteria, parseDecided, parseSeats } from '../../../lib/council/council-input'
import { councilNow, startCouncil } from '../../../lib/council/council-run'
import { latestCouncil } from '../../../lib/council/council-store'
import { startedFromCanvas } from '../../../lib/local-request'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** The newest council of a board, or null. */
export async function GET(request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams
  const found = await latestCouncil(query.get('page') ?? '', query.get('board') ?? '')
  return Response.json({ council: found && (await councilNow(found.id)) }, { headers: { 'Cache-Control': 'no-store' } })
}

/** `{ page, board, seats, criteria, decided? }` starts a review. Each seat is one run on the plan of its agent. */
export async function POST(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'A council can only start on the machine that runs irsim.' }, { status: 403 })
  }
  const body = await readBody(request)
  if (body instanceof Response) return body
  const { page, board } = body
  if (!isText(page) || !isText(board)) return bad('page and board must be text')
  const seats = parseSeats(body.seats)
  if (typeof seats === 'string') return bad(seats)
  const criteria = parseCriteria(body.criteria)
  if (typeof criteria === 'string') return bad(criteria)
  const decided = parseDecided(body.decided)
  if (typeof decided === 'string') return bad(decided)
  const placed = (await readCanvasPages()).find(({ id }) => id === page)?.boards.find(({ name }) => name === board)
  if (!placed) return Response.json({ error: `no board ${board} on page ${page}` }, { status: 404 })
  const { width, height } = targetOf(board, placed)
  const council = await startCouncil(selfBase(request), {
    page,
    board,
    title: placed.title ?? board,
    seats,
    criteria,
    decided,
    size: { width, height },
  })
  return Response.json({ council }, { status: 201 })
}
