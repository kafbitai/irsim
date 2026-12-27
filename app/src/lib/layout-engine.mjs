import { boardOfHref } from './board-href.mjs'
import { findOverlaps, GAP, near, placeAtEnd, resolveCollisions, TITLE_BAR } from './board-placement.mjs'
import { clustersOf } from './clusters.mjs'
import { bodyRoom, drawnBoardRect } from './device-frame.mjs'
import { usableSection } from './section-rules.mjs'

const PADDED = Symbol('paddedBoard')

const padBoard = (board) => {
  const room = bodyRoom(board)
  if (!room.left && !room.right && !room.top && !room.bottom) return board
  return {
    ...board,
    ...(typeof board.x === 'number' && Number.isFinite(board.x) ? { x: board.x - room.left } : {}),
    ...(typeof board.y === 'number' && Number.isFinite(board.y) ? { y: board.y - room.top } : {}),
    ...(typeof board.width === 'number' && Number.isFinite(board.width) ? { width: board.width + room.left + room.right } : {}),
    ...(typeof board.height === 'number' && Number.isFinite(board.height) ? { height: board.height + room.top + room.bottom } : {}),
    [PADDED]: { orig: board, room },
  }
}

const unpadBoard = (board, original) => {
  const room = bodyRoom(original)
  if (!room.left && !room.right && !room.top && !room.bottom) return board
  return {
    ...board,
    ...(typeof board.x === 'number' && Number.isFinite(board.x) ? { x: board.x + room.left } : {}),
    ...(typeof board.y === 'number' && Number.isFinite(board.y) ? { y: board.y + room.top } : {}),
    width: original.width,
    height: original.height,
  }
}

/** The margin the canvas draws around the boards of a section. */
export const SECTION_PAD = 64
const AUTO_COLUMNS = 4
const ASPECT = 1.6
const MAX_LINKS_PER_ITEM = 2
/**
 * An arrange has one gap between clusters: at least `least`, this share of the side of an average cluster, and this
 * share of the side of the page, so that a cluster name fits in the gap when the whole page is in view.
 */
const CLUSTER_GAP = { least: GAP * 3, cluster: 0.17, page: 0.04 }
/** How many times wider than the gaps inside the sections of a page the gap between those sections is. */
const SECTION_GAP = 1.5
/** The screen pixels a cluster name and the label of a section take above their boxes, and the width of the view that shows the page. */
const NAME_ROOM = { cluster: 24, section: 30, view: 1100 }
const MAX_ROOM_PASSES = 8
/** A flow this many times larger than rows of the same boards, when both fit a screen, is laid out in rows. */
const MAX_FLOW_STRETCH = 3
const ANCHOR = /<a\s(?:"[^"]*"|'[^']*'|[^>"'])*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi

const finite = (value) => typeof value === 'number' && Number.isFinite(value)

export const isPlaced = (board) => finite(board.x) && finite(board.y)

/** The canvas writes `placed: "hand"` on a board a person moved. Only an arrange moves such a board. */
export const isHandPlaced = (board) => board.placed === 'hand'

export const hull = (rects) => {
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const rect of rects) {
    if (rect.x < left) left = rect.x
    if (rect.y < top) top = rect.y
    if (rect.x + rect.width > right) right = rect.x + rect.width
    if (rect.y + rect.height > bottom) bottom = rect.y + rect.height
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export const drawnRect = (board) => {
  const meta = board?.[PADDED]
  if (meta) {
    return drawnBoardRect(
      { ...meta.orig, x: board.x + meta.room.left, y: board.y + meta.room.top },
      TITLE_BAR,
    )
  }
  return drawnBoardRect(board, TITLE_BAR)
}

const drawnUnit = (unit) => (unit.section === null ? drawnRect(unit) : unit)

export const overlaps = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

export const close = (a, b) => near(a, b, GAP)

const padded = ({ x, y, width, height }) => ({
  x: x - SECTION_PAD,
  y: y - SECTION_PAD,
  width: width + SECTION_PAD * 2,
  height: height + SECTION_PAD * 2,
})

export const storedArea = (entry) =>
  entry && finite(entry.x) && finite(entry.y) && finite(entry.width) && finite(entry.height) && entry.width >= 1 && entry.height >= 1
    ? { x: entry.x, y: entry.y, width: entry.width, height: entry.height }
    : null

/** The parent links of `sections`, each as `usableSection` returns it. A parent that is not in the list counts as none, and a cycle ends the chain. */
export const sectionTree = (sections) => {
  const byId = new Map(sections.map((entry) => [entry.id, usableSection(entry)]))
  const parentOf = new Map(
    sections.map((entry) => [entry.id, typeof entry.parent === 'string' && byId.has(entry.parent) ? entry.parent : null]),
  )
  const childrenOf = new Map()
  for (const [id, parent] of parentOf) {
    const list = childrenOf.get(parent)
    if (list) list.push(id)
    else childrenOf.set(parent, [id])
  }
  const chains = new Map()
  const chain = (id) => {
    if (id === null) return []
    let out = chains.get(id)
    if (out) return out
    out = []
    let at = id
    while (at !== null && at !== undefined && !out.includes(at)) {
      out.push(at)
      at = parentOf.get(at) ?? null
    }
    chains.set(id, out)
    return out
  }
  return {
    byId,
    parentOf,
    chain,
    known: (id) => typeof id === 'string' && byId.has(id),
    children: (id) => childrenOf.get(id) ?? [],
  }
}

/**
 * Placed boards grouped by section, with each drawn section area computed once and dropped only when
 * a board on its chain changes.
 */
export const createSpace = (tree, boards) => {
  const byName = new Map()
  const direct = new Map()
  const areas = new Map()
  const units = new Map()
  const keyOf = (board) => (tree.known(board.section) ? board.section : null)
  const invalidate = (key) => {
    units.delete(null)
    for (const id of tree.chain(key)) {
      units.delete(id)
      areas.delete(id)
    }
  }
  const remove = (name) => {
    const board = byName.get(name)
    if (!board) return
    byName.delete(name)
    direct.get(keyOf(board))?.delete(name)
    invalidate(keyOf(board))
  }
  const put = (board) => {
    const old = byName.get(board.name)
    if (old && keyOf(old) !== keyOf(board)) remove(board.name)
    byName.set(board.name, board)
    const key = keyOf(board)
    let group = direct.get(key)
    if (!group) {
      group = new Map()
      direct.set(key, group)
    }
    group.set(board.name, board)
    invalidate(key)
  }
  const boardsIn = (id) => [...(direct.get(id)?.values() ?? [])]
  const members = (id, seen = new Set()) => {
    if (seen.has(id)) return []
    seen.add(id)
    return [...boardsIn(id), ...tree.children(id).flatMap((child) => members(child, seen))]
  }
  const computing = new Set()
  /** The area the canvas draws for section `id`, as `sectionBounds` in `canvas/sections.ts` computes it. */
  const area = (id) => {
    if (areas.has(id)) return areas.get(id)
    if (computing.has(id)) return null
    computing.add(id)
    const parts = boardsIn(id).map(drawnRect)
    for (const child of tree.children(id)) {
      const inner = area(child)
      if (inner) parts.push(inner)
    }
    const fit = parts.length > 0 ? padded(hull(parts)) : null
    const stored = storedArea(tree.byId.get(id))
    const result = fit && stored ? hull([fit, stored]) : (fit ?? stored)
    computing.delete(id)
    areas.set(id, result)
    return result
  }
  /** The units of one container: its own boards as frames, and its child sections as the areas the canvas draws for them. */
  const unitsOf = (container) => {
    let out = units.get(container)
    if (out) return out
    out = boardsIn(container).map((board) => ({
      name: `board:${board.name}`,
      x: board.x,
      y: board.y,
      width: board.width,
      height: board.height,
      section: null,
    }))
    for (const child of tree.children(container)) {
      const rect = area(child)
      if (rect) out.push({ name: `section:${child}`, ...rect, section: child })
    }
    units.set(container, out)
    return out
  }
  const membersOf = (unit) => (unit.section === null ? [byName.get(unit.name.slice('board:'.length))] : members(unit.section))
  for (const board of boards) put(board)
  return {
    tree,
    put,
    remove,
    get: (name) => byName.get(name),
    all: () => [...byName.values()],
    boardsIn,
    members,
    area,
    units: unitsOf,
    membersOf,
  }
}

/**
 * The new x and y, by board name, that keep the neighbours of the `edited` boards `GAP` away from
 * them. A container is a section or the page. Each container on the section chain of an edited board
 * resolves its own units, deepest first: its boards, and its child sections as one rect each. The
 * units with an edited board stay. A pair that was already closer than `GAP` in `before` is not
 * pushed. A unit that holds a hand-placed board never moves: the edited unit moves away from it, or,
 * when that one holds a hand-placed board too, neither moves as a unit. Last, an edited or pushed
 * board that newly covers another board moves on its own, or the other one does when the first is
 * hand-placed or in `pinned`. In the containers of `settled`, which a layout just placed with its own
 * gap, only units that overlap are pushed.
 */
export const resolveLayout = (
  boards,
  sections,
  edited,
  before = boards,
  regrouped = new Set(),
  { settled: arranged = new Set(), pinned = new Set() } = {},
) => {
  const moved = new Map()
  const tree = sectionTree(sections)
  const names = new Set(edited)
  const space = createSpace(tree, boards.map((board) => ({ ...board })))
  const containers = new Set()
  for (const board of boards) {
    if (!names.has(board.name)) continue
    for (const id of tree.chain(tree.known(board.section) ? board.section : null)) containers.add(id)
    containers.add(null)
  }
  const depth = (id) => (id === null ? -1 : tree.chain(id).length - 1)
  const order = [...containers].sort((a, b) => depth(b) - depth(a))
  const sectionNow = new Map(boards.map((board) => [board.name, board.section]))
  const previous = createSpace(
    tree,
    before.map((board) => ({ ...board, section: sectionNow.get(board.name) ?? board.section })),
  )
  for (const container of order) {
    const units = space.units(container)
    const touched = new Set(
      units.filter((unit) => space.membersOf(unit).some((member) => names.has(member.name))).map((unit) => unit.name),
    )
    if (touched.size === 0) continue
    const unitByName = new Map(units.map((unit) => [unit.name, unit]))
    const wasClose = new Set(
      findOverlaps(previous.units(container), GAP)
        .filter((pair) => !pair.some((key) => key.startsWith('section:') && regrouped.has(key.slice('section:'.length))))
        .flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]),
    )
    const locked = new Set(
      units.filter((unit) => space.membersOf(unit).some(isHandPlaced)).map((unit) => unit.name),
    )
    const hit = new Set()
    const push = (name, other) => {
      if (!locked.has(name)) hit.add(name)
      else if (!locked.has(other)) hit.add(other)
    }
    for (const [a, b] of findOverlaps(units, GAP)) {
      if (wasClose.has(`${a}|${b}`)) continue
      if (arranged.has(container) && !overlaps(drawnUnit(unitByName.get(a)), drawnUnit(unitByName.get(b)))) continue
      if (touched.has(a) && !touched.has(b)) push(b, a)
      else if (touched.has(b) && !touched.has(a)) push(a, b)
      else if (touched.has(a) && touched.has(b)) {
        const involvesSection = a.startsWith('section:') || b.startsWith('section:')
        if ((involvesSection || overlaps(unitByName.get(a), unitByName.get(b))) && !hit.has(a) && !hit.has(b)) push(b, a)
      }
    }
    if (hit.size === 0) continue
    const fixed = units.filter((unit) => !hit.has(unit.name)).map((unit) => unit.name)
    for (const [key, to] of resolveCollisions(units, fixed, GAP)) {
      const unit = unitByName.get(key)
      for (const member of space.membersOf(unit)) {
        space.put({ ...member, x: member.x + to.x - unit.x, y: member.y + to.y - unit.y })
      }
    }
  }
  const start = new Map(boards.map((board) => [board.name, board]))
  const shifted = (board) => board.x !== start.get(board.name).x || board.y !== start.get(board.name).y
  const settled = space.all()
  const drawn = settled.map(drawnRect)
  const wasCovered = (a, b) => {
    const [oldA, oldB] = [previous.get(a.name), previous.get(b.name)]
    return oldA !== undefined && oldB !== undefined && overlaps(drawnRect(oldA), drawnRect(oldB))
  }
  const covering = new Set()
  settled.forEach((board, at) => {
    if (!names.has(board.name) && !shifted(board)) return
    settled.forEach((other, index) => {
      if (index === at || !overlaps(drawn[at], drawn[index]) || wasCovered(board, other)) return
      const stays = isHandPlaced(board) || (pinned.has(board.name) && !pinned.has(other.name) && !isHandPlaced(other))
      const loose = stays ? other : board
      if (!isHandPlaced(loose)) covering.add(loose.name)
    })
  })
  if (covering.size > 0) {
    const fixed = settled.filter((board) => !covering.has(board.name)).map((board) => board.name)
    for (const [name, to] of resolveCollisions(settled, fixed, GAP)) space.put({ ...space.get(name), ...to })
  }
  for (const board of boards) {
    const entry = space.get(board.name)
    if (entry && (entry.x !== board.x || entry.y !== board.y)) moved.set(board.name, { x: entry.x, y: entry.y })
  }
  return moved
}

