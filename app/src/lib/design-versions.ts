import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { BOARD_SUFFIX, isBoardSource, LEGACY_SUFFIX } from './board-file.mjs'
import { BOARD_NAME } from './board-name'
import { importsOf } from './closure'
import type { DesignFiles } from './compare-designs.mjs'
import { designDir } from './design-dir'
import type { FrameSource } from './frame-document'
import { readBoardMeta } from './lint-design.mjs'

const run = promisify(execFile)

export const FULL_COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** The commit a changed board is compared with. `label` is the branch it was found on, or null when only HEAD is known. */
export type BaseCommit = { commit: string; label: string | null }

const git = async (...args: string[]): Promise<string | null> => {
  try {
    const { stdout } = await run('git', ['-C', designDir(), ...args])
    return stdout.trim()
  } catch {
    return null
  }
}

/** The names a repository uses for its main branch: what the remote says, then the usual two. */
const mainBranch = async (): Promise<string | null> => {
  const remote = await git('symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD')
  const names = [remote?.replace(/^origin\//, ''), 'main', 'master'].filter((name): name is string => !!name)
  for (const name of names) {
    for (const ref of [`refs/remotes/origin/${name}`, `refs/heads/${name}`]) {
      if (await git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`)) return name
    }
  }
  return null
}

/**
 * The commit where the checked out branch left the main branch. The local and the remote main can be
 * at different commits, and the later of the two starting points counts, so an old local main does
 * not show the work of others as changed. On the main branch itself, or without one, it is HEAD, so
 * only what is not committed counts. Null without a commit.
 */
export const branchBase = async (): Promise<BaseCommit | null> => {
  const head = await git('rev-parse', '--verify', '--quiet', 'HEAD^{commit}')
  if (!head) return null
  const main = await mainBranch()
  if (main === null) return { commit: head, label: null }
  if ((await git('rev-parse', '--abbrev-ref', 'HEAD')) === main) return { commit: head, label: main }
  const [remote, local] = await Promise.all(
    [`refs/remotes/origin/${main}`, `refs/heads/${main}`].map((ref) => git('merge-base', 'HEAD', ref)),
  )
  if (!remote || !local) return { commit: remote || local || head, label: remote || local ? main : null }
  const localIsLater = (await git('merge-base', '--is-ancestor', remote, local)) !== null
  return { commit: localIsLater ? local : remote, label: main }
}

const isDesignFile = (path: string): boolean =>
  path.startsWith('shared/')
    ? !path.split('/').some((part) => part.startsWith('.'))
    : !path.includes('/') && (path === 'canvas.json' || path.endsWith(BOARD_SUFFIX))

const readFolder = async (dir: string): Promise<DesignFiles> => {
  const files = new Map<string, Buffer>()
  const read = async (folder: string): Promise<void> => {
    const entries = await readdir(join(dir, folder), { withFileTypes: true }).catch(() => [])
    await Promise.all(
      entries.map(async (entry) => {
        const path = folder + entry.name
        if (entry.isDirectory()) return isDesignFile(`${path}/`) ? read(`${path}/`) : undefined
        const bytes = entry.isFile() && isDesignFile(path) ? await readFile(join(dir, path)).catch(() => null) : null
        if (bytes) files.set(path, bytes)
      }),
    )
  }
  await read('')
  return files
}

/**
 * Checks the design folder of a commit out into a temporary folder and reads it. That way git applies
 * its filters (Git LFS, line ends) as in the working tree. An index of its own keeps the index and the
 * files of the repository as they are.
 */
const readCommit = async (commit: string): Promise<DesignFiles | null> => {
  const [root, prefix] = await Promise.all([git('rev-parse', '--show-toplevel'), git('rev-parse', '--show-prefix')])
  if (root === null || prefix === null || (await git('cat-file', '-e', `${commit}^{commit}`)) === null) return null
  const tree = `${commit}:${prefix.replace(/\/$/, '')}`
  if ((await git('cat-file', '-e', tree)) === null) return new Map()
  const work = await mkdtemp(join(tmpdir(), 'irsim-version-'))
  try {
    const env = { ...process.env, GIT_INDEX_FILE: join(work, 'index') }
    await run('git', ['-C', root, 'read-tree', ...(prefix ? [`--prefix=${prefix}`] : []), tree], { env })
    await run('git', ['-C', root, 'checkout-index', '--all', `--prefix=${join(work, 'tree')}/`], { env })
    return await readFolder(join(work, 'tree', prefix))
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

const KEPT = 2
const commits = new Map<string, Promise<DesignFiles | null>>()

/** The design folder at a commit, or null when git does not know the commit. A commit never changes, so the last few stay in memory. */
export const designAt = (commit: string): Promise<DesignFiles | null> => {
  if (!FULL_COMMIT.test(commit)) return Promise.resolve(null)
  const key = `${designDir()}\n${commit}`
  const reading = commits.get(key) ?? readCommit(commit).catch(() => null)
  commits.delete(key)
  commits.set(key, reading)
  void reading.then((files) => files === null && commits.delete(key))
  for (const old of commits.keys()) {
    if (commits.size <= KEPT) break
    commits.delete(old)
  }
  return reading
}

/** The design folder as it is on disk now. */
export const designNow = (): Promise<DesignFiles> => readFolder(designDir())

const textOf = (files: DesignFiles, path: string): string | null => {
  const content = files.get(path)
  if (content === undefined) return null
  return typeof content === 'string' ? content : Buffer.from(content).toString('utf8')
}

const boardFileIn = (files: DesignFiles, name: string): { file: string; source: string } | null => {
  const current = textOf(files, `${name}${BOARD_SUFFIX}`)
  if (current !== null && isBoardSource(current)) return { file: `${name}${BOARD_SUFFIX}`, source: current }
  const legacy = textOf(files, `${name}${LEGACY_SUFFIX}`)
  return legacy === null ? null : { file: `${name}${LEGACY_SUFFIX}`, source: legacy }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The frames `canvas.json` of this version lists, by board name. Read it once for many boards. */
export const framesIn = (files: DesignFiles): Map<string, Record<string, unknown>> => {
  const frames = new Map<string, Record<string, unknown>>()
  let canvas: unknown
  try {
    canvas = JSON.parse(textOf(files, 'canvas.json') ?? 'null')
  } catch {
    return frames
  }
  const pages = isObject(canvas) && Array.isArray(canvas.pages) ? canvas.pages.filter(isObject) : []
  for (const page of pages) {
    for (const entry of Array.isArray(page.boards) ? page.boards : []) {
      if (isObject(entry) && typeof entry.name === 'string' && !frames.has(entry.name)) frames.set(entry.name, entry)
    }
  }
  return frames
}

const sourceNameOf = (name: string, entry: Record<string, unknown> | undefined): string =>
  typeof entry?.board === 'string' && BOARD_NAME.test(entry.board) ? entry.board : name

/** The size of a board's frame, with the same defaults as `readCanvasPages`. */
export const sizeIn = (
  files: DesignFiles,
  frames: ReturnType<typeof framesIn>,
  name: string,
): { width: number; height: number } => {
  const entry = frames.get(name)
  let meta: { width?: number; height?: number } = {}
  try {
    meta = readBoardMeta(boardFileIn(files, sourceNameOf(name, entry))?.source ?? '')
  } catch {}
  const pick = (own: unknown, fallback: number): number => (typeof own === 'number' && own > 0 ? own : fallback)
  return { width: pick(entry?.width, meta.width ?? 1440), height: pick(entry?.height, meta.height ?? 900) }
}

/** A board of this version with its imports and shared files, for `frameDocument`. Null when the version has no such board. */
export const frameIn = (
  files: DesignFiles,
  name: string,
): (FrameSource & { root: string; fileOf: (name: string) => string }) | null => {
  const entry = framesIn(files).get(name)
  const source = sourceNameOf(name, entry)
  const root = boardFileIn(files, source)
  if (root === null) return null
  const boards: Record<string, string> = { [name]: root.source }
  const missing: string[] = []
  const seen = new Set([source])
  const waiting = importsOf(root.source)
  for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
    if (seen.has(next)) continue
    seen.add(next)
    const found = BOARD_NAME.test(next) ? boardFileIn(files, next) : null
    if (found === null) {
      missing.push(next)
      continue
    }
    boards[next] = found.source
    waiting.push(...importsOf(found.source))
  }
  const shared = [...files.keys()].filter((path) => path.startsWith('shared/')).map((path) => path.slice(7)).sort()
  const props = isObject(entry?.props) ? entry.props : undefined
  return {
    root: root.source,
    boards,
    missing,
    source,
    props,
    shared: {
      css: shared
        .filter((path) => path.endsWith('.css'))
        .map((path) => `/* ${path} */\n${textOf(files, `shared/${path}`)}\n`)
        .join(''),
      modules: shared.filter((path) => /\.m?js$/.test(path)),
    },
    fileOf: (board) => boardFileIn(files, board)?.file ?? `${board}${BOARD_SUFFIX}`,
  }
}

/**
 * The part of a design that one board needs: its file, the boards it imports, the shared files, and
 * a `canvas.json` with this frame only. Null when the version has no such board.
 */
export const boardVersion = (files: DesignFiles, name: string): DesignFiles | null => {
  const frame = frameIn(files, name)
  if (frame === null) return null
  const part = new Map<string, string | Uint8Array>()
  const entry = framesIn(files).get(name)
  if (entry) part.set('canvas.json', Buffer.from(JSON.stringify({ pages: [{ id: 'page', title: '', boards: [entry] }] })))
  const paths = [
    ...Object.keys(frame.boards).map((board) => frame.fileOf(board === name ? frame.source : board)),
    ...[...files.keys()].filter((path) => path.startsWith('shared/')),
  ]
  for (const path of paths) {
    const content = files.get(path)
    if (content !== undefined) part.set(path, content)
  }
  return part
}
