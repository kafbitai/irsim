import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isSafeRelativePath } from './board-file.mjs'
import type { DesignFiles } from './compare-designs.mjs'
import { designDir } from './design-dir'
import { inlineSharedCss } from './shared-css.mjs'

export type Shared = { css: string; modules: string[]; stamp: string; content: string }

type Listed = { path: string; stamp: string }
type SharedEntry = { path: string; bytes: Buffer }

const digest = (text: string | Buffer[]): string => {
  const hash = createHash('sha1')
  if (typeof text === 'string') hash.update(text)
  else for (const part of text) hash.update(part)
  return hash.digest('hex').slice(0, 12)
}

const buildShared = (entries: SharedEntry[], stamp?: string): Shared => {
  const sorted = [...entries].sort((a, b) => (a.path < b.path ? -1 : 1))
  const known = new Set(sorted.map((entry) => entry.path))
  const parts: Buffer[] = []
  let css = ''
  const modules: string[] = []
  for (const { path, bytes } of sorted) {
    parts.push(Buffer.from(`${path}\0`), bytes)
    if (path.endsWith('.css')) css += `/* ${path} */\n${inlineSharedCss(bytes.toString('utf8'), path, known)}\n`
    else if (path.endsWith('.js') || path.endsWith('.mjs')) modules.push(path)
  }
  const content = digest(parts)
  return { css, modules, stamp: stamp ?? (sorted.length === 0 ? 'none' : content), content }
}

/** The files under `shared/` in a file map: their CSS, their script modules and two change markers. */
export const sharedFromFiles = (files: DesignFiles): Shared => {
  const entries: SharedEntry[] = []
  for (const [key, value] of files.entries()) {
    if (!key.startsWith('shared/')) continue
    const path = key.slice('shared/'.length)
    if (!isSafeRelativePath(path) || path.split('/').some((part) => part.startsWith('.'))) continue
    const bytes = typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value)
    entries.push({ path, bytes })
  }
  return buildShared(entries)
}

export const sharedDir = (): string => join(designDir(), 'shared')

const list = async (root: string, prefix = ''): Promise<Listed[]> => {
  let entries
  try {
    entries = await readdir(join(root, prefix), { withFileTypes: true })
  } catch {
    return []
  }
  const found: Listed[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) found.push(...(await list(root, path)))
    else if (entry.isFile()) {
      try {
        const info = await stat(join(root, path))
        found.push({ path, stamp: `${path}:${info.mtimeMs}:${info.size}` })
      } catch {}
    }
  }
  return found
}

const cache = new Map<string, Shared>()

/** The files of `design/shared/`: their CSS, their script modules and two change markers. */
export const readShared = async (): Promise<Shared> => {
  const root = sharedDir()
  const files = (await list(root)).sort((a, b) => (a.path < b.path ? -1 : 1))
  const stamp = files.length === 0 ? 'none' : digest(files.map((file) => file.stamp).join('\n'))
  const cached = cache.get(root)
  if (cached && cached.stamp === stamp) return cached
  const entries: SharedEntry[] = []
  for (const { path } of files) {
    try {
      entries.push({ path, bytes: await readFile(join(root, path)) })
    } catch {}
  }
  const shared = buildShared(entries, stamp)
  cache.set(root, shared)
  return shared
}
