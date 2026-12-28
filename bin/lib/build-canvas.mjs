import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { boardFileName, listBoards } from './board-file.mjs'
import { buildBoardSize, isDevice, isTurn } from './device-frame.mjs'
import { arrangeContent, clustersOfPage, isPlaced, layoutPage, linksIn, needsLinks, sectionTree } from './layout-engine.mjs'
import { readBoardMeta } from './lint-design.mjs'
import { committedPlaces, readSectionRecord, recordedSection, writeSectionRecord } from './section-record.mjs'

const UNSORTED = { id: 'unsorted', title: 'Unsorted' }

export const readBoard = readBoardMeta

const sourceFile = (designDir, source) => join(designDir, boardFileName(designDir, source) ?? `${source}.html`)

/** The links between the boards of a page, as pairs of canvas entry names. */
export const linksOf = (designDir, boards, sourceOf = (name) => name) => {
  const names = new Map(boards.map((board) => [sourceOf(board.name), board.name]))
  return boards.flatMap((board) => {
    const file = sourceFile(designDir, sourceOf(board.name))
    if (!existsSync(file)) return []
    return linksIn(readFileSync(file, 'utf8')).flatMap((target) =>
      names.has(target) ? [[board.name, names.get(target)]] : [],
    )
  })
}

export const boardsOnDisk = (designDir) =>
  listBoards(designDir).map((board) => board.name)

const sizeBefore = ({ width, height }) => (Number.isFinite(width) && Number.isFinite(height) ? { width, height } : {})

