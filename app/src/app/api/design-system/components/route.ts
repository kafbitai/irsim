import { closureOf } from '../../../../lib/closure'
import {
  type ComponentsOverview,
  chooseLibrarySections,
  createComponentBoard,
  listDesignSystemComponents,
  readBoundedJson,
} from '../../../../lib/design-system'
import { startedFromCanvas } from '../../../../lib/local-request'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const withRevs = async <T extends ComponentsOverview>(overview: T): Promise<T> => ({
  ...overview,
  components: await Promise.all(
    overview.components.map(async (one) => ({
      ...one,
      rev: await closureOf(one.frame).then(({ hash }) => hash, () => ''),
    })),
  ),
})

export async function GET(): Promise<Response> {
  try {
    return Response.json(await withRevs(await listDesignSystemComponents()))
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not read the components'
    return Response.json({ error: message }, { status: 422 })
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403 })
  }
  const parsed = await readBoundedJson(request)
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: parsed.status })
  }
  const body = parsed.data
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const title = typeof body.title === 'string' ? body.title.trim() : undefined
  if (!name) {
    return Response.json({ error: 'Component name is required' }, { status: 400 })
  }
  if (body.section !== undefined && (typeof body.section !== 'string' || !body.section)) {
    return Response.json({ error: 'Invalid section' }, { status: 400 })
  }
  try {
    const created = createComponentBoard({ name, title, section: body.section as string | undefined })
    const overview = await listDesignSystemComponents()
    return Response.json(await withRevs({ created, ...overview }), { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create component'
    return Response.json({ error: message }, { status: 400 })
  }
}

/** `{ sections }` stores the sections whose boards count as components. */
export async function PATCH(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403 })
  }
  const parsed = await readBoundedJson(request)
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: parsed.status })
  }
  const { sections } = parsed.data
  if (!Array.isArray(sections) || !sections.every((one) => typeof one === 'string')) {
    return Response.json({ error: 'sections must be a list of section keys' }, { status: 400 })
  }
  try {
    return Response.json(await withRevs(await chooseLibrarySections(sections)))
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not save the sections'
    return Response.json({ error: message }, { status: 400 })
  }
}