/** The board names that the `<a href="Name.html">` links of a board source point at. */
export const linksIn = (source) => {
  const out = []
  for (const match of source.matchAll(ANCHOR)) {
    const board = boardOfHref(match[1] ?? match[2] ?? '')
    if (board && !out.includes(board)) out.push(board)
  }
  return out
}

const wrapWidthOf = (items, gap) =>
  Math.max(
    ...items.map((item) => item.width),
    Math.sqrt(items.reduce((sum, item) => sum + (item.width + gap) * (item.height + gap), 0) * ASPECT),
  )

const flowLine = (items, origin, gap, limit, out) => {
  let x = origin.x
  let y = origin.y
  let lineHeight = 0
  let count = 0
  for (const item of items) {
    if (count > 0 && x + item.width > origin.x + limit) {
      y += lineHeight + gap
      x = origin.x
      lineHeight = 0
      count = 0
    }
    out.set(item.name, { x: Math.round(x), y: Math.round(y) })
    x += item.width + gap
    lineHeight = Math.max(lineHeight, item.height)
    count += 1
  }
  return out
}

const offsets = (sizes, start, gap) => {
  let at = start
  return sizes.map((size) => {
    const here = at
    at += size + gap
    return here
  })
}

const gridOf = (items, origin, gap, requested, out) => {
  const columns = Math.max(1, Math.floor(requested ?? Math.ceil(Math.sqrt(items.length))) || 1)
  const widths = Array.from({ length: columns }, () => 0)
  const heights = Array.from({ length: Math.ceil(items.length / columns) }, () => 0)
  items.forEach((item, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    widths[column] = Math.max(widths[column], item.width)
    heights[row] = Math.max(heights[row], item.height)
  })
  const xs = offsets(widths, origin.x, gap)
  const ys = offsets(heights, origin.y, gap)
  items.forEach((item, index) => {
    out.set(item.name, { x: Math.round(xs[index % columns]), y: Math.round(ys[Math.floor(index / columns)]) })
  })
  return out
}

/**
 * Layered layout, left to right. Back edges of a depth first walk in input order are ignored, each
 * item sits one column after its furthest predecessor, and a column is ordered by the mean row of the
 * predecessors. Items without a link go in rows below.
 */
const layered = (items, edges, origin, gap, out, width) => {
  const index = new Map(items.map((item, at) => [item.name, at]))
  const next = items.map(() => [])
  const linked = new Set()
  for (const [from, to] of edges) {
    const a = index.get(from)
    const b = index.get(to)
    if (a === undefined || b === undefined || a === b || next[a].includes(b)) continue
    next[a].push(b)
    linked.add(a)
    linked.add(b)
  }
  const state = new Map()
  const order = []
  const previous = items.map(() => [])
  for (const root of [...linked].sort((a, b) => a - b)) {
    if (state.has(root)) continue
    state.set(root, 'open')
    const stack = [{ node: root, at: 0 }]
    while (stack.length > 0) {
      const top = stack[stack.length - 1]
      const to = next[top.node][top.at]
      if (to === undefined) {
        state.set(top.node, 'done')
        order.push(top.node)
        stack.pop()
        continue
      }
      top.at += 1
      if (state.get(to) === 'open') continue
      previous[to].push(top.node)
      if (!state.has(to)) {
        state.set(to, 'open')
        stack.push({ node: to, at: 0 })
      }
    }
  }
  const rank = new Map()
  for (const node of order.reverse()) {
    rank.set(node, Math.max(0, ...previous[node].map((from) => rank.get(from) + 1)))
  }
  const columns = []
  for (const node of [...linked].sort((a, b) => a - b)) (columns[rank.get(node)] ??= []).push(node)
  const row = new Map()
  let x = origin.x
  let bottom = origin.y
  for (const column of columns) {
    const mean = (node) =>
      previous[node].length === 0 ? node : previous[node].reduce((sum, from) => sum + (row.get(from) ?? 0), 0) / previous[node].length
    const weights = new Map(column.map((node) => [node, mean(node)]))
    column.sort((a, b) => weights.get(a) - weights.get(b) || a - b)
    let y = origin.y
    column.forEach((node, at) => {
      row.set(node, at)
      out.set(items[node].name, { x: Math.round(x), y: Math.round(y) })
      y += items[node].height + gap
    })
    bottom = Math.max(bottom, y)
    x += Math.max(...column.map((node) => items[node].width)) + gap
  }
  const rest = items.filter((_item, at) => !linked.has(at))
  if (rest.length === 0) return out
  const limit = Math.max(x - gap - origin.x, width ?? wrapWidthOf(rest, gap))
  return flowLine(rest, { x: origin.x, y: columns.length > 0 ? bottom : origin.y }, gap, limit, out)
}

