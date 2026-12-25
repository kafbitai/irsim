import { approvedVersion, filesAt } from './approved-versions'
import { readCanvasPages } from './canvas-pages'
import type { ApprovalChanges, ChangedBoard, Changes, ChangeSide } from './changes-types'
import { closureOf } from './closure'
import { compareDesigns, type ComparedBoard, type DesignComparison, type DesignFiles } from './compare-designs.mjs'
import { designDir } from './design-dir'
import { boardVersion, branchBase, designAt, designNow, framesIn, sizeIn } from './design-versions'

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

/** The boards of a page that differ from the version the user approved last. */
export const approvalChanges = async (pageId: string): Promise<ApprovalChanges> => {
  const page = (await readCanvasPages()).find(({ id }) => id === pageId)
  const now = await designNow()
  const frames = framesIn(now)
  const boards: ChangedBoard[] = []
  const unchanged: Changes['unchanged'] = []
  const without: Changes['unchanged'] = []
  const approvedAt: Record<string, string> = {}
  for (const { name, title: given } of page?.boards ?? []) {
    const title = given || name
    const kept = await approvedVersion(name)
    if (!kept) {
      without.push({ name, title })
      continue
    }
    const { content, render } = await closureOf(name)
    const before = { width: kept.width, height: kept.height }
    const after = sizeIn(now, frames, name)
    // The content hash does not hold the size of the frame.
    if (content === kept.hash && before.width === after.width && before.height === after.height) {
      approvedAt[name] = kept.at
      unchanged.push({ name, title })
      continue
    }
    const old = await filesAt(kept.ref)
    const current = boardVersion(now, name)
    if (!old || !current) {
      without.push({ name, title })
      continue
    }
    approvedAt[name] = kept.at
    const comparison = compareDesigns(old, current)
    const entry = comparison.status === 'compared' ? comparison.changed.find((item) => item.after.name === name) : undefined
    const encoded = encodeURIComponent(name)
    boards.push({
      name,
      title,
      status: 'changed',
      before: { name, title: entry?.before.title ?? title, src: `/b/at/${kept.ref}/${encoded}`, ...before },
      after: { name, title, src: `/b/${encoded}?h=${render}`, ...after },
      changes: entry?.changes ?? [],
    })
  }
  return { base: { label: 'Last approval', text: 'the last approval' }, boards, unchanged, without, approvedAt }
}
