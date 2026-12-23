import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { BoardEdit, CanvasFile, SectionEntry } from './canvas-layout'
import { dataDir } from './data-dir'
import { designDir } from './design-dir'
import { emit, type KeptBoard } from './events'

type Entry = Record<string, unknown>
type Edit = { base: string; changes: Map<string, { old: string; now: string }>; id: number; arranged: boolean }
/** What one outside write asked for and did not get, by key. */
type Refused = Map<string, { asked: string; now: string }>
/**
 * `latest` holds the last value the person gave each key, so a file that shows all of them needs no walk through `edits`.
 * `refused` holds the last refused write of each board, by page and name, for as long as what was kept stands.
 */
type Log = { edits: Edit[]; latest: Map<string, string>; nextId: number; refused: Map<string, Refused> }

const MAX_EDITS = 200
const MAX_NAMED = 10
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
const SEPARATOR = '\0'
const keyOf = (page: string, kind: Kind, id: string, group: string) => [page, kind, id, group].join(SEPARATOR)
const valueIn = (entry: Entry, fields: readonly string[]) => JSON.stringify(fields.map((field) => entry[field] ?? null))
const digest = (text: string) => createHash('sha256').update(text).digest('hex')

const holder = globalThis as unknown as { __irsimPersonEdits?: Log | null }
const log = (): Log => (holder.__irsimPersonEdits ??= { edits: [], latest: new Map(), nextId: Date.now(), refused: new Map() })

/** Reads one group of one entry of `canvas` by its key, `undefined` when the entry is not there. */
const reader = (canvas: CanvasFile) => {
  const pages = new Map(canvas.pages.map((page) => [page.id, page]))
  const entries = new Map<string, Map<string, Entry>>()
  return (key: string): string | undefined => {
    const [pageId, kind, id, group] = key.split(SEPARATOR) as [string, Kind, string, string]
    const at = pageId + SEPARATOR + kind
    let byId = entries.get(at)
    if (!byId) {
      const page = pages.get(pageId)
      byId = new Map((page ? entriesOf(page, kind) : []).map((entry) => [idOf(kind, entry), entry]))
      entries.set(at, byId)
    }
    const entry = byId.get(id)
    return entry && valueIn(entry, (GROUPS[kind] as Record<string, readonly string[]>)[group] ?? [])
  }
}

/** Drops what was refused for the boards of `keys`, whose kept values no longer stand, and tells the open canvases. */
const release = (keys: Iterable<string>): void => {
  const { refused } = log()
  const names = new Map<string, string[]>()
  for (const key of keys) {
    const [page, kind, name] = key.split(SEPARATOR) as [string, Kind, string]
    const board = page + SEPARATOR + name
    if (kind !== 'boards' || !refused.get(board)?.has(key)) continue
    refused.delete(board)
    names.set(page, [...(names.get(page) ?? []), name])
  }
  for (const [page, boards] of names) emit({ event: 'released', data: { page, boards } })
}

/** Remembers what an edit on the canvas changed from `before` to `after`. `arranged` marks an arrange. */
export const recordEdit = (before: CanvasFile, after: CanvasFile, arranged = false): void => {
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
  if (changes.size === 0) return
  const held = log()
  const { edits, latest } = held
  edits.push({ base: digest(JSON.stringify(before)), changes, id: held.nextId++, arranged })
  for (const [key, { now }] of changes) latest.set(key, now)
  release(changes.keys())
  if (edits.length <= MAX_EDITS) return
  for (const key of edits.shift()?.changes.keys() ?? []) if (!edits.some((edit) => edit.changes.has(key))) latest.delete(key)
}

/** Forgets the edits that `canvas` no longer shows: another writer replaced them, and that was accepted. */
export const forgetReplaced = (canvas: CanvasFile): void => {
  const held = log()
  const read = reader(canvas)
  const replaced = [...held.latest].filter(([key, now]) => read(key) !== now)
  if (replaced.length === 0) return
  for (const [key] of replaced) {
    held.latest.delete(key)
    for (const { changes } of held.edits) changes.delete(key)
  }
  held.edits = held.edits.filter(({ changes }) => changes.size > 0)
  release(replaced.map(([key]) => key))
}