/**
 * The top left of every item from `origin`, in input order, with `gap` between items. Without `mode`:
 * `flow` when `edges` join items, unless there are more than `MAX_LINKS_PER_ITEM` per item, as in a
 * navigation bar that links every screen to every other and gives no order; else `grid` for items of one size, else `wrap`.
 */
export const arrange = (items, origin, options = {}) => {
  const out = new Map()
  if (items.length === 0) return out
  const gap = options.gap ?? GAP
  const names = new Set(items.map((item) => item.name))
  const edges = (options.edges ?? []).filter(([a, b]) => a !== b && names.has(a) && names.has(b))
  const [first] = items
  const uniform = items.every((item) => item.width === first.width && item.height === first.height)
  const isFlow = edges.length > 0 && edges.length <= items.length * MAX_LINKS_PER_ITEM
  const mode = options.mode ?? (isFlow ? 'flow' : uniform ? 'grid' : 'wrap')
  if (mode === 'flow') return layered(items, edges, origin, gap, out, options.width)
  if (mode === 'grid') {
    const columns = options.columns ?? (options.mode ? undefined : Math.min(AUTO_COLUMNS, Math.ceil(Math.sqrt(items.length))))
    return gridOf(items, origin, gap, columns, out)
  }
  if (mode === 'row') return flowLine(items, origin, gap, Number.POSITIVE_INFINITY, out)
  if (mode === 'wrap') return flowLine(items, origin, gap, options.width ?? wrapWidthOf(items, gap), out)
  let y = origin.y
  for (const item of items) {
    out.set(item.name, { x: Math.round(origin.x), y: Math.round(y) })
    y += item.height + gap
  }
  return out
}

/**
 * `arrange`, after which an item closer than the gap to a rect of `fixed` moves to the nearest free
 * spot. `fixed` holds what stays: hand-placed boards and sub-section areas.
 */
export const arrangeAround = (items, origin, options, fixed) => {
  const spots = arrange(items, origin, options)
  if (fixed.length === 0) return spots
  const obstacles = fixed.map((rect, at) => ({ ...rect, name: `\0${at}` }))
  const placed = items.map(({ name, width, height }) => ({ name, width, height, ...spots.get(name) }))
  const names = obstacles.map((rect) => rect.name)
  for (const [name, to] of resolveCollisions([...obstacles, ...placed], names, options.gap ?? GAP)) spots.set(name, to)
  return spots
}

const modeOf = (entry) => entry.layout?.mode ?? (entry.variantOf ? 'row' : undefined)

/** The layout mode that says where a board joining the section goes, or `null` when the best free spot does. */
const joinModeOf = (entry) => {
  const mode = modeOf(entry)
  return mode === undefined || mode === 'free' ? null : mode
}

/**
 * A block is a set of board positions with the size of the rect that holds them, from (0, 0). For a
 * section that rect is the area the canvas draws for it, so a parent lays it out like a board.
 */
const blockOfSection = (tree, id, context) => {
  const entry = tree.byId.get(id)
  const own = context.boardsOf.get(id) ?? []
  const children = tree.children(id)
  if (entry.layout?.mode === 'free') {
    const inside = [id]
    for (let at = 0; at < inside.length; at += 1) inside.push(...tree.children(inside[at]))
    const all = inside.flatMap((key) => context.boardsOf.get(key) ?? [])
    if (all.length > 0 && all.every(isPlaced)) return blockOfRigid(all, fitOf(tree, id, context))
  }
  const items = [
    ...own.map((board) => ({ name: `board:${board.name}`, width: board.width, height: board.height, board })),
    ...children.flatMap((child) => {
      const block = blockOfSection(tree, child, context)
      return block ? [{ name: `section:${child}`, width: block.width, height: block.height, block }] : []
    }),
  ]
  if (items.length === 0) return null
  const mode = entry.layout?.mode === 'free' ? 'row' : modeOf(entry)
  const inner = context.clusters?.has(id)
    ? packBlocks([...clusteredBlock(id, context), ...items.flatMap((item) => item.block ?? [])], context.gaps.inside)
    : drawnBlock(blockOfItems(items, context, { mode, gap: entry.layout?.gap, columns: entry.layout?.columns }))
  return {
    width: inner.width + SECTION_PAD * 2,
    height: inner.height + SECTION_PAD * 2,
    positions: shift(inner.positions, SECTION_PAD, SECTION_PAD),
  }
}

/** The area the canvas draws for section `id` from its boards and sub-sections, without stored areas. */
const fitOf = (tree, id, context) => {
  const parts = (context.boardsOf.get(id) ?? []).map(drawnRect)
  for (const child of tree.children(id)) {
    const inner = fitOf(tree, child, context)
    if (inner) parts.push(inner)
  }
  return parts.length > 0 ? padded(hull(parts)) : null
}

/** Keeps the boards of a free section, whose drawn area is `box`, where they are relative to each other. */
const blockOfRigid = (boards, box) => ({
  width: box.width,
  height: box.height,
  positions: new Map(boards.map((board) => [board.name, { x: board.x - box.x, y: board.y - box.y }])),
})

/** Lays out boards and section blocks. With a gap smaller than the title bar, each height counts with a title bar, as the canvas counts it. */
const blockOfItems = (items, context, options) => {
  const itemOf = new Map()
  for (const item of items) {
    if (item.board) itemOf.set(item.board.name, item.name)
    else for (const name of item.block.positions.keys()) itemOf.set(name, item.name)
  }
  const edges = context.edges.flatMap(([from, to]) => {
    const a = itemOf.get(from)
    const b = itemOf.get(to)
    return a && b && a !== b ? [[a, b]] : []
  })
  const title = (options.gap ?? GAP) < TITLE_BAR ? TITLE_BAR : 0
  const spots = arrange(items.map((item) => ({ ...item, height: item.height + title })), { x: 0, y: 0 }, { ...options, edges })
  const positions = new Map()
  let width = 0
  let height = 0
  let top = 0
  for (const item of items) {
    const at = spots.get(item.name)
    if (item.board) top = Math.min(top, at.y - TITLE_BAR)
    width = Math.max(width, at.x + item.width)
    height = Math.max(height, at.y + item.height)
    if (item.board) positions.set(item.board.name, at)
    else {
      for (const [name, inner] of item.block.positions) positions.set(name, { x: at.x + inner.x, y: at.y + inner.y })
    }
  }
  return { width, height, top, positions }
}

/** The block of `inner`, measured from the title bars of its first row. */
const drawnBlock = (inner) => ({
  width: inner.width,
  height: inner.height - inner.top,
  positions: shift(inner.positions, 0, -inner.top),
})

/** The width of a screen of the target shape that shows all of a block. */
const screenOf = ({ width, height }) => Math.max(width, height * ASPECT)

/** The number of grid columns that makes boards of one size fit the smallest screen. */
const screenColumns = ([{ width, height }], count) => {
  const screenAt = (columns) =>
    screenOf({ width: columns * (width + GAP) - GAP, height: Math.ceil(count / columns) * (height + GAP) - GAP })
  let best = 1
  for (let columns = 2; columns <= count; columns += 1) if (screenAt(columns) < screenAt(best)) best = columns
  return best
}

/** The boards of one cluster, in the order of their links and of the page. */
const clusterBlock = (boards, context) => {
  const items = boards.map((board) => ({ name: `board:${board.name}`, width: board.width, height: board.height, board }))
  const columns = screenColumns(boards, boards.length)
  const block = drawnBlock(blockOfItems(items, context, { columns }))
  const at = (item) => block.positions.get(item.board.name)
  const ordered = [...items].sort((a, b) => at(a).x - at(b).x || at(a).y - at(b).y)
  const rows = drawnBlock(blockOfItems(ordered, { ...context, edges: [] }, { columns }))
  return screenOf(block) > screenOf(rows) * MAX_FLOW_STRETCH ? rows : block
}

