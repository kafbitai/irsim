import { listActivity } from '../../../lib/activity-store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(): Promise<Response> {
  return Response.json(
    { sessions: listActivity(Date.now(), true) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
