import { NO_CHROMIUM } from '../../../../lib/board-check'
import { selfBase } from '../../../../lib/check-route'
import { heatOf, heatSideOf } from '../../../../lib/heat-render'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * `?before=&after=&theme=`: where two versions of a board differ. `before` and `after` are frame
 * addresses of this server (`/b/<Board>` or `/b/at/<commit>/<Board>`), with their sizes in
 * `beforeSize` and `afterSize` as `<width>x<height>`.
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const sideOf = (name: string) => {
    const [width = NaN, height = NaN] = (params.get(`${name}Size`) ?? '').split('x').map(Number)
    return heatSideOf(params.get(name), width, height)
  }
  const before = sideOf('before')
  const after = sideOf('after')
  if (before === null || after === null) return Response.json({ error: 'before and after must be frames of this canvas' }, { status: 400 })
  try {
    const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
    return Response.json(await heatOf(selfBase(request), before, after, theme))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return Response.json({ error: message }, { status: message === NO_CHROMIUM ? 503 : 500 })
  }
}
