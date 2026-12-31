import { bad, readBody } from '../../../../../lib/comments-input'
import { reportTurn } from '../../../../../lib/comments-store'
import { endEditing } from '../../../../../lib/editing-store'
import { cancelResetWake, syncResetWake } from '../../../../../lib/wake-codex'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** How a turn went: `{ limited: { resetsAt? } }`, `{ replied: true }` or `{ finished: true }`. `{ tried: true }` lifts a limit that may be over. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const body = await readBody(request)
  if (body instanceof Response) return body
  const { id } = await params
  const { limited, replied, finished, tried } = body
  if (limited !== undefined && (typeof limited !== 'object' || limited === null)) {
    return bad('limited must be an object')
  }
  const resetsAt = (limited as { resetsAt?: unknown } | undefined)?.resetsAt
  const time = typeof resetsAt === 'string' ? Date.parse(resetsAt) : Number.NaN
  if (resetsAt !== undefined && Number.isNaN(time)) return bad('resetsAt must be an ISO time')
  const ok = await reportTurn(id, {
    ...(limited ? { limited: resetsAt === undefined ? {} : { resetsAt: new Date(time).toISOString() } } : {}),
    replied: replied === true,
    finished: finished === true,
    ...(tried === true ? { tried: 'agent' } : {}),
  })
  if (limited || finished === true) endEditing(id)
  if (ok) {
    if (limited) void syncResetWake(id)
    else if (replied === true || tried === true) cancelResetWake(id)
  }
  return Response.json({ ok })
}
