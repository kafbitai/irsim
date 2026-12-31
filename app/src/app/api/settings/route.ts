import { bad, readBody } from '../../../lib/comments-input'
import { startedFromCanvas } from '../../../lib/local-request'
import { isQuestionMode, readSettings, updateSettings } from '../../../lib/settings-store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(): Promise<Response> {
  return Response.json(await readSettings(), { headers: NO_STORE })
}

export async function PATCH(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403, headers: NO_STORE })
  }
  const body = await readBody(request)
  if (body instanceof Response) return body
  const { questionMode } = body
  if (questionMode !== undefined && !isQuestionMode(questionMode)) {
    return bad('questionMode must be auto or interview')
  }
  const next = await updateSettings(questionMode !== undefined ? { questionMode } : {})
  return Response.json(next, { headers: NO_STORE })
}
