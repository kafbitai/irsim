import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { boardFileName, listBoards } from './board-file.mjs'
import { readBoardMeta } from './lint-design.mjs'

const GAP = 80
const TITLE_BAR = 48
const SECTION_PAD = 64
const ROW_WIDTH = 12000

const drawnRect = (rect) => ({
  x: rect.x,
  y: rect.y - TITLE_BAR,
  width: rect.width,
  height: rect.height + TITLE_BAR,
})

const overlaps = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const close = (a, b, gap = GAP) =>
  Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width) < gap &&
  Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height) < gap

const hull = (rects) => {
  const left = Math.min(...rects.map((r) => r.x))
  const top = Math.min(...rects.map((r) => r.y))
  const right = Math.max(...rects.map((r) => r.x + r.width))
  const bottom = Math.max(...rects.map((r) => r.y + r.height))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

const sectionChain = (id, sections) => {
  const byId = new Map(sections.map((s) => [s.id, s]))
  const out = []
  let at = id
  while (typeof at === 'string' && byId.has(at) && !out.includes(at)) {
    out.push(at)
    at = byId.get(at)?.parent ?? null
  }
  return out
}

const drawnArea = (id, sections, boards, seen = new Set()) => {
  if (seen.has(id)) return null
  const path = new Set(seen).add(id)
  const parts = boards.filter((b) => b.section === id).map(drawnRect)
  for (const entry of sections) {
    if (entry.parent !== id) continue
    const area = drawnArea(entry.id, sections, boards, path)
    if (area) parts.push(area)
  }
  const fit =
    parts.length > 0
      ? (({ x, y, width, height }) => ({
          x: x - SECTION_PAD,
          y: y - SECTION_PAD,
          width: width + SECTION_PAD * 2,
          height: height + SECTION_PAD * 2,
        }))(hull(parts))
      : null
  const entry = sections.find((s) => s.id === id)
  const stored =
    entry && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(entry[k]))
      ? { x: entry.x, y: entry.y, width: entry.width, height: entry.height }
      : null
  return fit && stored ? hull([fit, stored]) : (fit ?? stored)
}

/** Lays out `items` in a clean grid from `origin` with `gap` between frames. */
const placeGrid = (items, origin, gap = GAP, requestedColumns) => {
  const columns = Math.max(
    1,
    Math.min(
      items.length || 1,
      requestedColumns ?? Math.min(4, Math.ceil(Math.sqrt(items.length || 1))),
    ),
  )
  const colWidths = Array.from({ length: columns }, () => 0)
  const rowCount = Math.ceil(items.length / columns)
  const rowHeights = Array.from({ length: rowCount }, () => 0)
  items.forEach((item, index) => {
    const col = index % columns
    const row = Math.floor(index / columns)
    colWidths[col] = Math.max(colWidths[col], item.width)
    rowHeights[row] = Math.max(rowHeights[row], item.height)
  })
  return items.map((_item, index) => {
    const col = index % columns
    const row = Math.floor(index / columns)
    const x = origin.x + colWidths.slice(0, col).reduce((sum, w) => sum + w + gap, 0)
    const y = origin.y + rowHeights.slice(0, row).reduce((sum, h) => sum + h + gap, 0)
    return { x: Math.round(x), y: Math.round(y) }
  })
}

/**
 * Places a new board inside an existing section without colliding with any placed board or
 * subsection area, keeping it aligned and compact instead of creating an outlier.
 */
