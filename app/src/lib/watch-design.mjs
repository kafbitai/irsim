import { existsSync, readdirSync, watch } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'

const RETRY_MS = 1000
const SHARED = 'shared'
const RECURSIVE = process.platform === 'darwin' || process.platform === 'win32'

const foldersIn = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => [join(dir, entry.name), ...foldersIn(join(dir, entry.name))])
  } catch {
    return []
  }
}

/**
 * Calls `onFile` with the path, relative to `dir`, of each changed file in `dir` and in its `shared` tree,
 * and `onReplaced` when `dir` itself was deleted and created again. Returns a function that stops it.
 *
 * On Linux it watches folders, not files: before Node 26 a recursive `fs.watch` there holds one watch
 * per inode, and reports nothing for a file after a rename replaced it.
 */
export const watchDesign = (dir, onFile, onReplaced = () => {}) => {
  const watchers = new Map()
  let retry = null
  let started = false
  let stopped = false
  let lost = false

  const forget = (path) => {
    for (const [folder, watcher] of watchers) {
      if (folder !== path && !folder.startsWith(path + sep)) continue
      watcher.close()
      watchers.delete(folder)
    }
  }

  const retryLater = () => {
    lost = true
    retry ??= setTimeout(() => {
      retry = null
      scan()
    }, RETRY_MS)
    retry.unref?.()
  }

  const onEvent = (folder, type, name) => {
    if (stopped || !name) return
    if (type === 'rename' && !RECURSIVE) {
      const path = join(folder, name)
      const self = name === basename(folder)
      if (self) {
        forget(folder)
        if (folder === dir) lost = true
      }
      forget(path)
      if (self || folder !== dir || name === SHARED) scan()
    }
    onFile(relative(dir, join(folder, name)))
  }

  const add = (folder) => {
    if (watchers.has(folder)) return
    const watcher = watch(folder, { recursive: RECURSIVE }, (type, name) => onEvent(folder, type, name))
    watcher.on('error', () => {
      forget(folder)
      retryLater()
    })
    watchers.set(folder, watcher)
    if (started && folder !== dir) onFile(relative(dir, folder))
  }

  const scan = () => {
    if (stopped) return
    try {
      add(dir)
      if (!RECURSIVE) {
        const shared = join(dir, SHARED)
        if (existsSync(shared)) for (const folder of [shared, ...foldersIn(shared)]) add(folder)
      }
    } catch {
      return retryLater()
    }
    if (!lost) return
    lost = false
    onReplaced()
  }

  scan()
  started = true
  return () => {
    stopped = true
    clearTimeout(retry)
    forget(dir)
  }
}
