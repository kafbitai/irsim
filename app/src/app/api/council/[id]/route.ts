import { bad, readBody } from '../../../../lib/comments-input'
import { parseSeat } from '../../../../lib/council/council-input'
import { decideClimb, dropSeat, runSeatAgain, skipSeat, stopCouncil } from '../../../../lib/council/council-run'
import { selfBase } from '../../../../lib/check-route'
import { startedFromCanvas } from '../../../../lib/local-request'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * `{ action: 'stop' }`, `{ action: 'run', seat, setup? }` to run one seat again, or `skip` / `drop` with a seat.
 * A climb also has `continue` (with optional `sessionId` when the builder session closed) and `finish` for a pause
 * or too few seats, and `{ action: 'use', round }` at its end, where round 0 keeps the original.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'A council can only be changed on the machine that runs irsim.' }, { status: 403 })
  }
  const body = await readBody(request)
  if (body instanceof Response) return body
  const { id } = await params
  const missing = () => Response.json({ error: 'no such council or seat' }, { status: 404 })
  if (body.action === 'stop') {
    const council = await stopCouncil(id)
    return council ? Response.json({ council }) : missing()
  }
  if (body.action === 'continue' || body.action === 'finish' || body.action === 'use') {
    if (body.action === 'use' && !Number.isInteger(body.round)) return bad('round must be a number')
    const sessionId = body.action === 'continue' && typeof body.sessionId === 'string' && body.sessionId ? body.sessionId : undefined
    const council = await decideClimb(
      id,
      selfBase(request),
      body.action === 'use' ? { use: body.round as number } : body.action,
      sessionId,
    )
    if (typeof council === 'string') return Response.json({ error: council }, { status: 409 })
    return council ? Response.json({ council }) : missing()
  }
  if (body.action === 'skip' || body.action === 'drop') {
    if (!Number.isInteger(body.seat)) return bad('seat must be a number')
    const base = selfBase(request)
    const council = await (body.action === 'skip' ? skipSeat(id, body.seat as number, base) : dropSeat(id, body.seat as number, base))
    if (typeof council === 'string') return Response.json({ error: council }, { status: 409 })
    return council ? Response.json({ council }) : missing()
  }
  if (body.action !== 'run' || !Number.isInteger(body.seat)) return bad('action must be stop, continue, finish, use, skip, drop, or run with a seat')
  const setup = body.setup === undefined ? undefined : parseSeat(body.setup)
  if (typeof setup === 'string') return bad(setup)
  const council = await runSeatAgain(id, body.seat as number, setup, selfBase(request))
  if (council === 'busy') return Response.json({ error: 'This seat has a verdict or is working.' }, { status: 409 })
  return council ? Response.json({ council }) : missing()
}