/** Puts blocks in rows of at most `limit` wide, in their order. A block that fits below the one before it, inside its row, goes there. */
const packRows = (blocks, gap, limit) => {
  const spots = []
  let row = { y: 0, height: 0 }
  let column = null
  let width = 0
  for (const block of blocks) {
    if (column && block.width <= column.width && column.bottom + gap + block.height <= row.height) {
      spots.push({ x: column.x, y: row.y + column.bottom + gap })
      column.bottom += gap + block.height
      continue
    }
    const x = column ? column.x + column.width + gap : 0
    if (column && x + block.width > limit) {
      row = { y: row.y + row.height + gap, height: 0 }
      column = null
    }
    column = { x: column ? x : 0, width: block.width, bottom: block.height }
    row.height = Math.max(row.height, block.height)
    width = Math.max(width, column.x + block.width)
    spots.push({ x: column.x, y: row.y })
  }
  return { width, height: row.y + row.height, spots }
}

/** One block of all `blocks`, packed in rows of the width that fits the smallest screen. */
const packBlocks = (blocks, gap) => {
  if (blocks.length === 1) return blocks[0]
  const limits = new Set()
  let total = -gap
  for (const block of blocks) limits.add((total += gap + block.width))
  const widest = Math.max(...blocks.map((block) => block.width))
  let best = null
  for (const limit of limits) {
    if (limit < widest) continue
    const packed = packRows(blocks, gap, limit)
    if (best === null || screenOf(packed) < screenOf(best)) best = packed
  }
  const positions = new Map()
  blocks.forEach((block, at) => {
    for (const [name, spot] of shift(block.positions, best.spots[at].x, best.spots[at].y)) positions.set(name, spot)
  })
  return { width: best.width, height: best.height, positions }
}

/** `block` with `room` left free above it. */
const withRoom = (block, room) => ({ width: block.width, height: block.height + room, positions: shift(block.positions, 0, room) })

/** Whether the clusters of a container have names, which a single one does not need. */
const isNamed = (clusters) => (clusters?.length ?? 0) > 1

/** The boards of one container as a list with one block, their clusters packed below their names, or an empty list. */
const clusteredBlock = (id, { clusters, blocks, gaps }) => {
  const own = blocks.get(id)
  if (own.length === 0) return []
  return [packBlocks(isNamed(clusters.get(id)) ? own.map((block) => withRoom(block, gaps.name)) : own, gaps.cluster)]
}

/** One block of the whole page. A section has room for its label above it. */
const blockOfPage = (tree, context) => {
  const blocks = [
    ...tree.children(null).flatMap((id) => {
      const block = blockOfSection(tree, id, context)
      return block ? [withRoom(block, context.gaps.label)] : []
    }),
    ...clusteredBlock(null, context),
  ]
  return blocks.length > 0 ? packBlocks(blocks, context.gaps.section) : null
}

/** The clusters by section id, for every section without a layout, and for the boards in no section under `null`. */
const clustersIn = (tree, boardsOf) => {
  const free = [...tree.byId.values()].filter((entry) => modeOf(entry) === undefined).map((entry) => entry.id)
  return new Map([null, ...free].map((id) => [id, clustersOf(boardsOf.get(id) ?? [])]))
}

/** `clustersIn` for the boards and sections of a page. */
export const clustersOfPage = (boards, sections) => {
  const tree = sectionTree(sections)
  return clustersIn(tree, contextOf(tree, boards, []).boardsOf)
}

/**
 * The context of an arrange: the clusters with their blocks, the gaps between clusters, between the sub-sections
 * `inside` a section, which their borders make wider than the one between clusters, and between the sections of the
 * page, and the room for a cluster `name` and a section `label`. Names keep their size on the screen, so their room
 * grows until it fits them when the whole page, which that room makes larger, is in view.
 */
const clustering = (tree, boards, structure) => {
  const clusters = clustersIn(tree, structure.boardsOf)
  const blocks = new Map([...clusters].map(([id, list]) => [id, list.map((cluster) => clusterBlock(cluster.boards, structure))]))
  const count = [...clusters.values()].reduce((sum, list) => sum + list.length, 0)
  const side = Math.sqrt(boards.reduce((sum, board) => sum + board.width * board.height, 0))
  const cluster = Math.max(CLUSTER_GAP.least, (side / Math.sqrt(Math.max(1, count))) * CLUSTER_GAP.cluster, side * CLUSTER_GAP.page)
  const inside = Math.max(cluster, ...[...tree.byId.values()].map((entry) => entry.layout?.gap ?? 0))
  const contextFor = (scale) => ({
    ...structure,
    clusters,
    blocks,
    gaps: {
      cluster: Math.round(cluster),
      inside: Math.round(inside),
      section: Math.round(inside * SECTION_GAP),
      name: Math.max(0, Math.round(NAME_ROOM.cluster * scale) - TITLE_BAR),
      label: Math.round(NAME_ROOM.section * scale),
    },
  })
  let context = contextFor(0)
  let scale = 0
  for (let pass = 0; pass < MAX_ROOM_PASSES; pass += 1) {
    const block = blockOfPage(tree, context)
    const needed = block ? screenOf(block) / NAME_ROOM.view : 0
    if (needed <= scale) break
    scale = needed
    context = contextFor(scale)
  }
  return context
}

const contextOf = (tree, boards, edges) => {
  const boardsOf = new Map()
  for (const board of boards) {
    const key = tree.known(board.section) ? board.section : null
    const list = boardsOf.get(key)
    if (list) list.push(board)
    else boardsOf.set(key, [board])
  }
  return { boardsOf, edges }
}

const shift = (positions, x, y) =>
  new Map([...positions].map(([name, at]) => [name, { x: Math.round(at.x + x), y: Math.round(at.y + y) }]))

/**
 * Positions for the boards without x and y in sections that hold no placed board yet. Each such
 * section, with its sub-sections, is laid out bottom up as one block. A block with a stored area
 * starts there. A block inside a section that already has boards goes where `placeInSpace` puts it.
 * The other blocks go in rows below everything on the page.
 */
const layoutNewSections = (space, was, unplaced, edges) => {
  const { tree } = space
  const context = contextOf(tree, unplaced, edges)
  const boardNamed = new Map(unplaced.map((board) => [board.name, board]))
  const out = new Map()
  const occupied = new Map()
  const isOccupied = (id) => {
    let known = occupied.get(id)
    if (known === undefined) {
      known = space.boardsIn(id).length > 0 || tree.children(id).some(isOccupied)
      occupied.set(id, known)
    }
    return known
  }
  const roots = []
  const visit = (id) => {
    if (!isOccupied(id)) roots.push(id)
    else tree.children(id).forEach(visit)
  }
  tree.children(null).forEach(visit)
  const loose = []
  const commit = (block, x, y) => {
    for (const [name, at] of shift(block.positions, x, y)) {
      space.put({ ...boardNamed.get(name), ...at })
      out.set(name, at)
    }
  }
  for (const id of roots) {
    const parent = tree.parentOf.get(id)
    const block = blockOfSection(tree, id, context)
    if (!block) continue
    const stored = storedArea(tree.byId.get(id))
    if (stored) commit(block, stored.x, stored.y)
    else if (parent !== null) {
      const spot = placeInSpace(space, was, { name: `\0${id}`, width: block.width, height: block.height, section: parent })
      if (spot) commit(block, spot.x, spot.y)
    } else loose.push({ name: id, width: block.width, height: block.height, block })
  }
  if (loose.length > 0) {
    const boxes = [
      ...space.all().filter((board) => !out.has(board.name)).map(drawnRect),
      ...tree.children(null).flatMap((id) => space.area(id) ?? []),
    ]
    const existing = boxes.length > 0 ? hull(boxes) : null
    const origin = existing
      ? { x: existing.x, y: existing.y + existing.height + GAP }
      : { x: -SECTION_PAD, y: -SECTION_PAD - TITLE_BAR }
    const spots = arrange(loose, origin, { mode: 'wrap' })
    for (const item of loose) {
      const at = spots.get(item.name)
      commit(item.block, at.x, at.y)
    }
  }
  return out
}

const CELL = 2000

