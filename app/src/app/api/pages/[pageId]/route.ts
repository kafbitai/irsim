import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { readCanvasPages, withCanvasProblem } from '../../../../lib/canvas-pages'
import { boardFileName } from '../../../../lib/board-file.mjs'
import { closureOf } from '../../../../lib/closure'
import { designRevision, REVISION_HEADER } from '../../../../lib/design-revision'
import { designDir } from '../../../../lib/design-dir'
import { computeUsedByMap } from '../../../../lib/design-system'
import { deviceOf, isDevice, isTurn } from '../../../../lib/device-frame'
import { isInteractive } from '../../../../lib/interactive'
import { readBoardMeta } from '../../../../lib/lint-design.mjs'
import { fillsWindow } from '../../../../lib/page-fill'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const answer = async (pageId: string): Promise<Response> => {
  const revision = await designRevision()
  const page = (await readCanvasPages()).find((candidate) => candidate.id === pageId)
  if (!page) return Response.json({ error: `no page named ${pageId}` }, { status: 404 })
  const sections = page.sections ?? []
  const sectionIds = new Set(sections.map((entry) => entry.id))
  const usedByMap = computeUsedByMap(designDir())
  const boards = await Promise.all(
    page.boards.map(async ({
      name,
      board,
      props,
      title,
      x,
      y,
      width,
      height,
      interactive,
      expand,
      device,
      turn,
      scroll,
      section,
      variantOf,
      variantLabel,
      baseHash,
      placed,
      cluster,
    }) => {
      const { boards, render } = await closureOf(name)
      const source = boards[name]
      const meta = typeof source === 'string' ? readBoardMeta(source) : null
      return {
        name,
        file: boardFileName(designDir(), name) ?? `${name}.html`,
        title,
        x,
        y,
        width,
        height,
        hash: render,
        closure: Object.keys(boards),
        usedBy: (usedByMap.get(board ?? name) ?? []).sort(),
        interactive: isInteractive(interactive, boards[name]),
        fill: fillsWindow(expand, boards[name], width),
        device: deviceOf(device, width, height),
        ...(isDevice(device) ? { deviceFlag: device } : {}),
        ...(isTurn(turn) ? { turn } : {}),
        ...(typeof scroll === 'number' && Number.isFinite(scroll) && scroll > 0 ? { scroll: Math.round(scroll) } : {}),
        ...(meta ? { fileSize: { width: meta.width, height: meta.height } } : {}),
        ...(section !== undefined && sectionIds.has(section) ? { section } : {}),
        ...(variantOf !== undefined ? { variantOf, unchanged: render === baseHash } : {}),
        ...(variantLabel !== undefined ? { variantLabel } : {}),
        ...(baseHash !== undefined ? { baseHash } : {}),
        ...(placed === 'hand' ? { placed } : {}),
        ...(board !== undefined ? { board } : {}),
        ...(props !== undefined ? { props } : {}),
        ...(cluster !== undefined ? { cluster } : {}),
      }
    }),
  )
  const projectKey = createHash('sha256').update(resolve(designDir())).digest('hex').slice(0, 12)
  return Response.json(
    { id: page.id, title: page.title, projectKey, sections, boards },
    { headers: { [REVISION_HEADER]: revision } },
  )
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ pageId: string }> },
): Promise<Response> {
  const { pageId } = await params
  return withCanvasProblem(() => answer(pageId))
}
