import type { ChangedBoard, Changes, ChangeSide } from './changes-types'
import { closureOf } from './closure'
import { compareDesigns, type ComparedBoard, type DesignComparison, type DesignFiles } from './compare-designs'
import { designDir } from './design-dir'
import { branchBase, designAt, designNow, framesIn, sizeIn } from './design-versions'

type Compared = { key: string; comparison: DesignComparison; before: DesignFiles | null; after: DesignFiles }
let last: Compared | undefined

/** Comparing a folder of some hundred boards takes a noticeable moment, so the last answer is kept until the folder changes. */
const compareWith = async (commit: string | null, revision: string): Promise<Compared> => {
  const key = [designDir(), commit, revision].join('\n')
  if (last?.key === key) return last
  const [before, after] = await Promise.all([commit === null ? null : designAt(commit), designNow()])
  const compared = { key, comparison: compareDesigns(before, after), before, after }
  // A commit that could not be read may be readable on the next try.
  if (commit === null || before !== null) last = compared
  return compared
}

/**
 * The boards of a page that differ from the commit where the branch left the main branch. `revision`
 * is the `designRevision` read before this call.
 */
export const branchChanges = async (pageId: string, revision: string): Promise<Changes> => {
  const base = await branchBase()
  const { comparison, before, after } = await compareWith(base?.commit ?? null, revision)
  const framesAfter = framesIn(after)
  const newSide = async ({ name, title }: ComparedBoard): Promise<ChangeSide> => ({
    name,
    title,
    src: `/b/${encodeURIComponent(name)}?h=${(await closureOf(name)).render}`,
    ...sizeIn(after, framesAfter, name),
  })
  const onPage = (board: ComparedBoard): boolean => board.page === pageId
  if (comparison.status === 'no-baseline' || base === null || before === null) {
    const unchanged = [...framesAfter].map(([name, { title }]) => ({ name, title: typeof title === 'string' && title ? title : name }))
    return { base: null, boards: [], unchanged }
  }
  const framesBefore = framesIn(before)
  const oldSide = ({ name, title }: ComparedBoard): ChangeSide => ({
    name,
    title,
    src: `/b/at/${base.commit}/${encodeURIComponent(name)}`,
    ...sizeIn(before, framesBefore, name),
  })
  const pair =
    (status: 'changed' | 'renamed') =>
    async (entry: (typeof comparison.changed)[number]): Promise<ChangedBoard> => ({
      name: entry.after.name,
      title: entry.after.title,
      status,
      before: oldSide(entry.before),
      after: await newSide(entry.after),
      changes: entry.changes,
    })
  const boards = await Promise.all([
    ...comparison.changed.filter(({ after: board }) => onPage(board)).map(pair('changed')),
    ...comparison.renamed.filter(({ after: board }) => onPage(board)).map(pair('renamed')),
    ...comparison.added.filter(onPage).map(async (board): Promise<ChangedBoard> => {
      const { name, title } = board
      return { name, title, status: 'new', before: null, after: await newSide(board), changes: [] }
    }),
    ...comparison.removed.filter(onPage).map(async (board): Promise<ChangedBoard> => {
      const { name, title } = board
      return { name, title, status: 'removed', before: oldSide(board), after: null, changes: [] }
    }),
  ])
  return {
    base: { label: base.label ?? 'last commit', detail: base.commit.slice(0, 7) },
    boards,
    unchanged: comparison.unchanged.filter(onPage).map(({ name, title }) => ({ name, title })),
  }
}