/** Finds the rects of a list that may come within `GAP` of a rect, from square buckets of `CELL` units. */
const createIndex = (rects) => {
  const buckets = new Map()
  const cellsOf = (rect, visit) => {
    for (let column = Math.floor((rect.x - GAP) / CELL); column * CELL <= rect.x + rect.width + GAP; column += 1) {
      for (let row = Math.floor((rect.y - GAP) / CELL); row * CELL <= rect.y + rect.height + GAP; row += 1) {
        if (visit(`${column},${row}`)) return true
      }
    }
    return false
  }
  for (const rect of rects) {
    cellsOf(rect, (key) => {
      const bucket = buckets.get(key)
      if (bucket) bucket.push(rect)
      else buckets.set(key, [rect])
      return false
    })
  }
  return { some: (rect, test) => cellsOf(rect, (key) => buckets.get(key)?.some(test) ?? false) }
}

const byLevel = (a, b) => {
  for (let at = 0; at < a.length; at += 1) if (a[at] !== b[at]) return a[at] - b[at]
  return 0
}

/**
 * For each level above section `id`, page first, how many units the section newly comes within `GAP`
 * of when it grows to hold `rect`.
 */
const touchCounter = (space, id) => {
  const levels = space.tree.chain(id).map((key) => {
    const area = space.area(key)
    const others = space
      .units(space.tree.parentOf.get(key) ?? null)
      .filter((unit) => unit.section !== key && !(area && close(area, unit)))
    return { area, others }
  })
  return (rect) => {
    let inner = rect
    const counts = levels.map(({ area, others }) => {
      const pad = padded(inner)
      inner = area ? hull([area, pad]) : pad
      return others.reduce((count, unit) => count + (close(inner, unit) ? 1 : 0), 0)
    })
    return counts.reverse()
  }
}

/**
 * The x and y for the board `self`, which `space` does not hold, inside its section: right of or below
 * a board of the section or a child section's drawn area, touching the fewest other units and growing
 * the section least. A spot never crowds a child section's drawn area, a board of the section or a
 * board outside the top level section. `was` holds the boards where they stood before this write.
 * When outside boards block every spot, a spot is taken whose blockers `resolveLayout` then pushes.
 * When there is none either, the board goes below the section, clear of every obstacle. Returns `null` when
 * the board has no known section or the section has no board.
 */
export const placeInSpace = (space, was, self) => {
  const { tree } = space
  if (!tree.known(self.section)) return null
  const id = self.section
  const members = space.members(id)
  if (members.length === 0) return null
  const memberNames = new Set(members.map((member) => member.name))
  const all = space.all()
  const directMembers = space.boardsIn(id)
  const childAreas = tree.children(id).flatMap((child) => space.area(child) ?? [])
  const base = hull(members)
  const unitsHull = hull([...directMembers.map(drawnRect), ...childAreas])
  const chain = tree.chain(id)
  const root = chain.at(-1)
  const rootOf = (board) => (tree.known(board.section) ? tree.chain(board.section).at(-1) : null)
  const unfixable = (other) => {
    if (isHandPlaced(other) || memberNames.has(other.name)) return true
    const theirs = tree.known(other.section) ? tree.chain(other.section) : []
    const common = chain.findIndex((candidate) => theirs.includes(candidate))
    const mineKey = common === -1 ? chain.at(-1) : chain[common - 1]
    const theirsAt = common === -1 ? theirs.length : theirs.indexOf(chain[common])
    const theirKey = theirsAt > 0 ? theirs[theirsAt - 1] : null
    const mineArea = mineKey === undefined ? null : was.area(mineKey)
    const theirArea = theirKey === null ? (was.get(other.name) ?? null) : was.area(theirKey)
    return mineArea !== null && theirArea !== null && close(mineArea, theirArea)
  }
  const spots = []
  for (const member of directMembers) {
    spots.push({ x: member.x + member.width + GAP, y: member.y })
    spots.push({ x: member.x, y: member.y + member.height + GAP })
  }
  if (directMembers.length > 0 && childAreas.length === 0) {
    const directHull = hull(directMembers)
    spots.push({ x: directHull.x, y: directHull.y + directHull.height + GAP })
  }
  for (const area of childAreas) {
    spots.push({ x: Math.round(area.x + area.width + GAP), y: Math.round(area.y + TITLE_BAR) })
    spots.push({ x: Math.round(area.x), y: Math.round(area.y + area.height + GAP + TITLE_BAR) })
    if (directMembers.length === 0) {
      spots.push({ x: Math.round(area.x - GAP - self.width), y: Math.round(area.y + TITLE_BAR) })
    }
  }
  const foreignAreas = [...tree.byId.keys()].flatMap((entry) =>
    tree.chain(entry).at(-1) === root ? [] : (space.area(entry) ?? []),
  )
  const strict = createIndex(all.filter((other) => memberNames.has(other.name) || rootOf(other) !== root))
  const own = createIndex(members)
  const related = all.filter((other) => !memberNames.has(other.name) && rootOf(other) === root)
  const isPushable = (placed) => {
    const mine = drawnRect(placed)
    return !(
      childAreas.some((area) => close(mine, area)) ||
      own.some(placed, (other) => close(placed, other)) ||
      all.some((other) => overlaps(mine, drawnRect(other)) && unfixable(other))
    )
  }
  const isFree = (placed) => {
    const mine = drawnRect(placed)
    return !(
      childAreas.some((area) => close(mine, area)) ||
      foreignAreas.some((area) => overlaps(mine, area)) ||
      strict.some(placed, (other) => close(placed, other)) ||
      related.some((other) => overlaps(mine, drawnRect(other)) && unfixable(other))
    )
  }
  const touches = touchCounter(space, id)
  const scored = spots
    .map((spot) => {
      const placed = { ...self, ...spot }
      const grown = hull([base, placed])
      return { placed, touches: touches(drawnRect(placed)), growth: grown.width * grown.height }
    })
    .sort((a, b) => byLevel(a.touches, b.touches) || a.growth - b.growth || a.placed.y - b.placed.y || a.placed.x - b.placed.x)
  const best = scored.find(({ placed }) => isFree(placed)) ?? scored.find(({ placed }) => isPushable(placed))
  if (best) return { x: best.placed.x, y: best.placed.y }
  const fallback = {
    x: Math.round(unitsHull.x),
    y: Math.round(unitsHull.y + unitsHull.height + GAP + (childAreas.length > 0 ? TITLE_BAR : 0)),
  }
  const mine = { name: self.name, ...drawnRect({ ...self, ...fallback }) }
  const obstacles = [
    ...all.map((other) => ({ name: `board:${other.name}`, ...drawnRect(other) })),
    ...childAreas.map((area, at) => ({ name: `child:${at}`, ...area })),
    ...foreignAreas.map((area, at) => ({ name: `foreign:${at}`, ...area })),
  ]
  if (!obstacles.some((obstacle) => overlaps(mine, obstacle))) return fallback
  const moved = resolveCollisions([...obstacles, mine], obstacles.map((obstacle) => obstacle.name), GAP).get(self.name)
  return moved ? { x: moved.x, y: moved.y + TITLE_BAR } : fallback
}

/** True when `board` sits far outside the bounding hull of its section's existing members. */
const isOutlier = (board, members) => {
  if (members.length === 0) return false
  const box = hull(members)
  const gapX = Math.max(board.x, box.x) - Math.min(board.x + board.width, box.x + box.width)
  const gapY = Math.max(board.y, box.y) - Math.min(board.y + board.height, box.y + box.height)
  return gapX > Math.max(board.width, 400) || gapY > Math.max(board.height, 400)
}

/** Whether the drawn rect of `board`, which `space` holds, overlaps another board or a section area the board does not sit in. */
const collides = (space, board) => {
  const { tree } = space
  const mine = drawnRect(board)
  if (space.all().some((other) => other.name !== board.name && overlaps(mine, drawnRect(other)))) return true
  const own = tree.known(board.section) ? tree.chain(board.section) : []
  return [...tree.byId.keys()].some((id) => {
    if (own.includes(id)) return false
    const area = space.area(id)
    return area !== null && overlaps(mine, area)
  })
}

/** Whether the drawn area of a section overlaps another unit of its container. */
const sectionCrowds = (space, id) => {
  const mine = space.area(id)
  return mine !== null && space.units(space.tree.parentOf.get(id) ?? null).some((unit) => unit.section !== id && overlaps(mine, unit))
}

