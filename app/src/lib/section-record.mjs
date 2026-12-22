import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

const FILE = 'sections.json'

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

/** The section `board` was in before this write: the recorded one when the board has not moved since, else its own. */
export const recordedSection = (page, board) => {
  const entry = page && Object.hasOwn(page, board.name) ? page[board.name] : undefined
  return Array.isArray(entry) && entry[1] === board.x && entry[2] === board.y ? (entry[0] ?? undefined) : board.section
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
