import { listSessions, reportTurn } from '../../../../../lib/comments-store'
import { cancelResetWake, wakeCodex } from '../../../../../lib/wake-codex'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** The user tries an agent at its usage limit again. A turn that fails sets the limit again. */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params
  const session = (await listSessions()).find((one) => one.id === id)
  if (!session) return Response.json({ error: 'not_found' }, { status: 404 })
  if (!session.limit) return Response.json({ ok: true })
  cancelResetWake(id)
  // Before the wake, whose prompt makes Codex claim the comments.
  await reportTurn(id, { tried: 'agent' })
  if (session.agent === 'codex' && !(await wakeCodex(id))) await reportTurn(id, { tried: 'prompt' })
  return Response.json({ ok: true })
}