/** A stored section area shifts with its boards when every board in the section, or in a section below it, moved by the same distance. */
export const shiftAreas = (sections, before, after, skip = new Set()) => {
  if (!sections.some((entry) => storedArea(entry) && !skip.has(entry.id))) return sections
  const tree = sectionTree(sections)
  const was = new Map(before.map((board) => [board.name, board]))
  const deltas = new Map()
  for (const board of after) {
    if (!tree.known(board.section)) continue
    const old = was.get(board.name)
    const delta = old ? { dx: board.x - old.x, dy: board.y - old.y } : null
    for (const id of tree.chain(board.section)) {
      const seen = deltas.get(id)
      if (seen === undefined) deltas.set(id, delta)
      else if (seen && !(delta && delta.dx === seen.dx && delta.dy === seen.dy)) deltas.set(id, null)
    }
  }
  let changed = false
  const next = sections.map((entry) => {
    const delta = deltas.get(entry.id)
    if (!storedArea(entry) || skip.has(entry.id) || !delta || (delta.dx === 0 && delta.dy === 0)) return entry
    changed = true
    return { ...entry, x: entry.x + delta.dx, y: entry.y + delta.dy }
  })
  return changed ? next : sections
}

const LINE_TOLERANCE = 16

/** The rects grouped in rows by their top, each row left to right. */
const linesOf = (rects) => {
  const lines = []
  for (const rect of [...rects].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.at(-1)
    if (line && rect.y - line[0].y <= LINE_TOLERANCE) line.push(rect)
    else lines.push([rect])
  }
  return lines.map((line) => line.sort((a, b) => a.x - b.x))
}

const MAX_ROWS_PER_COLUMN = 2

const longestOf = (lines) => Math.max(...lines.map((line) => line.length))

const isTall = (rows, columns) => rows > columns * MAX_ROWS_PER_COLUMN

/** The columns of a grid without `columns`, in rows `lines`, when it holds `count` units: as they are until it gets tall, then as an arrange picks them. */
const gridColumns = (lines, count) => {
  const columns = longestOf(lines)
  return lines.length < 2 || isTall(Math.ceil(count / columns), columns) ? Math.max(columns, Math.ceil(Math.sqrt(count))) : columns
}

const hasStoredArea = (tree, id, seen = new Set()) => {
  if (seen.has(id)) return false
  seen.add(id)
  return storedArea(tree.byId.get(id)) !== null || tree.children(id).some((child) => hasStoredArea(tree, child, seen))
}

const shiftsStoredArea = (tree, units, spots) =>
  units.some((unit) => {
    const to = spots.get(unit.name)
    return unit.section !== null && (to.x !== unit.x || to.y !== unit.y) && hasStoredArea(tree, unit.section)
  })

/**
 * The spots, by unit name, that the layout of section `id` gives its units and the `joining` boards in
 * page order, or `null` when the units do not stand where that layout puts them. The canvas arranges with
 * the title bar added to each height, so both forms count. The number of columns
 * and the width of wrapped rows stay as they are, so a board at the end of the order moves no other one,
 * except when `gridColumns` adds columns.
 */
const relayout = (space, id, joining, order, links) => {
  const { tree } = space
  const { layout } = tree.byId.get(id)
  const mode = joinModeOf(tree.byId.get(id))
  const gap = layout?.gap ?? GAP
  const byOrder = (a, b) => order.get(a.name) - order.get(b.name)
  const units = [...space.units(id)].sort(byOrder)
  const all = [
    ...units,
    ...joining.map((board) => ({ name: `board:${board.name}`, width: board.width, height: board.height, section: null })),
  ].sort(byOrder)
  const box = hull(units)
  const edges = []
  if (mode === 'flow') {
    const unitOf = new Map(joining.map((board) => [board.name, `board:${board.name}`]))
    for (const unit of units) for (const member of space.membersOf(unit)) unitOf.set(member.name, unit.name)
    for (const [from, to] of links) {
      const [a, b] = [unitOf.get(from), unitOf.get(to)]
      if (a && b && a !== b) edges.push([a, b])
    }
  }
  const optionsFor = (list) => {
    if (mode === 'row' || mode === 'column') return { mode, gap }
    const names = new Set(list.map((unit) => unit.name))
    const linked = new Set(edges.filter((edge) => edge.every((name) => names.has(name))).flat())
    const lines = linesOf(units.filter((unit) => !linked.has(unit.name)))
    const grows = list !== units && lines.length < 2
    if (mode === 'grid') {
      return { mode, gap, columns: layout.columns ?? (list === units ? longestOf(lines) : gridColumns(lines, list.length)) }
    }
    const extent = Math.max(0, ...lines.flat().map((unit) => unit.x + unit.width - box.x))
    const free = list.filter((unit) => !linked.has(unit.name))
    return { mode, gap, edges, width: grows && free.length > 0 ? Math.max(extent, wrapWidthOf(free, gap)) : extent }
  }
  const spotsFor = (list, titled) =>
    arrange(
      list.map(({ name, width, height }) => ({ name, width, height: height + (titled ? TITLE_BAR : 0) })),
      { x: box.x, y: box.y },
      optionsFor(list),
    )
  for (const titled of gap < TITLE_BAR ? [true] : [false, true]) {
    const now = spotsFor(units, titled)
    if (!units.every((unit) => now.get(unit.name).x === unit.x && now.get(unit.name).y === unit.y)) continue
    const spots = spotsFor(all, titled)
    return shiftsStoredArea(tree, units, spots) ? null : spots
  }
  return null
}

/** The spots of a grid that does not stand as laid out, for example with a hole, in its reading order, or `null` when it is not tall. */
const compactGrid = (space, id, layout) => {
  const lines = linesOf(space.units(id))
  if (layout.columns !== undefined || !isTall(lines.length, longestOf(lines))) return null
  const units = lines.flat()
  const { x, y } = hull(units)
  const gap = layout.gap ?? GAP
  const title = gap < TITLE_BAR ? TITLE_BAR : 0
  const spots = arrange(units.map((unit) => ({ ...unit, height: unit.height + title })), { x, y }, { mode: 'grid', gap })
  return shiftsStoredArea(space.tree, units, spots) ? null : spots
}

/** The next free place of a row, column, grid or wrap layout after `units`, which all stay. */
const nextSlot = (units, size, mode, layout) => {
  const gap = layout?.gap ?? GAP
  const box = hull(units)
  const below = { x: box.x, y: box.y + box.height + (gap < TITLE_BAR ? gap + TITLE_BAR : gap) }
  if (mode === 'row') return { x: box.x + box.width + gap, y: units[0].y }
  if (mode === 'column') return { ...below, x: units[0].x }
  const lines = linesOf(units)
  const last = lines.at(-1)
  const longest = lines.reduce((best, line) => (line.length > best.length ? line : best))
  const end = Math.max(...last.map((unit) => unit.x + unit.width)) + gap
  const spot = { x: end, y: last[0].y }
  if (mode === 'grid') {
    const columns = layout.columns ?? (lines.length < 2 ? gridColumns(lines, units.length + 1) : longest.length)
    if (last.length >= columns) return below
    spot.x = Math.max(end, longest[last.length]?.x ?? end)
  } else {
    const width = lines.length < 2 ? Math.max(box.width, wrapWidthOf([...units, size], gap)) : box.width
    if (end + size.width > box.x + width) return below
  }
  const drawn = drawnRect({ ...size, ...spot })
  return units.some((unit) => overlaps(drawn, drawnUnit(unit))) ? below : spot
}

/** The spots of `joining` as one row right of the units of a variants section, or below them when hand-placed boards are in the way. */
const variantRow = (space, units, joining, gap) => {
  const box = hull(units)
  const names = new Set(units.map((unit) => unit.name))
  const others = space.all().filter((board) => isHandPlaced(board) && !names.has(`board:${board.name}`))
  const rowAt = (origin) => {
    const spots = arrange(joining, origin, { mode: 'row', gap })
    return joining.map((board) => ({ ...board, ...spots.get(board.name) }))
  }
  const right = rowAt({ x: box.x + box.width + gap, y: units[0].y })
  const isClear = (row) => !row.some((board) => others.some((other) => overlaps(drawnRect(board), drawnRect(other))))
  if (isClear(right)) return right
  const below = rowAt({ x: units[0].x, y: box.y + box.height + Math.max(gap, TITLE_BAR) })
  return isClear(below) ? below : right
}

/**
 * Puts the `joining` boards in section `id` where its layout puts them, and returns the names of the
 * boards that got a new position. Returns `null` when the best free spot decides instead: a section
 * without a layout mode, one that holds a hand-placed board, or a flow that no longer stands as laid
 * out. In a variants section nothing but the joining boards moves, so a hand-placed board is no obstacle to its row.
 */