const placeInSectionBuild = (board, sectionId, sections, placed) => {
  const directMembers = placed.filter((b) => b.section === sectionId)
  const allMembers = placed.filter((b) => b.section && sectionChain(b.section, sections).includes(sectionId))
  const childAreas = sections
    .filter((s) => s.parent === sectionId)
    .map((s) => drawnArea(s.id, sections, placed))
    .filter(Boolean)
  const sectionUnits = [...directMembers.map(drawnRect), ...childAreas]
  const storedArea = drawnArea(sectionId, sections, placed)
  const base =
    allMembers.length > 0
      ? hull(allMembers)
      : sectionUnits.length > 0
        ? hull(sectionUnits)
        : (storedArea ?? { x: 0, y: 0, width: 0, height: 0 })
  const unitsHull = sectionUnits.length > 0 ? hull(sectionUnits) : base
  const ownChain = sectionChain(sectionId, sections)
  const foreignAreas = sections
    .filter((s) => !ownChain.includes(s.id))
    .map((s) => drawnArea(s.id, sections, placed))
    .filter(Boolean)

  const candidates = []
  for (const member of directMembers) {
    candidates.push({ x: member.x + member.width + GAP, y: member.y })
    candidates.push({ x: member.x, y: member.y + member.height + GAP })
  }
  if (directMembers.length > 0 && childAreas.length === 0) {
    const directHull = hull(directMembers)
    candidates.push({ x: directHull.x, y: directHull.y + directHull.height + GAP })
  }
  for (const area of childAreas) {
    candidates.push({ x: Math.round(area.x + area.width + GAP), y: Math.round(area.y + TITLE_BAR) })
    candidates.push({ x: Math.round(area.x), y: Math.round(area.y + area.height + GAP + TITLE_BAR) })
    if (directMembers.length === 0) {
      candidates.push({ x: Math.round(area.x - GAP - board.width), y: Math.round(area.y + TITLE_BAR) })
    }
  }

  const isFree = (spot) => {
    const rect = { x: spot.x, y: spot.y, width: board.width, height: board.height }
    const drawn = drawnRect(rect)
    if (placed.some((other) => close(rect, other, GAP) || overlaps(drawn, drawnRect(other)))) return false
    if (childAreas.some((area) => overlaps(drawn, area) || close(drawn, area, GAP))) return false
    if (foreignAreas.some((area) => overlaps(drawn, area) || close(drawn, area, SECTION_PAD))) return false
    return true
  }

  const foreignOverlapCount = (spot) => {
    const candidate = { ...board, x: spot.x, y: spot.y, section: sectionId }
    const grownArea = drawnArea(sectionId, sections, [...placed, candidate])
    if (!grownArea) return 0
    return foreignAreas.filter((area) => overlaps(grownArea, area)).length
  }

  const valid = candidates
    .filter(isFree)
    .map((spot) => {
      const grown = hull([...allMembers, { ...spot, width: board.width, height: board.height }])
      return {
        x: Math.round(spot.x),
        y: Math.round(spot.y),
        foreignOverlaps: foreignOverlapCount(spot),
        growth: grown.width * grown.height - base.width * base.height,
      }
    })
    .sort((a, b) => a.foreignOverlaps - b.foreignOverlaps || a.growth - b.growth || a.y - b.y || a.x - b.x)

  if (valid[0]) return { x: valid[0].x, y: valid[0].y }

  let y = Math.round(unitsHull.y + unitsHull.height + GAP + (childAreas.length > 0 ? TITLE_BAR : 0))
  const x = Math.round(unitsHull.x)
  for (let tries = 0; tries < 50; tries += 1) {
    if (isFree({ x, y })) return { x, y }
    y += board.height + GAP
  }
  return { x, y }
}

/** Positions for `sizes` below every `existing` rect, left aligned, wrapping at `ROW_WIDTH`. Same rule as `placeAtEnd` in `app/src/lib/board-placement.mjs`, which the shipped app cannot import from here. */
const placeAtEnd = (existing, sizes) => {
  const left = existing.length > 0 ? Math.min(...existing.map((rect) => rect.x)) : 0
  let rowY = existing.length > 0 ? Math.max(...existing.map((rect) => rect.y + rect.height)) + GAP : 0
  let cursorX = left
  let rowHeight = 0
  return sizes.map((size) => {
    if (cursorX > left && cursorX - left + size.width > ROW_WIDTH) {
      rowY += rowHeight + GAP
      cursorX = left
      rowHeight = 0
    }
    const position = { x: Math.round(cursorX), y: Math.round(rowY) }
    cursorX += size.width + GAP
    rowHeight = Math.max(rowHeight, size.height)
    return position
  })
}

const UNSORTED = { id: 'unsorted', title: 'Unsorted' }

export const readBoard = readBoardMeta

export const boardsOnDisk = (designDir) =>
  listBoards(designDir).map((board) => board.name)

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

/** True when `canvas.json` is missing or a board file in `designDir` is not listed on any page. */
export const needsRegistration = (designDir) => {
  const file = join(designDir, 'canvas.json')
  if (!existsSync(file)) return true
  const previous = readPrevious(file)
  const assigned = new Set(
    (previous.pages ?? []).flatMap((page) =>
      page.boards.flatMap((b) => (typeof b.board === 'string' && b.board !== '' ? [b.name, b.board] : [b.name])),
    ),
  )
  return boardsOnDisk(designDir).some((name) => !assigned.has(name))
}

/**
 * Writes `<designDir>/canvas.json`. Keeps existing pages, positions, overrides and bindings, adds
 * unlisted boards to the `unsorted` page in a grid, and drops boards whose file is gone.
 * Throws when the design folder is unreadable or an existing `canvas.json` is not valid JSON.
 */
