import { projectRoot } from '../../../lib/design-dir'
import { stoppingResponse, viewerCount } from '../../../lib/events'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const publicHost = () => {
  const configured = process.env.IRSIM_PUBLIC_HOST?.trim() ?? ''
  return !configured || configured.toLowerCase() === 'auto' ? 'localhost' : configured
}

const bindHost = () => process.env.HOSTNAME?.trim() || '127.0.0.1'

export async function GET(): Promise<Response> {
  return (
    stoppingResponse() ??
    Response.json({
      ok: true,
      version: 1,
      root: projectRoot(),
      host: bindHost(),
      publicHost: publicHost(),
      viewers: viewerCount(),
    })
  )
}
