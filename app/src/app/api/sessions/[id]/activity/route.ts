import { MAX_STEPS_PER_TURN, recordActivity } from '../../../../../lib/activity-store'
import { bad, readBody } from '../../../../../lib/comments-input'
import { listSessions } from '../../../../../lib/comments-store'
import { startedFromCanvas } from '../../../../../lib/local-request'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const NO_STORE = { 'Cache-Control': 'no-store' }

/**
 * Records sanitized turn activity steps for a Claude Code session.
 * Rejects non-Claude-Code sessions and strips any field outside the approved shape.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403, headers: NO_STORE })
  }
  const body = await readBody(request)
  if (body instanceof Response) return body
  const { id } = await params
  const session = (await listSessions()).find((one) => one.id === id)
  if (session && session.agent && session.agent !== 'claude-code') {
    return Response.json({ ok: true, accepted: 0, dropped: 0 }, { headers: NO_STORE })
  }
  const rawSteps = Array.isArray(body.steps) ? body.steps : body.step ? [body.step] : null
  if (!rawSteps) {
    return bad('steps must be an array of activity steps')
  }
  const turnId = typeof body.turnId === 'string' && body.turnId.trim() ? body.turnId.trim() : 'default'
  const cappedInput = rawSteps.slice(-MAX_STEPS_PER_TURN)
  const result = recordActivity({
    sessionId: id,
    turnId,
    steps: cappedInput,
    persist: true,
  })
  return Response.json(
    { ok: true, accepted: result.accepted, dropped: result.dropped + (rawSteps.length - cappedInput.length) },
    { headers: NO_STORE },
  )
}
