import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

const FILE = 'sections.json'
const COMMITS = ['HEAD', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REBASE_HEAD']

/**
 * The file that records which section each board was in when irsim last wrote `canvas.json`. An agent
 * that edits `canvas.json` while no canvas runs overwrites that, so `irsim build` reads it here. It is
 * in `override` (`IRSIM_DATA_DIR`) or in `<root>/.irsim`, and `null` for a design folder outside `root`.
 */
export const sectionRecordFile = (root, designDir, override) => {
  if (override) return join(override, FILE)
  const path = relative(resolve(root), resolve(designDir))
  return path === '..' || path.startsWith('../') || isAbsolute(path) ? null : join(root, '.irsim', FILE)
}

/** The recorded `[section, x, y]` of the boards of `designDir` by page id and board name, or `{}`. */
export const readSectionRecord = (file, designDir) => {
  if (!file || !existsSync(file)) return {}
  try {
    const record = JSON.parse(readFileSync(file, 'utf8'))
    return record.designDir === resolve(designDir) ? (record.pages ?? {}) : {}
  } catch {
    return {}
  }
}

/** `canvas.json` in the checked out commit, and in the other commit of a merge, cherry-pick or rebase in progress. Empty without git. */
const committedCanvases = (designDir) => {
  const { GIT_DIR: _dir, GIT_WORK_TREE: _tree, ...env } = process.env
  return COMMITS.flatMap((commit) => {
    try {
      const args = ['-C', designDir, 'show', `${commit}:./canvas.json`]
      const text = execFileSync('git', args, { env, encoding: 'utf8', maxBuffer: 2 ** 28, stdio: ['ignore', 'pipe', 'ignore'] })
      const canvas = JSON.parse(text)
      return Array.isArray(canvas?.pages) ? [canvas] : []
    } catch {
      return []
    }
  })
}

const placeKey = (pageId, { name, section, x, y }) => JSON.stringify([pageId, name, section ?? null, x, y])

const placesOf = (canvases) =>
  new Set(canvases.flatMap(({ pages }) => pages.flatMap((page) => (page.boards ?? []).map((board) => placeKey(page.id, board)))))

/**
 * Whether git has a board of page `pageId` in its section at its x and y. A checkout, a pull or a restore
 * wrote that section, so the board stays at its committed position. Git runs on the first call.
 */
export const committedPlaces = (designDir) => {
  let places
  return (pageId, board) => (places ??= placesOf(committedCanvases(designDir))).has(placeKey(pageId, board))
}

/**
 * `previous`, with the changes that git made in `next` taken over: all of `next` when it is the committed
 * canvas, else the section of each board that stands as committed. Returns `previous` when there are none.
 */
export const committedBefore = (designDir, previous, next) => {
  const canvases = committedCanvases(designDir)
  const text = JSON.stringify(next)
  if (canvases.some((canvas) => JSON.stringify(canvas) === text)) return next
  const places = placesOf(canvases)
  let changed = false
  const pages = previous.pages.map((page) => {
    const now = new Map(next.pages.find((entry) => entry.id === page.id)?.boards.map((board) => [board.name, board]))
    const boards = page.boards.map((board) => {
      const { section } = now.get(board.name) ?? board
      if (section === board.section || !places.has(placeKey(page.id, { ...board, section }))) return board
      changed = true
      return { ...board, section }
    })
    return { ...page, boards }
  })
  return changed ? { ...previous, pages } : previous
}

/**
 * The section `board` was in before this write: the recorded one when the board has not moved since and
 * `isCommitted`, from `committedPlaces`, does not hold for it, else its own.
 */
export const recordedSection = (page, pageId, board, isCommitted) => {
  const entry = page && Object.hasOwn(page, board.name) ? page[board.name] : undefined
  if (!Array.isArray(entry) || entry[1] !== board.x || entry[2] !== board.y) return board.section
  const section = entry[0] ?? undefined
  return section === board.section || isCommitted(pageId, board) ? board.section : section
}

/** Records the sections of `canvas`. The record is a cache: a failed write is ignored, and the next build then moves no board to its new section. */
export const writeSectionRecord = (file, designDir, canvas) => {
  if (!file) return
  const pages = Object.fromEntries(
    canvas.pages.map((page) => [
      page.id,
      Object.fromEntries(page.boards.map(({ name, section, x, y }) => [name, [section ?? null, x, y]])),
    ]),
  )
  const text = JSON.stringify({ designDir: resolve(designDir), pages })
  try {
    if (existsSync(file) && readFileSync(file, 'utf8') === text) return
    const dir = dirname(file)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, '.gitignore'), '*\n')
    }
    const temp = `${file}.${process.pid}.tmp`
    writeFileSync(temp, text)
    renameSync(temp, file)
  } catch {
    return
  }
}
