import { designDir } from '../../../lib/design-dir'
import { resolveDesignRules } from '../../../lib/design-rules.mjs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** The active design rules, checks (with defaults filled in), exceptions, and summary line. */
export async function GET(): Promise<Response> {
  try {
    return Response.json(resolveDesignRules(designDir()), {
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
