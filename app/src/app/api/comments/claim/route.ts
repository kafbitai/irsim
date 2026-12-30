import { bad, isText, readBody } from '../../../../lib/comments-input'
import { claim } from '../../../../lib/comments-store'
import { cancelResetWake } from '../../../../lib/wake-codex'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: Request): Promise<Response> {
  const body = await readBody(request)
  if (body instanceof Response) return body
  if (!isText(body.sessionId)) return bad('sessionId must be text')
  const claimed = await claim(body.sessionId)
  if (claimed.count > 0) cancelResetWake(body.sessionId)
  return Response.json(claimed)
}
