import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { CanvasFile } from './canvas-layout'
import { dataDir } from './data-dir'
import { designDir } from './design-dir'

type Entry = Record<string, unknown>
type Edit = { base: string; changes: Map<string, { old: string; now: string }> }

const MAX_EDITS = 200
const GIT_POLL_MS = 100
const GIT_WAIT_MS = 3000

/** What a drag or a resize on the canvas changes. The fields of one group are kept or replaced together. */
const GROUPS = {
  boards: { position: ['x', 'y', 'placed'], size: ['width', 'height'], section: ['section'] },
  sections: { area: ['x', 'y', 'width', 'height'], layout: ['layout'] },
} as const satisfies Record<string, Record<string, readonly string[]>>
type Kind = keyof typeof GROUPS
const KINDS = Object.keys(GROUPS) as Kind[]

const groupsOf = (kind: Kind) => Object.entries(GROUPS[kind]) as [string, readonly string[]][]
const idOf = (kind: Kind, entry: Entry) => String(kind === 'boards' ? entry.name : entry.id)
const entriesOf = (page: CanvasFile['pages'][number], kind: Kind) => (page[kind] ?? []) as Entry[]
const keyOf = (page: string, kind: Kind, id: string, group: string) => JSON.stringify([page, kind, id, group])
const valueIn = (entry: Entry, fields: readonly string[]) => JSON.stringify(fields.map((field) => entry[field] ?? null))
const digest = (text: string) => createHash('sha256').update(text).digest('hex')

type Holder = { __irsimPersonEdits?: Edit[] }
const holder = globalThis as unknown as Holder
const log = (): Edit[] => (holder.__irsimPersonEdits ??= [])

/** Reads one group of one entry of `canvas` by its key, `undefined` when the entry is not there. */
const reader = (canvas: CanvasFile) => {
  const entries = new Map(
    canvas.pages.flatMap((page) =>
      KINDS.flatMap((kind) => entriesOf(page, kind).map((entry) => [JSON.stringify([page.id, kind, idOf(kind, entry)]), entry] as const)),
    ),
  )
  const values = new Map<string, string | undefined>()
  return (key: string): string | undefined => {
    if (values.has(key)) return values.get(key)
    const [page, kind, id, group] = JSON.parse(key) as [string, Kind, string, string]
    const entry = entries.get(JSON.stringify([page, kind, id]))
    const value = entry && valueIn(entry, (GROUPS[kind] as Record<string, readonly string[]>)[group] ?? [])
    values.set(key, value)
    return value
  }
}

/** Remembers what an edit on the canvas changed from `before` to `after`. */
export const recordEdit = (before: CanvasFile, after: CanvasFile): void => {
  const changes: Edit['changes'] = new Map()
  for (const page of after.pages) {
    const earlier = before.pages.find((entry) => entry.id === page.id)
    if (!earlier || earlier === page) continue
    for (const kind of KINDS) {
      const was = new Map(entriesOf(earlier, kind).map((entry) => [idOf(kind, entry), entry]))
      for (const entry of entriesOf(page, kind)) {
        const from = was.get(idOf(kind, entry))
        if (!from || from === entry) continue
        for (const [group, fields] of groupsOf(kind)) {
          const [old, now] = [valueIn(from, fields), valueIn(entry, fields)]
          if (old !== now) changes.set(keyOf(page.id, kind, idOf(kind, entry), group), { old, now })
        }
      }
    }
  }
  if (changes.size > 0) holder.__irsimPersonEdits = [...log(), { base: digest(JSON.stringify(before)), changes }].slice(-MAX_EDITS)
}

/** Forgets the edits that `canvas` no longer shows: another writer replaced them, and that was accepted. */
export const forgetReplaced = (canvas: CanvasFile): void => {
  if (log().length === 0) return
  const read = reader(canvas)
  const latest = new Map(log().flatMap(({ changes }) => [...changes].map(([key, { now }]) => [key, now] as const)))
  const replaced = [...latest].filter(([key, now]) => read(key) !== now)
  for (const { changes } of log()) for (const [key] of replaced) changes.delete(key)
  holder.__irsimPersonEdits = log().filter(({ changes }) => changes.size > 0)
}

/**
 * The keys that `file` still holds as they were before an edit its writer had not read. The writer had read
 * an edit when `file` holds a value that only this edit wrote.
 */
