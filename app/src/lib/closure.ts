import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { boardFileName, boardFileNameIn, importsOf, legacyFormOf, textOfFile } from './board-file.mjs'
import { BOARD_NAME } from './board-name'
import { stableJson, type DesignFiles } from './compare-designs.mjs'
import { designDir } from './design-dir'
import { readShared, sharedFromFiles, type Shared } from './shared-folder'

export { importsOf }

/**
 * `hash` follows file stamps (mtime and size), cheap for caching. `content` follows the sources
 * only, so a touch, a checkout or a save with no change leaves it as it was. `render` is `content`
 * without the root board's name, so a byte-identical copy under another name shares a thumbnail.
 */
export type Closure = {
  boards: Record<string, string>
  missing: string[]
  hash: string
  content: string
  render: string
  shared: { css: string; modules: string[] }
  source: string
  props?: Record<string, unknown>
}

type FrameConfig = { source: string; props?: Record<string, unknown>; propsKey: string }
type CanvasIndex = { stamp: string; frames: Map<string, FrameConfig[]> }
type Entry = {
  closure: Closure
  stamps: Map<string, string>
  shared: string
  source: string
  propsKey: string
}

const cache = new Map<string, Entry>()
const canvasCache = new Map<string, CanvasIndex>()

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parseCanvasFrames = (text: string): Map<string, FrameConfig[]> => {
  const frames = new Map<string, FrameConfig[]>()
  try {
    const parsed = JSON.parse(text) as { pages?: unknown }
    if (Array.isArray(parsed?.pages)) {
      for (const page of parsed.pages) {
        if (!isPlainObject(page) || !Array.isArray(page.boards)) continue
        for (const entry of page.boards) {
          if (!isPlainObject(entry) || typeof entry.name !== 'string') continue
          const source =
            typeof entry.board === 'string' && BOARD_NAME.test(entry.board)
              ? entry.board
              : entry.name
          const props = isPlainObject(entry.props) ? entry.props : undefined
          const propsKey = props && Object.keys(props).length > 0 ? stableJson(props) : ''
          const list = frames.get(entry.name) ?? []
          list.push({ source, ...(props ? { props } : {}), propsKey })
          frames.set(entry.name, list)
        }
      }
    }
  } catch {
    // Malformed canvas.json: fall back to direct board file lookup.
  }
  return frames
}

const pickFrameConfig = (
  frames: Map<string, FrameConfig[]>,
  board: string,
  hasBoard: (name: string) => boolean,
): FrameConfig => {
  const candidates = frames.get(board)
  if (candidates) {
    for (const candidate of candidates) {
      if (hasBoard(candidate.source)) return candidate
    }
  }
  return { source: board, propsKey: '' }
}

const frameConfigOf = async (dir: string, board: string): Promise<FrameConfig> => {
  const file = join(dir, 'canvas.json')
  let stamp = 'missing'
  try {
    const info = await stat(file)
    stamp = `${info.mtimeMs}:${info.size}`
  } catch {
    canvasCache.delete(dir)
    return { source: board, propsKey: '' }
  }
  let index = canvasCache.get(dir)
  if (!index || index.stamp !== stamp) {
    let text = ''
    try {
      text = await readFile(file, 'utf8')
    } catch {
      text = ''
    }
    index = { stamp, frames: parseCanvasFrames(text) }
    canvasCache.set(dir, index)
  }
  return pickFrameConfig(index.frames, board, (name) => boardFileName(dir, name) !== null)
}

const stampOf = async (dir: string, name: string): Promise<string> => {
  try {
    const file = boardFileName(dir, name)
    if (file === null) return 'missing'
    const info = await stat(join(dir, file))
    return `${info.mtimeMs}:${info.size}`
  } catch {
    return 'missing'
  }
}

const unchanged = async (
  dir: string,
  entry: Entry,
  sharedStamp: string,
  config: FrameConfig,
): Promise<boolean> => {
  if (entry.shared !== sharedStamp) return false
  if (entry.source !== config.source || entry.propsKey !== config.propsKey) return false
  const current = await Promise.all(
    [...entry.stamps.keys()].map(async (name) => [name, await stampOf(dir, name)] as const),
  )
  return current.every(([name, stamp]) => entry.stamps.get(name) === stamp)
}