const joinLayout = (space, id, joining, order, links) => {
  const entry = space.tree.byId.get(id)
  const mode = joinModeOf(entry)
  if (mode === null || space.units(id).length === 0) return null
  const inPlaceOrder = () => [...space.units(id)].sort((a, b) => order.get(a.name) - order.get(b.name))
  if (entry.variantOf && mode === 'row') {
    for (const board of variantRow(space, inPlaceOrder(), joining, entry.layout?.gap ?? GAP)) space.put(board)
    return joining.map((board) => board.name)
  }
  if (space.members(id).some(isHandPlaced)) return null
  let spots = relayout(space, id, joining, order, links)
  if (spots === null) {
    if (mode === 'flow') return null
    for (const board of joining) space.put({ ...board, ...nextSlot(inPlaceOrder(), board, mode, entry.layout) })
    spots = mode === 'grid' ? compactGrid(space, id, entry.layout) : null
    if (spots === null) return joining.map((board) => board.name)
  }
  const moved = joining.map((board) => board.name)
  for (const unit of space.units(id)) {
    const to = spots.get(unit.name)
    if (to.x === unit.x && to.y === unit.y) continue
    for (const member of space.membersOf(unit)) {
      space.put({ ...member, x: member.x + to.x - unit.x, y: member.y + to.y - unit.y })
      moved.push(member.name)
    }
  }
  for (const board of joining) space.put({ ...board, ...spots.get(`board:${board.name}`) })
  return moved
}

/** The place of every unit name in the order `blockOfSection` lays units out: boards, then sections. */
const unitOrder = (boards, sections) =>
  new Map([...boards.map((board) => `board:${board.name}`), ...sections.map((entry) => `section:${entry.id}`)].map((name, at) => [name, at]))

/** Whether boards that all move into section `id` in one write can stay where they are: nothing else stands between them. */
const standsAlone = (space, id) => {
  const { tree } = space
  const members = space.members(id)
  const names = new Set(members.map((member) => member.name))
  const box = hull(members.map(drawnRect))
  if (space.all().some((other) => !names.has(other.name) && overlaps(box, drawnRect(other)))) return false
  const chain = tree.chain(id)
  return [...tree.byId.keys()].every((key) => {
    if (chain.includes(key) || tree.chain(key).includes(id)) return true
    const area = space.area(key)
    return area === null || !overlaps(box, area)
  })
}

const contains = (outer, inner) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

const changedSection = (old, board) =>
  old !== undefined && isPlaced(old) && old.section !== board.section && old.x === board.x && old.y === board.y

/**
 * The names of the boards whose section changed while their x and y did not, and that have to move into
 * the new section. Hand-placed boards stay, and so do the boards of a renamed section, the source of
 * new variants, a board already inside a section without a layout mode, and boards that form a new
 * section where they stand.
 */
const boardsToMove = (space, prior, boards, links, order) => {
  const { tree } = space
  const groups = new Map()
  for (const board of boards) {
    if (!space.get(board.name) || isHandPlaced(board) || !tree.known(board.section)) continue
    if (!changedSection(prior.get(board.name), board)) continue
    const group = groups.get(board.section)
    if (group) group.push(board)
    else groups.set(board.section, [board])
  }
  const out = new Set()
  if (groups.size === 0) return out
  const changed = new Set([...groups.values()].flat().map((board) => board.name))
  const rest = createSpace(tree, space.all().filter((board) => !changed.has(board.name)))
  for (const [id, group] of groups) {
    const entry = tree.byId.get(id)
    if (entry.variantOf && group.every((board) => board.name === entry.variantOf)) continue
    const mode = joinModeOf(entry)
    if (rest.members(id).length > 0) {
      const area = rest.area(id)
      for (const board of group) {
        if (mode !== null || !contains(area, drawnRect(board)) || collides(space, board)) out.add(board.name)
      }
      continue
    }
    const from = new Set(group.map((board) => prior.get(board.name).section))
    const [old] = from
    if (from.size === 1 && typeof old === 'string' && !tree.known(old)) continue
    const wasInside = (key) => group.every((board) => {
      const { section } = prior.get(board.name)
      return tree.known(section) && tree.chain(section).includes(key)
    })
    const stretches = tree.chain(id).some((key) => rest.members(key).length > 0 && !wasInside(key))
    if (!stretches && standsAlone(space, id) && (mode === null || relayout(space, id, [], order, links) !== null)) continue
    for (const board of group) out.add(board.name)
  }
  return out
}

/** Whether `layoutPage` reads the links of `page`: it holds a board without x and y, or a board that is new in a `flow` section. */
export const needsLinks = (before, page) => {
  if (!page.boards.every(isPlaced)) return true
  const flows = new Set((page.sections ?? []).filter((entry) => entry.layout?.mode === 'flow').map((entry) => entry.id))
  if (flows.size === 0) return false
  const prior = new Map((before?.boards ?? []).map((board) => [board.name, board]))
  return page.boards.some((board) => flows.has(board.section) && prior.get(board.name)?.section !== board.section)
}

const GEOMETRY = ['x', 'y', 'width', 'height']
const AREA_KEYS = ['parent', ...GEOMETRY]

/**
 * The page that `page` becomes after the layout rules ran on what changed since `before`, the one
 * path `irsim build`, disk sync and the canvas read path share. Boards without x and y are placed:
 * a section without boards is laid out as a block, a board joining a section with boards goes where the
 * layout mode of the section puts it, or beside them, and a board without a section goes below the page.
 * A board whose section changed while its x and y did not is placed the same way, as `boardsToMove`
 * says. `links` are board name pairs. A board with x and y keeps them unless its drawn rect, title bar included, overlaps another board or a section it
 * is not in, or it was added far outside its section. The neighbours that the placed, new, moved or
 * resized boards crowd are then pushed, as `resolveLayout` says. A section that is new or whose parent
 * or stored area changed, and whose drawn area overlaps another unit of its container, makes its
 * boards count as edited. Returns `page` itself when nothing moves. Neither input is mutated.
 */
