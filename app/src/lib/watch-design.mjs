import { lstatSync, readdirSync, realpathSync, statSync, watch } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'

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

const isFolder = (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false

/** The file that the symbolic link `path` ends at, `null` for anything else. */
const linkedFile = (path) => {
  try {
    if (!lstatSync(path).isSymbolicLink()) return null
    const target = realpathSync(path)
    return isFolder(target) ? null : target
  } catch {
    return null
  }
}

/**
 * Calls `onFile` with the path, relative to `dir`, of each changed file in `dir` and in its `shared` tree,
 * and `onReplaced` when `dir` itself was deleted and created again. Returns a function that stops it.
 *
 * On Linux it watches folders, not files: before Node 26 a recursive `fs.watch` there holds one watch
 * per inode, and reports nothing for a file after a rename replaced it. For a file in `dir` that is a
 * symbolic link it also watches the folder that holds the target.
 */
export const watchDesign = (dir, onFile, onReplaced = () => {}) => {
  const watchers = new Map()
  /** The target of each link in `dir` by its name, and one watcher for each folder that holds targets. */
  const links = new Map()
  const linkFolders = new Map()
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
      forget(path)
      if (self) {
        forget(folder)
        if (folder === dir) lost = true
        scan()
      } else if (folder !== dir || name === SHARED) addTree(path)
      if (folder === dir) follow(name)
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

  /** Watches `root` and the folders in it. One that cannot be watched does not stop the others. */
  const addTree = (root) => {
    if (!isFolder(root)) return
    for (const folder of [root, ...foldersIn(root)]) {
      try {
        add(folder)
      } catch {}
    }
  }

  const unfollow = (name) => {
    const target = links.get(name)
    if (target === undefined) return
    links.delete(name)
    const folder = dirname(target)
    if ([...links.values()].some((other) => dirname(other) === folder)) return
    linkFolders.get(folder)?.close()
    linkFolders.delete(folder)
  }

  const follow = (name) => {
    const target = linkedFile(join(dir, name))
    if (links.get(name) === (target ?? undefined)) return
    unfollow(name)
    if (target === null) return
    links.set(name, target)
    const folder = dirname(target)
    if (linkFolders.has(folder)) return
    try {
      const watcher = watch(folder, (_type, changed) => {
        for (const [link, file] of links) if (file === join(folder, changed ?? '')) onFile(link)
      })
      watcher.on('error', () => {
        watcher.close()
        if (linkFolders.get(folder) === watcher) linkFolders.delete(folder)
      })
      linkFolders.set(folder, watcher)
    } catch {}
  }

  const scan = () => {
    if (stopped) return
    try {
      add(dir)
      if (!RECURSIVE) for (const name of new Set([...links.keys(), ...readdirSync(dir)])) follow(name)
    } catch {
      return retryLater()
    }
    if (!RECURSIVE) addTree(join(dir, SHARED))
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
    for (const name of [...links.keys()]) unfollow(name)
  }
}