/**
 * The keys that `file` still holds as they were before an edit its writer had not read. The writer had read
 * an edit when `file` holds a value that only this edit wrote.
 */
const staleKeys = (file: CanvasFile, current: CanvasFile): string[] => {
  const { edits, latest } = log()
  const read = reader(file)
  if ([...latest].every(([key, value]) => read(key) === value)) return []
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

/** Whether an `irsim` command that had read the edits wrote `file`. A write after its receipt is from another program. */
const isWrittenBy = async (file: string, current: CanvasFile): Promise<boolean> => {
  const note = join(dataDir(), 'canvas-write.json')
  try {
    const [text, source, written, noted] = await Promise.all([readFile(file, 'utf8'), readFile(note, 'utf8'), stat(file), stat(note)])
    if (written.mtimeMs > noted.mtimeMs) return false
    const receipt = JSON.parse(source) as { hash?: unknown; base?: unknown }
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
 * is returned as it is, and so is each value that is not the one from before the person's edit. Call `report`
 * with the canvas that was written, once it is on disk, to tell the open canvases what was kept.
 */
export const keepPlacements = async (
  current: CanvasFile,
  file: CanvasFile,
  fromDisk = true,
): Promise<{ canvas: CanvasFile; report: (written: CanvasFile) => void }> => {
  const stale = staleKeys(file, current)
  if (stale.length === 0) return { canvas: file, report: () => {} }
  if (fromDisk) {
    const path = join(designDir(), 'canvas.json')
    const seen = log().edits.some(({ base }) => base === digest(JSON.stringify(file)))
    if ((await isWrittenBy(path, current)) || (await isWrittenByGit(path, seen))) return { canvas: file, report: () => {} }
  }
  const all = [...new Set(stale.map((key) => key.split(SEPARATOR)[2]))]
  const names = all.slice(0, MAX_NAMED).join(', ') + (all.length > MAX_NAMED ? ` and ${all.length - MAX_NAMED} more` : '')
  console.warn(`irsim: canvas.json was written from a copy older than the last edits on the canvas. Kept the placement of ${names}.`)
  return { canvas: withCurrent(file, current, stale), report: (written) => reportKept(stale, file, current, written) }
}

/** The fields of `key` in `value`, by name. A field the entry did not have is `null`. */
const fieldsOf = (key: string, value: string): Entry => {
  const [, kind, , group] = key.split(SEPARATOR) as [string, Kind, string, string]
  const values = JSON.parse(value) as unknown[]
  return Object.fromEntries((GROUPS[kind] as Record<string, readonly string[]>)[group]?.map((field, at) => [field, values[at]]) ?? [])
}

/** Remembers and announces the values of `keys` that `file` asked for and that `written` holds as `current` had them. */
const reportKept = (keys: string[], file: CanvasFile, current: CanvasFile, written: CanvasFile): void => {
  const [asked, now, stored] = [reader(file), reader(current), reader(written)]
  const { edits, refused } = log()
  const pages = new Map<string, Refused>()
  for (const key of keys) {
    const [from, to] = [asked(key), now(key)]
    if (from === undefined || to === undefined || stored(key) !== to) continue
    const page = key.split(SEPARATOR)[0] as string
    pages.set(page, (pages.get(page) ?? new Map()).set(key, { asked: from, now: to }))
  }
  for (const [page, values] of pages) {
    const boards = new Map<string, KeptBoard>()
    for (const [key, value] of values) {
      const [, kind, name, group] = key.split(SEPARATOR) as [string, Kind, string, string]
      if (kind !== 'boards') continue
      const [before, after] = [fieldsOf(key, value.asked), fieldsOf(key, value.now)]
      const place = group === 'position' && (before.x !== after.x || before.y !== after.y)
      const size = group === 'size'
      // A mark alone shows nothing on the canvas.
      if (group === 'position' && !place) continue
      const last = edits.findLast(({ changes }) => Object.keys(GROUPS.boards).some((each) => changes.has(keyOf(page, 'boards', name, each))))
      const board = boards.get(name) ?? { name, edit: last?.id ?? 0, place: false, size: false, arranged: last?.arranged ?? false }
      boards.set(name, { ...board, place: board.place || place, size: board.size || size })
    }
    if (boards.size === 0) continue
    for (const name of boards.keys()) refused.set(page + SEPARATOR + name, values)
    emit({ event: 'kept', data: { page, boards: [...boards.values()] } })
  }
}

type Rect = { x: number; y: number; width: number; height: number }
type Side = { boards: (BoardEdit & Rect)[]; sections: SectionEntry[] }
/** What `takeRefused` changed. `gone` names the boards that are deleted and `moved` the ones that changed since. */
export type TakenBack = { before: Side; after: Side; gone: string[]; moved: string[] }

/**
 * `canvas` with the values that the last refused write asked for on the boards `names` of `page`, and on the
 * sections of the same write. A board or a section that no longer holds what was kept stays as it is.
 */
export const takeRefused = (canvas: CanvasFile, page: string, names: string[]): { canvas: CanvasFile; taken: TakenBack } => {
  const { refused } = log()
  const target = canvas.pages.find((entry) => entry.id === page)
  const present = new Set(target?.boards.map((board) => board.name))
  const read = reader(canvas)
  const taken: TakenBack = { before: { boards: [], sections: [] }, after: { boards: [], sections: [] }, gone: [], moved: [] }
  const edits = new Map<string, Entry>()
  for (const name of new Set(names)) {
    const values = refused.get(page + SEPARATOR + name)
    const own = [...(values ?? [])].filter(([key]) => key.startsWith([page, 'boards', name, ''].join(SEPARATOR)))
    if (!present.has(name)) taken.gone.push(name)
    else if (own.length === 0 || own.some(([key, { now }]) => read(key) !== now)) taken.moved.push(name)
    else {
      const areas = [...(values ?? [])].filter(([key, { now }]) => key.split(SEPARATOR)[1] === 'sections' && read(key) === now)
      for (const [key, { asked }] of [...own, ...areas]) {
        const [, kind, id] = key.split(SEPARATOR) as [string, Kind, string]
        const entry = kind + SEPARATOR + id
        edits.set(entry, { ...edits.get(entry), ...fieldsOf(key, asked) })
      }
    }
  }
  if (!target || edits.size === 0) return { canvas, taken }
  const sections = new Set(entriesOf(target, 'sections').map((entry) => entry.id))
  const apply = (kind: Kind) =>
    entriesOf(target, kind).map((entry) => {
      const given = edits.get(kind + SEPARATOR + idOf(kind, entry))
      if (!given) return entry
      const fields = { ...given }
      if (fields.section != null && !sections.has(fields.section)) delete fields.section
      const next = { ...entry }
      for (const [field, value] of Object.entries(fields)) {
        if (value === null) delete next[field]
        else next[field] = value
      }
      if (kind === 'sections') {
        const side = (from: Entry) => ({ id: entry.id, title: entry.title, ...Object.fromEntries(Object.keys(fields).map((field) => [field, from[field] ?? null])) }) as SectionEntry
        taken.before.sections.push(side(entry))
        taken.after.sections.push(side(next))
      } else {
        const side = ({ name, x, y, width, height, placed, section }: Entry) =>
          ({ name, x, y, width, height, ...(placed === 'hand' ? { placed } : {}), ...('section' in fields ? { section: section ?? null } : {}) }) as BoardEdit & Rect
        taken.before.boards.push(side(entry))
        taken.after.boards.push(side(next))
      }
      return next
    })
  const changed = { ...target, ...(target.sections ? { sections: apply('sections') } : {}), boards: apply('boards') } as typeof target
  return { canvas: { ...canvas, pages: canvas.pages.map((entry) => (entry === target ? changed : entry)) }, taken }
}
