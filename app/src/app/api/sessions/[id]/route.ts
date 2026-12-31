import { removeSession } from '../../../../lib/comments-store'
import { endEditing } from '../../../../lib/editing-store'
import { cancelResetWake } from '../../../../lib/wake-codex'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params
  cancelResetWake(id)
  endEditing(id)
  const ok = await removeSession(id)
  cancelResetWake(id)
  return Response.json({ ok })
}
