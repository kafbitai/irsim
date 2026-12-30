import { designDir } from '../../../lib/design-dir'
import { resolveDesignRules } from '../../../lib/design-rules.mjs'
import { readBoundedJson } from '../../../lib/design-system'
import { startedFromCanvas } from '../../../lib/local-request'
import {
  addExceptionToRulesFile,
  removeExceptionFromRulesFile,
  RulesFileError,
  updateCheckInRulesFile,
  withDefaultLevels,
  withRulesLock,
} from '../../../lib/rules-file'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const NO_STORE = { 'Cache-Control': 'no-store' }

const handleError = (error: unknown): Response => {
  if (error instanceof RulesFileError) {
    return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE })
  }
  return Response.json(
    { error: error instanceof Error ? error.message : String(error) },
    { status: 500, headers: NO_STORE },
  )
}

/** The active design rules, checks (with defaults filled in), exceptions, and summary line. */
export async function GET(): Promise<Response> {
  try {
    return Response.json(withDefaultLevels(resolveDesignRules(designDir())), { headers: NO_STORE })
  } catch (error) {
    return handleError(error)
  }
}

/** Updates a check's level, `tap-size` min limit, or resets a check to its default. */
export async function PATCH(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403, headers: NO_STORE })
  }
  const parsed = await readBoundedJson(request)
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: parsed.status, headers: NO_STORE })
  }
  const dir = designDir()
  try {
    const updated = await withRulesLock(dir, () =>
      updateCheckInRulesFile(
        {
          check: parsed.data.check,
          level: parsed.data.level,
          min: parsed.data.min,
          reset: parsed.data.reset,
        },
        dir,
      ),
    )
    return Response.json(updated, { headers: NO_STORE })
  } catch (error) {
    return handleError(error)
  }
}

/** Adds an exception to `design/rules.json`. Requires a check id and a non-empty reason. */
export async function POST(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403, headers: NO_STORE })
  }
  const parsed = await readBoundedJson(request)
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: parsed.status, headers: NO_STORE })
  }
  const dir = designDir()
  try {
    const updated = await withRulesLock(dir, () =>
      addExceptionToRulesFile(
        {
          check: parsed.data.check,
          board: parsed.data.board,
          match: parsed.data.match,
          reason: parsed.data.reason,
        },
        dir,
      ),
    )
    return Response.json(updated, { status: 201, headers: NO_STORE })
  } catch (error) {
    return handleError(error)
  }
}

/** Removes an exception from `design/rules.json` by its index, verifying identity fields when supplied. */
export async function DELETE(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403, headers: NO_STORE })
  }
  const params = new URL(request.url).searchParams
  const rawIndex = params.get('exceptionIndex')
  if (rawIndex === null || !/^\d+$/.test(rawIndex)) {
    return Response.json({ error: 'Invalid exception index' }, { status: 400, headers: NO_STORE })
  }
  const identity = {
    ...(params.has('check') ? { check: params.get('check') ?? '' } : {}),
    ...(params.has('board') ? { board: params.get('board') ?? '' } : {}),
    ...(params.has('match') ? { match: params.get('match') ?? '' } : {}),
    ...(params.has('reason') ? { reason: params.get('reason') ?? '' } : {}),
  }
  const hasIdentity = Object.keys(identity).length > 0
  const dir = designDir()
  try {
    const updated = await withRulesLock(dir, () =>
      removeExceptionFromRulesFile(
        { index: Number(rawIndex), ...(hasIdentity ? { identity } : {}) },
        dir,
      ),
    )
    return Response.json(updated, { headers: NO_STORE })
  } catch (error) {
    return handleError(error)
  }
}