export const layoutPage = (before, page, links = []) => {
  const origBoards = page.boards
  const paddedBefore = before ? { ...before, boards: before.boards.map(padBoard) } : before
  const paddedPageBoards = origBoards.map(padBoard)
  const prior = new Map((paddedBefore?.boards ?? []).map((board) => [board.name, board]))
  const sections = page.sections ?? []
  const tree = sectionTree(sections)
  const usable = (board) => finite(board.width) && finite(board.height)
  const laidOut = (board) => usable(board) && isPlaced(board)
  const order = unitOrder(paddedPageBoards, sections)
  const listed = createSpace(tree, paddedPageBoards.filter(laidOut))
  const moving = boardsToMove(listed, prior, paddedPageBoards, links, order)
  const priorBoards = [...prior.values()].filter((board) => laidOut(board) && !moving.has(board.name))
  const candidates =
    moving.size === 0
      ? paddedPageBoards
      : paddedPageBoards.map((board) => (moving.has(board.name) ? { ...board, x: undefined, y: undefined } : board))
  const space = moving.size === 0 ? listed : createSpace(tree, candidates.filter(laidOut))
  const sectionNow = new Map(paddedPageBoards.map((board) => [board.name, board.section]))
  const was = createSpace(
    tree,
    priorBoards.map((board) => ({ ...board, section: sectionNow.has(board.name) ? sectionNow.get(board.name) : board.section })),
  )
  const spotFor = (self) => {
    const old = was.get(self.name)
    space.remove(self.name)
    was.remove(self.name)
    const spot = placeInSpace(space, was, self)
    if (old) was.put(old)
    if (isPlaced(self)) space.put(self)
    return spot
  }
  const edited = new Set()
  const regrouped = new Set()
  const settled = new Set()
  const pinned = new Set()
  const isAnchored = (entry) => typeof entry?.variantOf === 'string' && isPlaced(prior.get(entry.variantOf) ?? {})
  const join = (board) => {
    const id = board.section
    if (!tree.known(id) || joinModeOf(tree.byId.get(id)) === null) return false
    const joiners = isPlaced(board)
      ? [board]
      : candidates.filter((other) => other.section === id && usable(other) && !isPlaced(other) && !edited.has(other.name))
    space.remove(board.name)
    const names = joinLayout(space, id, joiners, order, links)
    if (names === null) {
      if (isPlaced(board)) space.put(board)
      return false
    }
    for (const name of names) edited.add(name)
    settled.add(id)
    if (isAnchored(tree.byId.get(id))) for (const name of names) pinned.add(name)
    else for (const key of tree.chain(id)) if (sectionCrowds(space, key)) regrouped.add(key)
    return true
  }
  const joining = candidates.filter((board) => usable(board) && !isPlaced(board) && tree.known(board.section))
  for (const name of layoutNewSections(space, was, joining, links).keys()) edited.add(name)
  const pending = []
  for (const board of candidates) {
    if (!usable(board) || edited.has(board.name)) continue
    const old = prior.get(board.name)
    const added = !old || !isPlaced(old)
    if (!isPlaced(board)) {
      if (join(board)) continue
      const spot = spotFor(board)
      if (spot) {
        space.put({ ...board, ...spot })
        edited.add(board.name)
      } else pending.push(board)
      continue
    }
    const resized = !added && GEOMETRY.some((key) => old[key] !== board[key])
    if (!added && !resized && old.section === board.section) continue
    const stayed = changedSection(old, board)
    if (tree.known(board.section) && !isHandPlaced(board) && !stayed && (added || old.section !== board.section)) {
      const members = space.members(board.section).filter((other) => other.name !== board.name)
      const misplaced = (added && isOutlier(board, members)) || collides(space, board)
      if (misplaced && join(board)) continue
      const spot = misplaced ? spotFor(board) : null
      if (spot) {
        space.put({ ...board, ...spot })
        edited.add(board.name)
        continue
      }
    }
    if (added && !tree.known(board.section) && !isHandPlaced(board)) {
      space.remove(board.name)
      const units = space.units(null)
      const mine = drawnRect(board)
      const to = units.some((unit) => overlaps(mine, unit))
        ? resolveCollisions([...units, board], units.map((unit) => unit.name), GAP).get(board.name)
        : undefined
      space.put({ ...board, ...to })
      if (to) {
        edited.add(board.name)
        continue
      }
    }
    if (stayed && isAnchored(tree.byId.get(board.section))) continue
    if (collides(space, board)) edited.add(board.name)
    else if ((added || resized || stayed) && tree.known(board.section) && tree.chain(board.section).some((id) => sectionCrowds(space, id))) {
      edited.add(board.name)
      for (const id of tree.chain(board.section)) if (!stayed || id === board.section) regrouped.add(id)
    }
  }
  if (pending.length > 0) {
    const names = new Set(pending.map((board) => board.name))
    const linked = links.some(([from, to]) => from !== to && names.has(from) && names.has(to))
    const taken = [...space.all(), ...tree.children(null).flatMap((id) => space.area(id) ?? [])]
    const box = taken.length > 0 ? hull(taken) : null
    const flowed = linked ? arrange(pending, { x: box?.x ?? 0, y: box ? box.y + box.height + GAP : 0 }, { edges: links }) : null
    const spots = flowed ? pending.map((board) => flowed.get(board.name)) : placeAtEnd(taken, pending)
    pending.forEach((board, at) => {
      space.put({ ...board, ...spots[at] })
      edited.add(board.name)
    })
  }
  const priorSections = new Map((before?.sections ?? []).map((entry) => [entry.id, entry]))
  const areaEdited = new Set()
  for (const entry of sections) {
    const old = priorSections.get(entry.id)
    if (old && AREA_KEYS.every((key) => (old[key] ?? null) === (entry[key] ?? null))) continue
    areaEdited.add(entry.id)
    if (isAnchored(entry) || !sectionCrowds(space, entry.id)) continue
    for (const board of space.members(entry.id)) edited.add(board.name)
    regrouped.add(entry.id)
  }
  if (edited.size === 0) return page
  const laid = candidates.flatMap((board) => space.get(board.name) ?? [])
  const moves = resolveLayout(laid, sections, edited, priorBoards, regrouped, { settled, pinned })
  const final = new Map(laid.map((board) => [board.name, { ...board, ...moves.get(board.name) }]))
  const shifted = shiftAreas(sections, laid, [...final.values()], areaEdited)
  let changed = shifted !== sections
  const boards = origBoards.map((entry) => {
    const rawTo = final.get(entry.name)
    if (!rawTo) return entry
    const to = unpadBoard(rawTo, entry)
    if (to.x === entry.x && to.y === entry.y) return entry
    changed = true
    return { ...entry, x: to.x, y: to.y }
  })
  if (!changed) return page
  return shifted === sections ? { ...page, boards } : { ...page, sections: shifted, boards }
}

const apply = (boards, positions) =>
  boards.map((board) => {
    const at = positions.get(board.name)
    return at ? { ...board, ...at } : board
  })

const contentOrigin = (tree, boards) => {
  const space = createSpace(tree, boards.filter(isPlaced))
  const boxes = [
    ...space.boardsIn(null).map(drawnRect),
    ...tree.children(null).flatMap((id) => space.area(id) ?? []),
  ]
  if (boxes.length === 0) return null
  const box = hull(boxes)
  return { x: box.x, y: box.y }
}

/**
 * `entry` with an area over the names of the first row of its clusters, or as it is without names. The canvas draws a
 * section around its area and its boards, so an area of this height keeps the names in and follows boards that leave.
 */
const withNameArea = (entry, boards, { clusters, gaps }) => {
  if (gaps.name === 0 || !isNamed(clusters.get(entry.id))) return entry
  const own = hull(boards.filter((board) => board.section === entry.id).map(drawnRect))
  return { ...entry, x: own.x - SECTION_PAD, y: own.y - gaps.name - SECTION_PAD, width: SECTION_PAD * 2, height: gaps.name + SECTION_PAD }
}

/**
 * Recomputes the positions of a page, or of one section and everything in it, from structure alone:
 * section nesting, board order, the layout of each section and the links between boards. The boards of a
 * section without a layout, and the boards in no section, are grouped by `clustersOf`. Stored
 * section areas in the scope are dropped so each section fits its boards, and the room for the names of its
 * clusters. The top left of the scope
 * stays where it is. With `section`, neighbours that the new size crowds are pushed away. Returns
 * `{ boards, sections }`, or `null` for an unknown section. Throws for a section whose parent chain is
 * a cycle. The inputs are not mutated.
 */
export const arrangeContent = (origBoards, sections, { edges = [], section = null } = {}) => {
  const origByName = new Map(origBoards.map((board) => [board.name, board]))
  const boards = origBoards.map(padBoard)
  const tree = sectionTree(sections)
  if (section !== null && !tree.known(section)) return null
  if (section !== null && tree.parentOf.get(tree.chain(section).at(-1)) !== null) {
    throw new Error(`section ${section} is in a parent cycle`)
  }
  const context = clustering(tree, boards, contextOf(tree, boards, edges))
  const inScope = new Set()
  if (section === null) for (const entry of sections) inScope.add(entry.id)
  else {
    const queue = [section]
    for (const id of queue) {
      if (inScope.has(id)) continue
      inScope.add(id)
      queue.push(...tree.children(id))
    }
  }
  const nextSections = sections.map((entry) => {
    if (!inScope.has(entry.id) || !storedArea(entry)) return entry
    const { x: _x, y: _y, width: _width, height: _height, ...rest } = entry
    return rest
  })

  const roomy = (placed) => nextSections.map((entry) => (inScope.has(entry.id) ? withNameArea(entry, placed, context) : entry))
  let positions
  if (section === null) {
    const block = blockOfPage(tree, context)
    if (!block) return { boards: origBoards, sections: nextSections }
    const origin = contentOrigin(tree, boards) ?? { x: 0, y: -TITLE_BAR }
    const placed = apply(boards, block.positions)
    const now = contentOrigin(sectionTree(roomy(placed)), placed)
    positions = shift(block.positions, origin.x - now.x, origin.y - now.y)
  } else {
    const block = blockOfSection(tree, section, context)
    if (!block) return { boards, sections: nextSections }
    const current = createSpace(tree, boards.filter(isPlaced)).area(section) ?? { x: 0, y: 0 }
    positions = shift(block.positions, current.x, current.y)
  }
  let next = apply(boards, positions).map((board) => {
    if (!positions.has(board.name) || !isHandPlaced(board)) return board
    const { placed: _placed, ...rest } = board
    return rest
  })
  const named = roomy(next)
  if (section === null) {
    return { boards: next.map((board) => unpadBoard(board, origByName.get(board.name))), sections: named }
  }
  const placed = next.filter(isPlaced)
  const moves = resolveLayout(placed, named, positions.keys(), boards.filter(isPlaced), new Set(tree.chain(section)))
  next = next.map((board) => (moves.has(board.name) ? { ...board, ...moves.get(board.name) } : board))
  return {
    boards: next.map((board) => unpadBoard(board, origByName.get(board.name))),
    sections: shiftAreas(named, placed, next.filter(isPlaced)),
  }
}
