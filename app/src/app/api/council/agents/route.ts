import { findAgents } from '../../../../lib/council/find-agents'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** The agents that can take a seat, and whether this machine has them. */
export const GET = async (): Promise<Response> =>
  Response.json({ agents: await findAgents() }, { headers: { 'Cache-Control': 'no-store' } })
