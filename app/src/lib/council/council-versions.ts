import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { ChangedBoard, Changes, ChangeSide } from '../changes-types'
import type { DesignFiles } from '../compare-designs.mjs'
import { framesIn, sizeIn } from '../design-versions'
import { comparedWith } from './climb-rule'
import { readCouncil, versionDir } from './council-store'

const REF = /^council-(k_[a-z0-9]+)-(\d{1,2})-([0-9a-f]{12})$/

export const isRoundRef = (ref: string): boolean => REF.test(ref)

/** The kept files of one version of a climb. The hash is in the ref, because a round that is asked again writes new files. */
const readVersion = async (id: string, version: number): Promise<{ ref: string; files: DesignFiles } | null> => {
  const dir = versionDir(id, version)
  try {
    const found = await readdir(dir, { recursive: true, withFileTypes: true })
    const paths = found.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort()
    if (paths.length === 0) return null
    const files = new Map<string, Uint8Array>()
    const hash = createHash('sha256')
    for (const path of paths) {
      const name = path.slice(dir.length + 1).split(sep).join('/')
      const content = await readFile(path)
      files.set(name, content)
      hash.update(`${name}\n${content.length}\n`).update(content)
    }
    return { ref: `council-${id}-${version}-${hash.digest('hex').slice(0, 12)}`, files }
  } catch {
    return null
  }
}

/** The files a round ref names, or null when they are gone or the round has other files now. */
export const roundFiles = async (ref: string): Promise<DesignFiles | null> => {
  const [, id, version] = REF.exec(ref) ?? []
  const kept = id && version ? await readVersion(id, Number(version)) : null
  return kept?.ref === ref ? kept.files : null
}

const nameOf = (version: number): string => (version === 0 ? 'Baseline' : `Round ${version}`)

/**
 * Each round of a climb against the version it was judged against, as a source of the change views.
 * It reads the files that the climb kept, so it also works after the copy is gone. Null when there is
 * no such climb.
 */
export const roundChanges = async (id: string): Promise<{ page: string; board: string; title: string; changes: Changes } | null> => {
  const council = await readCouncil(id)
  const climb = council?.climb
  if (!council || !climb) return null
  const kept = await Promise.all(climb.versions.map(({ images }, version) => (images.length > 0 ? readVersion(id, version) : null)))
  const sideOf = (version: number): ChangeSide | null => {
    const found = kept[version]
    if (!found) return null
    return { name: climb.copy, title: nameOf(version), src: `/b/at/${found.ref}/${climb.copy}`, ...sizeIn(found.files, framesIn(found.files), climb.copy) }
  }
  const boards = climb.versions.flatMap(({ result, why }, round): ChangedBoard[] => {
    const old = comparedWith(climb, round)?.index
    const before = old === undefined ? null : sideOf(old)
    const after = sideOf(round)
    if (old === undefined || !before || !after) return []
    const about = {
      kept: `${nameOf(round)} was kept.`,
      reverted: `${nameOf(round)} was reverted${why ? `: ${why}` : ''}.`,
      undecided: `${nameOf(round)} was not decided${why ? `: ${why}` : ''}.`,
      open: `The seats have not decided on round ${round} yet.`,
      baseline: '',
    }[result]
    return [{ name: `round-${round}`, title: nameOf(round), status: 'pair', labels: { before: nameOf(old), after: nameOf(round) }, about, before, after, changes: [] }]
  })
  return {
    page: council.page,
    board: council.board,
    title: council.title,
    changes: { base: { label: 'Baseline' }, heading: 'Rounds of this climb', boards, unchanged: [] },
  }
}
