import {
  findDesignSkill,
  importDesignSkill,
  installCuratedSkill,
  listDesignSkills,
  MAX_SKILL_BODY_BYTES,
  readBoundedJson,
  readDesignSkill,
  removeDesignSkill,
  restoreDesignSkill,
} from '../../../../lib/design-system'
import { startedFromCanvas } from '../../../../lib/local-request'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const VALID_IMPORT_MODES = new Set(['url', 'local', 'paste'])

/** The skills, or the text of one: `?name=` for an installed skill, `?suggested=` for one of the catalog. */
export async function GET(request?: Request): Promise<Response> {
  const query = request ? new URL(request.url).searchParams : new URLSearchParams()
  const suggested = query.get('suggested')
  const name = suggested ?? query.get('name')
  if (name === null) return Response.json(listDesignSkills())
  try {
    return Response.json(readDesignSkill({ name, suggested: suggested !== null }))
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not read the skill'
    return Response.json({ error: message }, { status: 404 })
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403 })
  }
  const parsed = await readBoundedJson(request, MAX_SKILL_BODY_BYTES)
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: parsed.status })
  }
  const body = parsed.data

  try {
    if (body.action === 'install-curated') {
      if (typeof body.id !== 'string' || !body.id.trim()) {
        return Response.json({ error: 'Curated skill id is required' }, { status: 400 })
      }
      const skill = installCuratedSkill(body.id.trim())
      return Response.json({ skill, ...listDesignSkills() }, { status: 201 })
    }
    if (body.action === 'restore') {
      if (typeof body.name !== 'string' || typeof body.content !== 'string') {
        return Response.json({ error: 'Skill name and content are required' }, { status: 400 })
      }
      restoreDesignSkill({ name: body.name, content: body.content })
      return Response.json(listDesignSkills(), { status: 201 })
    }
    if (body.action === 'import' || body.action === 'find') {
      if (typeof body.mode !== 'string' || !VALID_IMPORT_MODES.has(body.mode)) {
        return Response.json({ error: 'Invalid import mode' }, { status: 400 })
      }
      if (typeof body.value !== 'string' || !body.value.trim()) {
        return Response.json({ error: 'Skill value is required' }, { status: 400 })
      }
      const input = {
        mode: body.mode as 'url' | 'local' | 'paste',
        value: body.value,
        name: typeof body.name === 'string' ? body.name : undefined,
      }
      if (body.action === 'find') return Response.json({ found: await findDesignSkill(input) })
      const skill = await importDesignSkill(input)
      return Response.json({ skill, ...listDesignSkills() }, { status: 201 })
    }
    return Response.json({ error: 'Unknown action' }, { status: 400 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to install skill'
    return Response.json({ error: message }, { status: 400 })
  }
}

export async function DELETE(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403 })
  }
  const { searchParams } = new URL(request.url)
  const name = searchParams.get('name')?.trim()
  if (!name) {
    return Response.json({ error: 'Skill name is required' }, { status: 400 })
  }
  try {
    const removed = removeDesignSkill(name)
    return Response.json({ removed, ...listDesignSkills() })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to remove skill'
    return Response.json({ error: message }, { status: 400 })
  }
}
