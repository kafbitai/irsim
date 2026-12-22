import { listDesignSystemComponents, readBoundedJson } from '../../../../lib/design-system'
import { setDuplicateIgnored } from '../../../../lib/design-system-config'
import { listDuplicates } from '../../../../lib/duplicates'
import { startedFromCanvas } from '../../../../lib/local-request'
import { readShared } from '../../../../lib/shared-folder'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const overview = async (): Promise<Response> => {
  try {
    const { components } = await listDesignSystemComponents()
    const { css } = await readShared()
    return Response.json(listDuplicates(components.map((one) => one.name), undefined, css))
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not check the boards'
    return Response.json({ error: message }, { status: 422 })
  }
}

export async function GET(): Promise<Response> {
  return overview()
}

/** `{ id, ignored }` hides a duplicate from the list, or brings it back. */
export async function PATCH(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403 })
  }
  const parsed = await readBoundedJson(request)
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: parsed.status })
  }
  const { id, ignored } = parsed.data
  if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id) || typeof ignored !== 'boolean') {
    return Response.json({ error: 'id and ignored are required' }, { status: 400 })
  }
  try {
    setDuplicateIgnored(id, ignored)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not save the change'
    return Response.json({ error: message }, { status: 422 })
  }
  return overview()
}
