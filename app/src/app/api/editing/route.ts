import { listEditing } from '../../../lib/editing-store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(): Promise<Response> {
  return Response.json(
    { boards: listEditing() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
