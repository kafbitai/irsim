import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { boardFileName, legacyFormOf } from './board-file.mjs'
import { BOARD_NAME } from './board-name'
import { designDir } from './design-dir'
import { readShared, type Shared } from './shared-folder'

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
type CanvasIndex = { stamp: string; frames: Map<string, FrameConfig> }
type Entry = {
  closure: Closure
  stamps: Map<string, string>
  shared: string
  source: string
  propsKey: string
}

const IMPORT = /<(?:dc-import|import)\s+name=(?:"([^"]*)"|'([^']*)')/g

const cache = new Map<string, Entry>()
const canvasCache = new Map<string, CanvasIndex>()

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const stableJson = (value: unknown): string => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(',')}}`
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
    const frames = new Map<string, FrameConfig>()
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8')) as { pages?: unknown }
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
            if (source !== entry.name || propsKey !== '') {
              frames.set(entry.name, { source, ...(props ? { props } : {}), propsKey })
            }
          }
        }
      }
    } catch {
      // Malformed canvas.json: fall back to direct board file lookup.
    }
    index = { stamp, frames }
    canvasCache.set(dir, index)
  }
  return index.frames.get(board) ?? { source: board, propsKey: '' }
}

/** The `name` of every `<import>` or `<dc-import>` in a board source, unique, in order of first use. */
export const importsOf = (source: string): string[] => {
  const names = new Set<string>()
  for (const match of source.matchAll(IMPORT)) {
    const name = match[1] ?? match[2]
    if (name) names.add(name)
  }
  return [...names]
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
  const hashParts = [...stamps]
    .filter(([, stamp]) => stamp !== 'missing')
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, stamp]) => `${name}:${stamp}`)
    .concat(`shared:${shared.stamp}`)
  if (config.propsKey) hashParts.push(`props:${config.propsKey}`)
  const hash = createHash('sha1').update(hashParts.join('\n')).digest('hex').slice(0, 12)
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
