import { BOARD_SUFFIX, isBoardSource, LEGACY_SUFFIX, legacyFormOf } from './board-file.mjs'
import { BOARD_NAME } from './board-name'
import { importsOf, stableJson } from './closure'
import { readBoardMeta } from './lint-design.mjs'

/** The files of one design version, by path relative to the design folder: `Home.html`, `canvas.json`, `shared/a.css`. */
export type DesignFiles = ReadonlyMap<string, string | Uint8Array>

/**
 * Why a board changed. `source`: its own file. `import`: a board it imports, directly or through
 * another one, or the board file this frame renders. `shared`: a file of `shared/`. `board`: the
 * frame renders another board file. `frame`: its width, height or device. `variant`: its base or label.
 */
export type BoardChange =
  | { kind: 'source' | 'title' | 'props' | 'board' | 'frame' | 'variant' }
  | { kind: 'import'; name: string }
  | { kind: 'shared'; path: string }

export type ComparedBoard = {
  name: string
  title: string
  /** The page id, or null for a board file that `canvas.json` does not list. */
  page: string | null
  /** The base board, when this board is a variant. */
  variantOf?: string
  variantLabel?: string
}

export type DesignComparison =
  | { status: 'no-baseline' }
  | {
      status: 'compared'
      added: ComparedBoard[]
      removed: ComparedBoard[]
      changed: { before: ComparedBoard; after: ComparedBoard; changes: BoardChange[] }[]
      /** `changes` is empty when only the name changed. */
      renamed: { before: ComparedBoard; after: ComparedBoard; changes: BoardChange[] }[]
      unchanged: ComparedBoard[]
      /** Every added, changed or removed file of `shared/`, also one that no board is known to use. */
      sharedFiles: string[]
    }

type Frame = {
  info: ComparedBoard
  /** The board file this frame renders, which is its own name unless `canvas.json` sets `board`. */
  file: string
  props: string
  size: string
}
type Design = { sources: Map<string, string>; frames: Map<string, Frame>; shared: Map<string, Buffer> }

const TITLE = /<title>[\s\S]*?<\/title>/
const SHARED = 'shared/'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const bytesOf = (content: string | Uint8Array): Buffer =>
  typeof content === 'string' ? Buffer.from(content) : Buffer.from(content.buffer, content.byteOffset, content.byteLength)

const metaOf = (source: string): { title: string; width?: number; height?: number } => {
  try {
    return readBoardMeta(source)
  } catch {
    return { title: '' }
  }
}

const sourcesOf = (files: DesignFiles): Map<string, string> => {
  const sources = new Map<string, string>()
  const read = (suffix: string, accepts: (source: string) => boolean) => {
    for (const [path, content] of files) {
      if (!path.endsWith(suffix)) continue
      const name = path.slice(0, -suffix.length)
      if (!BOARD_NAME.test(name) || sources.has(name)) continue
      const source = bytesOf(content).toString('utf8')
      if (accepts(source)) sources.set(name, legacyFormOf(source))
    }
  }
  read(BOARD_SUFFIX, isBoardSource)
  read(LEGACY_SUFFIX, () => true)
  return sources
}

const pagesOf = (files: DesignFiles, version: string): Record<string, unknown>[] => {
  const content = files.get('canvas.json')
  if (content === undefined) return []
  let canvas: unknown
  try {
    canvas = JSON.parse(bytesOf(content).toString('utf8'))
  } catch {
    throw new Error(`canvas.json of the ${version} version is not valid JSON`)
  }
  return isObject(canvas) && Array.isArray(canvas.pages) ? canvas.pages.filter(isObject) : []
}

const frameOf = (entry: Record<string, unknown>, name: string, file: string, source: string, page: string | null): Frame => {
  const meta = metaOf(source)
  const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() !== '' ? value : undefined
  const variantOf = text(entry.variantOf)
  const variantLabel = text(entry.variantLabel)
  return {
    info: {
      name,
      title: text(entry.title) ?? (meta.title || name),
      page,
      ...(variantOf === undefined ? {} : { variantOf }),
      ...(variantLabel === undefined ? {} : { variantLabel }),
    },
    file,
    props: isObject(entry.props) && Object.keys(entry.props).length > 0 ? stableJson(entry.props) : '',
    size: stableJson([entry.width ?? meta.width ?? null, entry.height ?? meta.height ?? null, entry.device ?? null]),
  }
}

