import { bad, readBody } from '../../../../lib/comments-input'
import { parseSeat } from '../../../../lib/council/council-input'
import { runSeatAgain, stopCouncil } from '../../../../lib/council/council-run'
import { startedFromCanvas } from '../../../../lib/local-request'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** `{ action: 'stop' }`, or `{ action: 'run', seat, setup? }` to run one seat again. */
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
  if (body.action !== 'run' || !Number.isInteger(body.seat)) return bad('action must be stop, or run with a seat')
  const setup = body.setup === undefined ? undefined : parseSeat(body.setup)
  if (typeof setup === 'string') return bad(setup)
  const council = await runSeatAgain(id, body.seat as number, setup)
  if (council === 'busy') return Response.json({ error: 'This seat has a verdict or is working.' }, { status: 409 })
  return council ? Response.json({ council }) : missing()
}
