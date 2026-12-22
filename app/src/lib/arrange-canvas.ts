import { applyEdit, type BoardEdit, type CanvasEdit, type CanvasFile, type SectionEntry } from './canvas-layout'
import { arrangeContent, sectionTree } from './layout-engine.mjs'

type Rect = { x: number; y: number; width: number; height: number }
type Entry = Rect & { name: string; section?: string; placed?: 'hand' }

export type ArrangedBoard = {
  name: string
  before: Rect & { placed?: 'hand' | undefined }
  rect: Rect
}

/** What an arrange moved, with the edit that repeats it. `sections` holds the stored areas it dropped. */
export type Arranged = {
  moves: ArrangedBoard[]
  /** How many of `moves` lie outside the arranged section. 0 for a page. */
  neighbours: number
  sections: SectionEntry[]
  after: CanvasEdit
}

const AREA = ['x', 'y', 'width', 'height'] as const

const rectOf = ({ x, y, width, height }: Rect): Rect => ({ x, y, width, height })

const areaOf = (entry: SectionEntry): SectionEntry => ({
  id: entry.id,
  title: entry.title,
  ...Object.fromEntries(AREA.map((key) => [key, entry[key] ?? null])),
})

/**
 * Runs `arrangeContent` of the layout engine, as `irsim arrange` does, on `page` or on one section of
 * it. A board that is already in place keeps its mark. Returns the same `canvas` when no board moves.
 */
export function arrangeCanvasPage(
  canvas: CanvasFile,
  page: string,
  section: string | null,
  edges: [string, string][],
): { canvas: CanvasFile; arranged: Arranged } | { error: string; status: 400 | 404 } {
  const target = canvas.pages.find((entry) => entry.id === page)
  if (!target) return { error: `no page named ${page}`, status: 404 }
  const boards = target.boards as unknown as Entry[]
  const sections = (target.sections ?? []) as SectionEntry[]
  let result: ReturnType<typeof arrangeContent<Entry, SectionEntry>>
  try {
    result = arrangeContent(boards, sections, { edges, section })
  } catch (failure) {
    return { error: String((failure as Error)?.message ?? failure), status: 400 }
  }
  if (!result) return { error: `no section named ${section} on page ${page}`, status: 404 }

  const next = new Map(result.boards.map((board) => [board.name, board]))
  const tree = sectionTree(sections)
  const moves: ArrangedBoard[] = []
  const edits: BoardEdit[] = []
  let neighbours = 0
  for (const board of boards) {
    const to = next.get(board.name)
    if (!to || (to.x === board.x && to.y === board.y)) continue
    moves.push({
      name: board.name,
      before: { ...rectOf(board), ...(board.placed ? { placed: board.placed } : {}) },
      rect: rectOf(to),
    })
    edits.push({ name: board.name, x: to.x, y: to.y, ...(to.placed ? {} : { placed: null }) })
    if (section !== null && !tree.chain(board.section ?? null).includes(section)) neighbours += 1
  }
  if (moves.length === 0) return { canvas, arranged: { moves, neighbours, sections: [], after: {} } }

  const kept = new Map(result.sections.map((entry) => [entry.id, entry]))
  const dropped = sections.filter((entry) => AREA.some((key) => entry[key] !== kept.get(entry.id)?.[key]))
  const after: CanvasEdit = {
    boards: edits,
    ...(dropped.length > 0
      ? { sections: { set: dropped.map((entry) => areaOf(kept.get(entry.id) ?? entry)) } }
      : {}),
  }
  const applied = applyEdit(canvas, page, after)
  if ('error' in applied) return { error: applied.error, status: applied.status }
  return { canvas: applied.canvas, arranged: { moves, neighbours, sections: dropped.map(areaOf), after } }
}