const staleKeys = (file: CanvasFile, current: CanvasFile): string[] => {
  const edits = log()
  if (edits.length === 0) return []
  const read = reader(file)
  const now = reader(current)
  const earlier = new Map<string, Set<string>>()
  let unread = 0
  edits.forEach(({ changes }, at) => {
    for (const [key, change] of changes) {
      const olds = earlier.get(key) ?? new Set()
      if (read(key) === change.now && !olds.has(change.now)) unread = at + 1
      earlier.set(key, olds.add(change.old))
    }
  })
  const stale = new Set<string>()
  for (const { changes } of edits.slice(unread)) {
    for (const [key, { old }] of changes) if (read(key) === old) stale.add(key)
  }
  return [...stale].filter((key) => now(key) !== undefined && now(key) !== read(key))
}

/** `file` with the groups in `keys` as `current` has them. A board does not go back into a section that `file` lacks. */
const withCurrent = (file: CanvasFile, current: CanvasFile, keys: string[]): CanvasFile => {
  const wanted = new Set(keys)
  const pages = file.pages.map((page) => {
    const source = current.pages.find((entry) => entry.id === page.id)
    if (!source) return page
    const sections = new Set(entriesOf(page, 'sections').map((entry) => entry.id))
    const merged = (kind: Kind) => {
      const from = new Map(entriesOf(source, kind).map((entry) => [idOf(kind, entry), entry]))
      return entriesOf(page, kind).map((entry) => {
        const id = idOf(kind, entry)
        const held = from.get(id)
        const next = { ...entry }
        for (const [group, fields] of groupsOf(kind)) {
          if (!held || !wanted.has(keyOf(page.id, kind, id, group))) continue
          if (group === 'section' && held.section != null && !sections.has(held.section)) continue
          for (const field of fields) {
            if (held[field] === undefined) delete next[field]
            else next[field] = held[field]
          }
        }
        return next
      })
    }
    return { ...page, ...(page.sections ? { sections: merged('sections') } : {}), boards: merged('boards') } as typeof page
  })
  return { ...file, pages }
}

const isWrittenBy = async (text: string, current: CanvasFile): Promise<boolean> => {
  try {
    const receipt = JSON.parse(await readFile(join(dataDir(), 'canvas-write.json'), 'utf8')) as { hash?: unknown; base?: unknown }
    return receipt.hash === digest(text) && staleKeys(JSON.parse(String(receipt.base)) as CanvasFile, current).length === 0
  } catch {
    return false
  }
}

const run = promisify(execFile)

/**
 * Whether git wrote `file`: its content was in the object store before the file was written. Content that the
 * file also had before one of the person's edits can come from a stale copy, so for that (`seen`) the index has
 * to hold the stat of the file too, which a checkout, a restore, a reset and a stash store there.
 */
const isWrittenByGit = async (file: string, seen: boolean): Promise<boolean> => {
  const dir = designDir()
  const { GIT_DIR: _dir, GIT_WORK_TREE: _tree, GIT_INDEX_FILE: _index, ...env } = process.env
  const git = async (...args: string[]) => (await run('git', ['-C', dir, ...args], { env })).stdout.trim()
  try {
    const lock = resolve(dir, await git('rev-parse', '--git-path', 'index.lock'))
    for (const end = Date.now() + GIT_WAIT_MS; existsSync(lock) && Date.now() < end; ) await sleep(GIT_POLL_MS)
    const id = await git('hash-object', 'canvas.json')
    await git('cat-file', '-e', id)
    const object = resolve(dir, await git('rev-parse', '--git-path', `objects/${id.slice(0, 2)}/${id.slice(2)}`))
    const [blob, written] = await Promise.all([stat(object).catch(() => null), stat(file)])
    if (blob && blob.mtimeMs > written.mtimeMs) return false
    if (!seen) return true
    return (await git('ls-files', '--', 'canvas.json')) !== '' && (await git('diff-files', '--name-only', '--', 'canvas.json')) === ''
  } catch {
    return false
  }
}

/**
 * `file`, which another program wrote, with the placements a person set on the canvas and the writer had
 * not read. `current` is the canvas before that write. A file that git or an `irsim` command wrote on purpose
 * is returned as it is, and so is each value that is not the one from before the person's edit.
 */
export const keepPlacements = async (current: CanvasFile, file: CanvasFile, fromDisk = true): Promise<CanvasFile> => {
  const stale = staleKeys(file, current)
  if (stale.length === 0) return file
  if (fromDisk) {
    const path = join(designDir(), 'canvas.json')
    const seen = log().some(({ base }) => base === digest(JSON.stringify(file)))
    if ((await isWrittenBy(await readFile(path, 'utf8'), current)) || (await isWrittenByGit(path, seen))) return file
  }
  const names = [...new Set(stale.map((key) => (JSON.parse(key) as string[])[2]))].join(', ')
  console.warn(`irsim: canvas.json was written from a copy older than the last edits on the canvas. Kept the placement of ${names}.`)
  return withCurrent(file, current, stale)
}
