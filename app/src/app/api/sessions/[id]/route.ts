import { removeSession } from '../../../../lib/comments-store'
import { cancelResetWake } from '../../../../lib/wake-codex'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params
  cancelResetWake(id)
  return Response.json({ ok: await removeSession(id) })
}
