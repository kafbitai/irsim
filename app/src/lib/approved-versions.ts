import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BOARD_NAME } from './board-name'
import { closureOf } from './closure'
import type { DesignFiles } from './compare-designs.mjs'
import { isRoundRef, roundFiles } from './council/council-versions'
import { dataDir } from './data-dir'
import { boardVersion, designAt, designNow, framesIn, FULL_COMMIT, sizeIn } from './design-versions'

/** A board with more than this is approved as usual, but its content is not kept. */
const MOST_BYTES = 50 * 1024 * 1024
const HASH = /^[0-9a-f]{12}$/
const REF = /^approval-([A-Za-z][A-Za-z0-9]*)-([0-9a-f]{12})$/

/**
 * `<Board>.json` in `.irsim/approved/`: the last approved version of a board. `hash` is the content
 * hash of the approval. `files` gives for each design file the name of its content in `files/`, so
 * boards that share an import or a shared file store it once.
 */
type Kept = { hash: string; at: string; width: number; height: number; files: Record<string, string> }

const folder = (): string => join(dataDir(), 'approved')
const contentFile = (id: string): string => join(folder(), 'files', id)
const listFile = (board: string): string => join(folder(), `${board}.json`)

const writeWhole = async (path: string, content: string | Uint8Array): Promise<void> => {
  const temp = `${path}.${process.pid}.tmp`
  await writeFile(temp, content)
  await rename(temp, path)
}

const readKept = async (board: string): Promise<Kept | null> => {
  try {
    const kept = JSON.parse(await readFile(listFile(board), 'utf8')) as Kept
    return HASH.test(kept.hash) && typeof kept.at === 'string' && kept.files !== null && typeof kept.files === 'object' ? kept : null
  } catch {
    return null
  }
}

/** Deletes the contents that no kept version names any more. */
const sweep = async (): Promise<void> => {
  const used = new Set<string>()
  for (const file of await readdir(folder())) {
    if (!file.endsWith('.json')) continue
    const kept = await readKept(file.slice(0, -'.json'.length))
    // An unreadable list could name any content, so nothing is deleted.
    if (kept === null) return
    for (const id of Object.values(kept.files)) used.add(id)
  }
  for (const id of await readdir(join(folder(), 'files'))) {
    if (!used.has(id)) await rm(contentFile(id), { force: true })
  }
}

/**
 * Keeps the content of boards that were just approved, in place of the version kept before. Call it
 * one at a time. A board that is no longer the approved version is left out. It never throws: an
 * approval counts also when its content could not be kept.
 */
export const keepApproved = async (approved: { board: string; hash: string; at: string }[]): Promise<void> => {
  try {
    const now = await designNow()
    await mkdir(join(folder(), 'files'), { recursive: true })
    const present = new Set(await readdir(join(folder(), 'files')))
    for (const { board, hash, at } of approved) {
      const version = BOARD_NAME.test(board) ? boardVersion(now, board) : null
      // Read after the files, so an edit in between shows as another hash.
      const same = version !== null && (await closureOf(board)).content === hash
      const contents = [...(version ?? [])].map(([path, content]) => ({ path, bytes: Buffer.from(content as Uint8Array) }))
      if (!same || contents.reduce((sum, { bytes }) => sum + bytes.length, 0) > MOST_BYTES) {
        // The version kept before is not the last approval any more.
        await rm(listFile(board), { force: true })
        continue
      }
      const files: Record<string, string> = {}
      for (const { path, bytes } of contents) {
        const id = createHash('sha256').update(bytes).digest('hex')
        files[path] = id
        if (present.has(id)) continue
        await writeWhole(contentFile(id), bytes)
        present.add(id)
      }
      await writeWhole(listFile(board), `${JSON.stringify({ hash, at, ...sizeIn(version, framesIn(version), board), files } satisfies Kept)}\n`)
    }
    await sweep()
  } catch {
    // A full disk or a read-only data folder: there is then no approved version to compare with.
  }
}

/** The version kept for the last approval of a board, or null. */
export const approvedVersion = async (board: string): Promise<(Omit<Kept, 'files'> & { ref: string }) | null> => {
  const kept = await readKept(board)
  if (kept === null) return null
  const { files: _files, ...rest } = kept
  return { ref: `approval-${board}-${kept.hash}`, ...rest }
}

const readApproved = async (board: string, hash: string): Promise<DesignFiles | null> => {
  const kept = await readKept(board)
  if (kept?.hash !== hash) return null
  try {
    return new Map(
      await Promise.all(
        Object.entries(kept.files).map(async ([path, id]) => [path, await readFile(contentFile(id))] as const),
      ),
    )
  } catch {
    return null
  }
}

/** Whether `ref` can stand in `/b/at/<ref>/<Board>`: a full commit, the approved version of a board, or a round of a climb. */
export const isVersionRef = (ref: string): boolean => FULL_COMMIT.test(ref) || REF.test(ref) || isRoundRef(ref)

/** The design files of a version, or null when it is not known or no longer kept. */
export const filesAt = (ref: string): Promise<DesignFiles | null> => {
  if (isRoundRef(ref)) return roundFiles(ref)
  const [, board, hash] = REF.exec(ref) ?? []
  return board && hash ? readApproved(board, hash) : designAt(ref)
}