export const buildCanvas = (designDir) => {
  const file = join(designDir, 'canvas.json')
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
    const boards = []
    const placedOf = (board) => {
      const kept = earlier.get(board.name)
      return Number.isFinite(kept?.x) && Number.isFinite(kept?.y) ? kept : null
    }
    const sectionOf = (board) => {
      const kept = earlier.get(board.name)
      return typeof kept?.section === 'string' && sectionIds.has(kept.section) ? kept.section : undefined
    }
    const placed = sized
      .filter((board) => placedOf(board))
      .map((board) => ({
        ...board,
        x: placedOf(board).x,
        y: placedOf(board).y,
        ...(sectionOf(board) ? { section: sectionOf(board) } : {}),
      }))
    const fresh = sized.filter((board) => !placedOf(board))
    const spots = new Map()

    const freshSectioned = new Map()
    const freshLoose = []
    for (const board of fresh) {
      const sec = sectionOf(board)
      if (sec) {
        if (!freshSectioned.has(sec)) freshSectioned.set(sec, [])
        freshSectioned.get(sec).push(board)
      } else {
        freshLoose.push(board)
      }
    }

    for (const [secId, group] of freshSectioned) {
      const sec = sections.find((entry) => entry.id === secId)
      const hasExisting = placed.some(
        (b) => b.section && sectionChain(b.section, sections).includes(secId),
      )
      if (!hasExisting && sec?.layout?.mode !== 'free') {
        const storedArea = drawnArea(secId, sections, placed)
        const topAreas = sections
          .filter((s) => !s.parent && s.id !== secId)
          .map((s) => drawnArea(s.id, sections, placed))
          .filter(Boolean)
        const boxes = [...placed.map(drawnRect), ...topAreas]
        const origin = storedArea
          ? { x: Math.round(storedArea.x + SECTION_PAD), y: Math.round(storedArea.y + SECTION_PAD + TITLE_BAR) }
          : {
              x: boxes.length > 0 ? Math.min(...boxes.map((b) => b.x)) : 0,
              y:
                boxes.length > 0
                  ? Math.max(...boxes.map((b) => b.y + b.height)) + SECTION_PAD + GAP + TITLE_BAR
                  : 0,
            }
        const gap = typeof sec?.layout?.gap === 'number' ? sec.layout.gap : GAP
        const cols = typeof sec?.layout?.columns === 'number' ? sec.layout.columns : undefined
        const positions = placeGrid(group, origin, gap, cols)
        group.forEach((board, index) => {
          const spot = positions[index]
          spots.set(board.name, spot)
          placed.push({ ...board, ...spot, section: secId })
        })
      } else {
        for (const board of group) {
          const spot = hasExisting
            ? placeInSectionBuild(board, secId, sections, placed)
            : placeAtEnd(placed, [board])[0]
          spots.set(board.name, spot)
          placed.push({ ...board, ...spot, section: secId })
        }
      }
    }

    if (freshLoose.length > 0) {
      const topAreas = sections
        .filter((s) => !s.parent)
        .map((s) => drawnArea(s.id, sections, placed))
        .filter(Boolean)
      const existingBoxes = topAreas.length > 0 ? [...placed, ...topAreas] : placed
      placeAtEnd(existingBoxes, freshLoose).forEach((spot, index) => {
        spots.set(freshLoose[index].name, spot)
      })
    }
    for (const board of sized) {
      const kept = earlier.get(board.name)
      const spot = spots.get(board.name)
      boards.push({
        name: board.name,
        ...(typeof kept?.board === 'string' && kept.board !== '' ? { board: kept.board } : {}),
        ...(kept?.props && typeof kept.props === 'object' && !Array.isArray(kept.props)
          ? { props: kept.props }
          : {}),
        title: board.title,
        x: spot ? spot.x : kept.x,
        y: spot ? spot.y : kept.y,
        width: board.width,
        height: board.height,
        ...(typeof kept?.interactive === 'boolean' ? { interactive: kept.interactive } : {}),
        ...(typeof kept?.expand === 'string' ? { expand: kept.expand } : {}),
        ...(typeof kept?.section === 'string' && sectionIds.has(kept.section)
          ? { section: kept.section }
          : {}),
        ...(typeof kept?.variantOf === 'string' ? { variantOf: kept.variantOf } : {}),
        ...(typeof kept?.variantLabel === 'string' ? { variantLabel: kept.variantLabel } : {}),
        ...(typeof kept?.baseHash === 'string' ? { baseHash: kept.baseHash } : {}),
      })
    }
    return {
      id: page.id,
      title: page.title,
      ...(page.icon ? { icon: page.icon } : {}),
      ...(page.sections ? { sections: page.sections } : {}),
      boards,
    }
  })

  const canvas = {
    version: 1,
    pages,
    overrides: previous.overrides ?? { colors: {}, radius: {}, type: {} },
    bindings: previous.bindings ?? {},
  }
  writeFileSync(file, `${JSON.stringify(canvas, null, 2)}\n`)
  const boards = pages.reduce((sum, page) => sum + page.boards.length, 0)
  return { file, pages: pages.length, boards }
}