const hashClosure = (
  board: string,
  boards: Record<string, string>,
  stamps: Map<string, string> | null,
  shared: Shared,
  config: FrameConfig,
): { hash: string; content: string; render: string } => {
  // Hashing the legacy form keeps approvals, baselines and thumbnails recorded before the format change valid.
  const legacySource = (name: string) => legacyFormOf(boards[name] ?? '')
  const contentParts = Object.keys(boards)
    .sort()
    .map((name) => `${name}\n${legacySource(name)}`)
    .concat(`shared\n${shared.content}`)
  if (config.propsKey) contentParts.push(`props\n${config.propsKey}`)
  const content = createHash('sha1').update(contentParts.join('\n\0')).digest('hex').slice(0, 12)
  const renderParts = [
    legacySource(board),
    ...Object.keys(boards)
      .filter((name) => name !== board)
      .sort()
      .map((name) => `${name}\n${legacySource(name)}`),
    `shared\n${shared.content}`,
  ]
  if (config.propsKey) renderParts.push(`props\n${config.propsKey}`)
  const render = createHash('sha1').update(renderParts.join('\n\0')).digest('hex').slice(0, 12)
  if (!stamps) return { hash: content, content, render }
  const hashParts = [...stamps]
    .filter(([, stamp]) => stamp !== 'missing')
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, stamp]) => `${name}:${stamp}`)
    .concat(`shared:${shared.stamp}`)
  if (config.propsKey) hashParts.push(`props:${config.propsKey}`)
  const hash = createHash('sha1').update(hashParts.join('\n')).digest('hex').slice(0, 12)
  return { hash, content, render }
}

/**
 * The board and every board it imports, read from an in-memory `DesignFiles` map. A missing import
 * is listed in `missing`, not thrown. Produces the same `boards`, `missing`, `content`, `render`,
 * `shared`, `source` and `props` as `closureOf` on disk; `hash` equals `content`.
 */
export const closureFromFiles = (
  files: DesignFiles,
  board: string,
  options?: { shared?: Shared },
): Closure => {
  const shared = options?.shared ?? sharedFromFiles(files)
  const canvasRaw = files.get('canvas.json')
  const frames = canvasRaw !== undefined ? parseCanvasFrames(textOfFile(canvasRaw)) : new Map()
  const config = pickFrameConfig(frames, board, (name) => boardFileNameIn(files, name) !== null)
  const boards: Record<string, string> = {}
  const seen = new Set<string>()
  const missing: string[] = []
  seen.add(config.source)
  const queue: string[] = []
  const rootFile = boardFileNameIn(files, config.source)
  if (rootFile === null) {
    missing.push(config.source)
  } else {
    const rootSource = textOfFile(files.get(rootFile)!)
    boards[board] = rootSource
    queue.push(...importsOf(rootSource))
  }
  while (queue.length > 0) {
    const name = queue.shift() as string
    if (seen.has(name)) continue
    seen.add(name)
    const file = boardFileNameIn(files, name)
    if (file === null) {
      missing.push(name)
      continue
    }
    const source = textOfFile(files.get(file)!)
    boards[name] = source
    queue.push(...importsOf(source))
  }
  const { hash, content, render } = hashClosure(board, boards, null, shared, config)
  return {
    boards,
    missing,
    hash,
    content,
    render,
    shared: { css: shared.css, modules: shared.modules },
    source: config.source,
    ...(config.props ? { props: config.props } : {}),
  }
}

const build = async (
  dir: string,
  board: string,
  shared: Shared,
  config: FrameConfig,
): Promise<Entry> => {
  const boards: Record<string, string> = {}
  const stamps = new Map<string, string>()
  const missing: string[] = []
  const rootStamp = await stampOf(dir, config.source)
  stamps.set(config.source, rootStamp)
  const queue: string[] = []
  if (rootStamp === 'missing') {
    missing.push(config.source)
  } else {
    const rootSource = await readFile(
      join(dir, boardFileName(dir, config.source) ?? `${config.source}.html`),
      'utf8',
    )
    boards[board] = rootSource
    queue.push(...importsOf(rootSource))
  }
  while (queue.length > 0) {
    const name = queue.shift() as string
    if (stamps.has(name)) continue
    const stamp = await stampOf(dir, name)
    stamps.set(name, stamp)
    if (stamp === 'missing') {
      missing.push(name)
      continue
    }
    const source = await readFile(join(dir, boardFileName(dir, name) ?? `${name}.html`), 'utf8')
    boards[name] = source
    queue.push(...importsOf(source))
  }
  const { hash, content, render } = hashClosure(board, boards, stamps, shared, config)
  return {
    closure: {
      boards,
      missing,
      hash,
      content,
      render,
      shared: { css: shared.css, modules: shared.modules },
      source: config.source,
      ...(config.props ? { props: config.props } : {}),
    },
    stamps,
    shared: shared.stamp,
    source: config.source,
    propsKey: config.propsKey,
  }
}

/**
 * The board and every board it imports, read from `design/`. A missing import is listed in
 * `missing`, not thrown. Each call stats the closure files; it reads them again only when one changed.
 */
export const closureOf = async (board: string): Promise<Closure> => {
  const dir = designDir()
  const key = `${dir}\n${board}`
  const cached = cache.get(key)
  const [shared, config] = await Promise.all([readShared(), frameConfigOf(dir, board)])
  if (cached && (await unchanged(dir, cached, shared.stamp, config))) return cached.closure
  const entry = await build(dir, board, shared, config)
  cache.set(key, entry)
  return entry.closure
}
