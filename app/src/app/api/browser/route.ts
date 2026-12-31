import { existsSync } from 'node:fs'
import { browserProblem } from '../../../lib/browser-problem'
import { thumbBrowserFailure } from '../../../lib/thumbs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(): Promise<Response> {
  const { chromium } = await import('playwright-core')
  const problem = browserProblem({
    bundled: () => existsSync(chromium.executablePath()),
    failed: thumbBrowserFailure(),
  })
  return Response.json({ problem }, { headers: { 'Cache-Control': 'no-store' } })
}
