import { createHash } from 'node:crypto'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { designDir } from './design-dir'
import { isWatched } from './events'
import { readShared } from './shared-folder'

export const REVISION_HEADER = 'x-irsim-revision'

/**
 * Changes when `canvas.json`, a board file or a shared file changes. It comes from the file stamps and not
 * from a counter, so it is the same after a server restart and covers edits made while no server ran.
 * Read it before the files it describes: an edit in between then shows as a difference.
 */
export const designRevision = async (): Promise<string> => {
  const dir = designDir()
  const names = (await readdir(dir).catch(() => [])).filter(isWatched).sort()
  const [shared, ...stamps] = await Promise.all([
    readShared().then(({ stamp }) => stamp),
    ...names.map(async (name) => {
      const info = await stat(join(dir, name)).catch(() => null)
      return info ? `${name}:${info.mtimeMs}:${info.size}:${info.ino}` : ''
    }),
  ])
  return createHash('sha1').update([shared, ...stamps].join('\n')).digest('hex')
}