const readDesign = (files: DesignFiles, version: string): Design => {
  const sources = sourcesOf(files)
  const frames = new Map<string, Frame>()
  for (const page of pagesOf(files, version)) {
    for (const entry of Array.isArray(page.boards) ? page.boards : []) {
      if (!isObject(entry) || typeof entry.name !== 'string' || frames.has(entry.name)) continue
      const file = typeof entry.board === 'string' && BOARD_NAME.test(entry.board) ? entry.board : entry.name
      const source = sources.get(file)
      if (source === undefined) continue
      frames.set(entry.name, frameOf(entry, entry.name, file, source, typeof page.id === 'string' ? page.id : null))
    }
  }
  for (const [name, source] of sources) {
    if (!frames.has(name)) frames.set(name, frameOf({}, name, name, source, null))
  }
  const shared = new Map<string, Buffer>()
  for (const [path, content] of files) {
    if (path.startsWith(SHARED) && !path.split('/').some((part) => part.startsWith('.'))) shared.set(path, bytesOf(content))
  }
  return { sources, frames, shared }
}

const untitled = (source: string | undefined): string | undefined => source?.replace(TITLE, '<title></title>')

/** `source` with the imports of and links to each renamed board under its new name. */
const withNames = (source: string, names: ReadonlyMap<string, string>): string => {
  if (names.size === 0) return source
  return source
    .replace(/(<dc-import\s+name=)(["'])([^"']*)\2/g, (tag, open, quote, name) =>
      names.has(name) ? `${open}${quote}${names.get(name)}${quote}` : tag,
    )
    .replace(/(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9]*)(?=(?:\.dc)?\.html\b)/g, (name) => names.get(name) ?? name)
}

/** The board file `root` and every board it imports, with the ones that have no file. */
const reachOf = (sources: Map<string, string>, root: string): Set<string> => {
  const reach = new Set([root])
  for (const name of reach) for (const next of importsOf(sources.get(name) ?? '')) reach.add(next)
  return reach
}

/**
 * Pairs each removed board with the added board that has the same source, apart from the title, and
 * the same props. Several equal boards are told apart by their title, and stay added and removed
 * when that does not settle it. A round can make more boards equal, because they import or link to a
 * board that was renamed, so it repeats until a round finds nothing.
 */
const findRenames = (before: Design, after: Design): Map<string, string> => {
  const names = new Map<string, string>()
  const taken = new Set<string>()
  const keyOf = (design: Design, frame: Frame, renames: ReadonlyMap<string, string>): string => {
    const own = frame.file === frame.info.name
    const { variantOf } = frame.info
    return JSON.stringify([
      own ? untitled(withNames(design.sources.get(frame.file) ?? '', renames)) : null,
      own ? null : (renames.get(frame.file) ?? frame.file),
      frame.props,
      variantOf === undefined ? null : (renames.get(variantOf) ?? variantOf),
    ])
  }
  const grouped = (frames: Frame[], key: (frame: Frame) => string): Map<string, Frame[]> => {
    const groups = new Map<string, Frame[]>()
    for (const frame of frames) {
      const id = key(frame)
      groups.set(id, [...(groups.get(id) ?? []), frame])
    }
    return groups
  }
  const pair = (gone: Frame[], fresh: Frame[]): boolean => {
    const [from] = gone
    const [to] = fresh
    if (!from || !to || gone.length > 1 || fresh.length > 1) return false
    names.set(from.info.name, to.info.name)
    taken.add(to.info.name)
    return true
  }
  for (let found = true; found; ) {
    found = false
    const known = new Map(names)
    const gone = [...before.frames.values()].filter(({ info }) => !after.frames.has(info.name) && !names.has(info.name))
    const fresh = [...after.frames.values()].filter(({ info }) => !before.frames.has(info.name) && !taken.has(info.name))
    const freshByKey = grouped(fresh, (frame) => keyOf(after, frame, new Map()))
    for (const [key, from] of grouped(gone, (frame) => keyOf(before, frame, known))) {
      const to = freshByKey.get(key) ?? []
      if (pair(from, to)) {
        found = true
        continue
      }
      const toByTitle = grouped(to, (frame) => frame.info.title)
      for (const [title, same] of grouped(from, (frame) => frame.info.title)) {
        if (pair(same, toByTitle.get(title) ?? [])) found = true
      }
    }
  }
  return names
}

/**
 * Compares two versions of a design folder. It reads no disk, so a version can come from a git
 * commit, an export folder or a store. A null `before`, or one that holds no board, is no baseline.
 *
 * Moving a board on the canvas, or to another section or page, is not a change. It throws when a
 * `canvas.json` is not valid JSON, because variants and frames cannot be told without it.
 */
export const compareDesigns = (beforeFiles: DesignFiles | null, afterFiles: DesignFiles): DesignComparison => {
  if (beforeFiles === null) return { status: 'no-baseline' }
  const before = readDesign(beforeFiles, 'baseline')
  if (before.frames.size === 0) return { status: 'no-baseline' }
  const after = readDesign(afterFiles, 'proposed')
  const renames = findRenames(before, after)
  const nameAfter = (name: string): string => renames.get(name) ?? name
  const nameBefore = new Map([...renames].map(([from, to]) => [to, from]))

  // Following a renamed board in an import or a link is not a change of the board that does so.
  const sameText = (from: string | undefined, to: string | undefined): boolean =>
    from === to || (from !== undefined && to !== undefined && withNames(from, renames) === to)

  const changedFiles = new Set<string>()
  for (const name of new Set([...[...before.sources.keys()].map(nameAfter), ...after.sources.keys()])) {
    const from = before.sources.get(nameBefore.get(name) ?? name)
    if (!sameText(untitled(from), untitled(after.sources.get(name)))) changedFiles.add(name)
  }

  const sharedFiles = [...new Set([...before.shared.keys(), ...after.shared.keys()])]
    .filter((path) => {
      const from = before.shared.get(path)
      const to = after.shared.get(path)
      return !from || !to || !from.equals(to)
    })
    .sort()
  // Every frame loads all shared CSS and modules. Any other file, such as an image, counts where its name is written.
  const isCode = (path: string): boolean => /\.(?:css|js|mjs)$/.test(path)
  const mentions = (text: string, path: string): boolean => {
    const file = path.slice(path.lastIndexOf('/') + 1)
    return text.includes(file) || text.includes(encodeURI(file))
  }
  const sharedCode = [before, after]
    .flatMap(({ shared }) => [...shared].filter(([path]) => isCode(path)).map(([, bytes]) => bytes.toString('utf8')))
    .join('\n')
  const sharedByAll = new Set(sharedFiles.filter((path) => isCode(path) || mentions(sharedCode, path)))

  const changesOf = (from: Frame, to: Frame): BoardChange[] => {
    const changes: BoardChange[] = []
    const own = to.file === to.info.name
    if (nameAfter(from.file) !== to.file) changes.push({ kind: 'board' })
    else if (own && changedFiles.has(to.file)) changes.push({ kind: 'source' })
    if (from.info.title !== to.info.title) changes.push({ kind: 'title' })
    if (from.props !== to.props) changes.push({ kind: 'props' })
    if (from.size !== to.size) changes.push({ kind: 'frame' })
    const base = from.info.variantOf
    if ((base && nameAfter(base)) !== to.info.variantOf || from.info.variantLabel !== to.info.variantLabel) {
      changes.push({ kind: 'variant' })
    }
    const reachBefore = reachOf(before.sources, from.file)
    const reachAfter = reachOf(after.sources, to.file)
    const mapped = new Set([...reachBefore].map(nameAfter))
    for (const name of reachAfter) {
      // The import still has the old name of a renamed board, so it finds no board now.
      if (renames.has(name) && reachBefore.has(name)) changes.push({ kind: 'import', name })
      if ((own && name === to.file) || !mapped.has(name) || !changedFiles.has(name)) continue
      changes.push({ kind: 'import', name })
    }
    const text = [
      ...[...reachBefore].map((name) => before.sources.get(name) ?? ''),
      ...[...reachAfter].map((name) => after.sources.get(name) ?? ''),
      from.props,
      to.props,
    ].join('\n')
    for (const path of sharedFiles) {
      if (sharedByAll.has(path) || mentions(text, path)) changes.push({ kind: 'shared', path })
    }
    return changes
  }

  const result: Extract<DesignComparison, { status: 'compared' }> = {
    status: 'compared',
    added: [],
    removed: [],
    changed: [],
    renamed: [],
    unchanged: [],
    sharedFiles,
  }
  for (const [name, to] of after.frames) {
    const oldName = nameBefore.get(name)
    const from = before.frames.get(oldName ?? name)
    if (!from) {
      result.added.push(to.info)
      continue
    }
    const changes = changesOf(from, to)
    const pair = { before: from.info, after: to.info, changes }
    if (oldName !== undefined) result.renamed.push(pair)
    else if (changes.length > 0) result.changed.push(pair)
    else result.unchanged.push(to.info)
  }
  for (const [name, from] of before.frames) {
    if (!after.frames.has(name) && !renames.has(name)) result.removed.push(from.info)
  }
  return result
}