const readPrevious = (file) => {
  if (!existsSync(file)) return {}
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error.message}`)
  }
}

const keptSections = (sections) =>
  Array.isArray(sections)
    ? sections
        .filter((entry) => typeof entry?.id === 'string' && typeof entry?.title === 'string')
        .map((entry) => ({
          id: entry.id,
          title: entry.title,
          ...(typeof entry.variantOf === 'string' ? { variantOf: entry.variantOf } : {}),
          ...(typeof entry.baseSection === 'string' ? { baseSection: entry.baseSection } : {}),
          ...(typeof entry.parent === 'string' ? { parent: entry.parent } : {}),
          ...(typeof entry.color === 'string' ? { color: entry.color } : {}),
          ...(['x', 'y', 'width', 'height'].every((key) => Number.isFinite(entry[key]))
            ? { x: entry.x, y: entry.y, width: entry.width, height: entry.height }
            : {}),
          ...(entry.layout && typeof entry.layout === 'object' ? { layout: entry.layout } : {}),
        }))
    : undefined

/**
 * True when `canvas.json` is missing, a listed board has no x or y, a board changed section since
 * `recordFile` was written, or a board file in `designDir` is not listed on any page.
 */
export const needsRegistration = (designDir, recordFile = null) => {
  const file = join(designDir, 'canvas.json')
  if (!existsSync(file)) return true
  const previous = readPrevious(file)
  const assigned = new Set(
    (previous.pages ?? []).flatMap((page) =>
      page.boards.flatMap((b) => (typeof b.board === 'string' && b.board !== '' ? [b.name, b.board] : [b.name])),
    ),
  )
  const unplaced = (previous.pages ?? []).some((page) => page.boards.some((b) => !isPlaced(b)))
  const recorded = readSectionRecord(recordFile, designDir)
  const isCommitted = committedPlaces(designDir)
  const regrouped = (previous.pages ?? []).some((page) =>
    page.boards.some((board) => recordedSection(recorded[page.id], page.id, board, isCommitted) !== board.section),
  )
  return unplaced || regrouped || boardsOnDisk(designDir).some((name) => !assigned.has(name))
}

/**
 * Writes `<designDir>/canvas.json`. Keeps existing pages, positions, overrides and bindings, adds
 * unlisted boards to the `unsorted` page, drops boards whose file is gone, and lets `layoutPage` compute
 * the missing positions. With `recordFile`, it also moves the boards whose section changed since the
 * last write, except a change that is committed in git, and records the new sections there.
 * Throws when the design folder is unreadable or an existing `canvas.json` is not valid JSON.
 */
export const buildCanvas = (designDir, recordFile = null) => {
  const file = join(designDir, 'canvas.json')
  const recorded = readSectionRecord(recordFile, designDir)
  const isCommitted = committedPlaces(designDir)
  const previous = readPrevious(file)
  const earlier = new Map(
    (previous.pages ?? []).flatMap((page) => page.boards.map((board) => [board.name, board])),
  )
  const known = new Set(boardsOnDisk(designDir))
  const assigned = new Set(
    (previous.pages ?? []).flatMap((page) =>
      page.boards.flatMap((b) => (typeof b.board === 'string' && b.board !== '' ? [b.name, b.board] : [b.name])),
    ),
  )
  const loose = [...known].filter((name) => !assigned.has(name)).sort()
  const layout = (previous.pages ?? []).map((page) => ({
    id: page.id,
    title: page.title,
    ...(typeof page.icon === 'string' ? { icon: page.icon } : {}),
    sections: keptSections(page.sections),
    boards: page.boards.map((b) => b.name),
  }))
  if (loose.length > 0) {
    const existing = layout.find((page) => page.id === UNSORTED.id)
    if (existing) existing.boards.push(...loose)
    else layout.push({ ...UNSORTED, boards: loose })
  }

  const pages = layout.map((page) => {
    const sourceOf = (name) => {
      const kept = earlier.get(name)
      return typeof kept?.board === 'string' && kept.board !== '' ? kept.board : name
    }
    const sized = page.boards
      .filter((name) => known.has(sourceOf(name)))
      .map((name) => {
        const source = sourceOf(name)
        const meta = readBoard(readFileSync(join(designDir, boardFileName(designDir, source) ?? `${source}.html`), 'utf8'))
        const kept = earlier.get(name)
        const title =
          typeof kept?.board === 'string' && kept.board !== '' && typeof kept?.title === 'string' && kept.title.trim() !== ''
            ? kept.title
            : meta.title
        return { name, ...meta, title }
      })
    const sections = page.sections ?? []
    const sectionIds = new Set(sections.map((entry) => entry.id))
    const boards = sized.map((board) => {
      const kept = earlier.get(board.name)
      const size = buildBoardSize(kept, board)
      return {
        name: board.name,
        ...(typeof kept?.board === 'string' && kept.board !== '' ? { board: kept.board } : {}),
        ...(kept?.props && typeof kept.props === 'object' && !Array.isArray(kept.props)
          ? { props: kept.props }
          : {}),
        title: board.title,
        x: kept && isPlaced(kept) ? kept.x : undefined,
        y: kept && isPlaced(kept) ? kept.y : undefined,
        width: size.width,
        height: size.height,
        ...(isDevice(kept?.device) ? { device: kept.device } : {}),
        ...(isTurn(kept?.turn) ? { turn: kept.turn } : {}),
        ...(typeof kept?.scroll === 'number' && Number.isFinite(kept.scroll) && kept.scroll > 0
          ? { scroll: Math.round(kept.scroll) }
          : {}),
        ...(kept?.placed === 'hand' ? { placed: 'hand' } : {}),
        ...(typeof kept?.interactive === 'boolean' ? { interactive: kept.interactive } : {}),
        ...(typeof kept?.expand === 'string' ? { expand: kept.expand } : {}),
        ...(typeof kept?.section === 'string' && sectionIds.has(kept.section)
          ? { section: kept.section }
          : {}),
        ...(typeof kept?.cluster === 'string' ? { cluster: kept.cluster } : {}),
        ...(typeof kept?.variantOf === 'string' ? { variantOf: kept.variantOf } : {}),
        ...(typeof kept?.variantLabel === 'string' ? { variantLabel: kept.variantLabel } : {}),
        ...(typeof kept?.baseHash === 'string' ? { baseHash: kept.baseHash } : {}),
      }
    })
    const before = {
      sections,
      boards: boards.filter(isPlaced).map((board) => ({
        ...board,
        ...sizeBefore(earlier.get(board.name)),
        section: recordedSection(recorded[page.id], page.id, board, isCommitted),
      })),
    }
    const links = needsLinks(before, { sections, boards }) ? linksOf(designDir, sized, sourceOf) : []
    const laid = layoutPage(before, { sections, boards }, links)
    return {
      id: page.id,
      title: page.title,
      ...(page.icon ? { icon: page.icon } : {}),
      ...(page.sections ? { sections: laid.sections } : {}),
      boards: laid.boards,
    }
  })

  const canvas = {
    version: 1,
    pages,
    overrides: previous.overrides ?? { colors: {}, radius: {}, type: {} },
    bindings: previous.bindings ?? {},
  }
  writeFileSync(file, `${JSON.stringify(canvas, null, 2)}\n`)
  writeSectionRecord(recordFile, designDir, canvas)
  const boards = pages.reduce((sum, page) => sum + page.boards.length, 0)
  return { file, pages: pages.length, boards }
}

/**
 * Recomputes the positions of one page, or of one section on it, from its structure, and writes
 * `<designDir>/canvas.json`. Positions a person set by hand in that scope are replaced. Runs
 * `buildCanvas` first, so new boards are listed and sized. `clusters` names the clusters of each section, or of the
 * boards in no section, that has more than one.
 */
export const arrangeCanvas = (designDir, pageId, sectionId = null, recordFile = null) => {
  buildCanvas(designDir, recordFile)
  const file = join(designDir, 'canvas.json')
  const canvas = readPrevious(file)
  const page = canvas.pages.find((entry) => entry.id === pageId)
  if (!page) throw new Error(`no page named ${pageId}`)
  const sourceOf = new Map(page.boards.map((board) => [board.name, board.board || board.name]))
  const links = linksOf(designDir, page.boards, (name) => sourceOf.get(name))
  const result = arrangeContent(page.boards, page.sections ?? [], { edges: links, section: sectionId })
  if (!result) throw new Error(`no section named ${sectionId} on page ${pageId}`)
  const moved = result.boards.filter((board, at) => board.x !== page.boards[at].x || board.y !== page.boards[at].y).length
  page.boards = result.boards
  if (page.sections) page.sections = result.sections
  writeFileSync(file, `${JSON.stringify(canvas, null, 2)}\n`)
  writeSectionRecord(recordFile, designDir, canvas)
  const sections = page.sections ?? []
  const inScope = (id) => sectionId === null || sectionTree(sections).chain(id).includes(sectionId)
  const clusters = [...clustersOfPage(page.boards, sections)]
    .filter(([id, found]) => found.length > 1 && inScope(id))
    .map(([id, found]) => ({ section: id, names: found.map(({ name, boards }) => `${name} (${boards.length})`) }))
  return { file, boards: page.boards.length, moved, clusters }
}
