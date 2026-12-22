import { findOverlaps, GAP, near, placeAtEnd, resolveCollisions, TITLE_BAR } from './board-placement.mjs'

/** The margin the canvas draws around the boards of a section. */
export const SECTION_PAD = 64
const AUTO_COLUMNS = 4
const ASPECT = 1.6
const MAX_LINKS_PER_ITEM = 2
const BOARD_LINK = /(?:^|\/)([A-Za-z][A-Za-z0-9]*)(?:\.dc)?\.html$/
const OTHER_ORIGIN = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i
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

export const drawnRect = (board) => ({
  x: board.x,
  y: board.y - TITLE_BAR,
  width: board.width,
  height: board.height + TITLE_BAR,
})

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
  entry && finite(entry.x) && finite(entry.y) && finite(entry.width) && finite(entry.height)
    ? { x: entry.x, y: entry.y, width: entry.width, height: entry.height }
    : null

/** The parent links of `sections`. A parent that is not in the list counts as none, and a cycle ends the chain. */
export const sectionTree = (sections) => {
  const byId = new Map(sections.map((entry) => [entry.id, entry]))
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
 * hand-placed.
 */
export const resolveLayout = (boards, sections, edited, before = boards, regrouped = new Set()) => {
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
      const loose = isHandPlaced(board) ? other : board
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
    const path = (match[1] ?? match[2] ?? '').trim().split(/[?#]/)[0]
    if (OTHER_ORIGIN.test(path)) continue
    const board = BOARD_LINK.exec(path)?.[1]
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
const layered = (items, edges, origin, gap, out) => {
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
  const limit = Math.max(x - gap - origin.x, wrapWidthOf(rest, gap))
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
  if (mode === 'flow') return layered(items, edges, origin, gap, out)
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
  const mode = entry.layout?.mode === 'free' ? 'row' : (entry.layout?.mode ?? (entry.variantOf ? 'row' : undefined))
  const inner = blockOfItems(items, context, {
    mode,
    gap: entry.layout?.gap,
    columns: entry.layout?.columns,
  })
  return {
    width: inner.width + SECTION_PAD * 2,
    height: inner.height - inner.top + SECTION_PAD * 2,
    positions: new Map(
      [...inner.positions].map(([name, at]) => [name, { x: at.x + SECTION_PAD, y: at.y - inner.top + SECTION_PAD }]),
    ),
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
  const spots = arrange(items, { x: 0, y: 0 }, { ...options, edges })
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

const GEOMETRY = ['x', 'y', 'width', 'height']
const AREA_KEYS = ['parent', ...GEOMETRY]

/**
 * The page that `page` becomes after the layout rules ran on what changed since `before`, the one
 * path `irsim build`, disk sync and the canvas read path share. Boards without x and y are placed:
 * a section without boards is laid out as a block, a board joining a section with boards goes beside
 * them, and a board without a section goes below the page. `links` are board name pairs. A board with
 * x and y keeps them unless its drawn rect, title bar included, overlaps another board or a section it
 * is not in, or it was added far outside its section. The neighbours that the placed, new, moved or
 * resized boards crowd are then pushed, as `resolveLayout` says. A section that is new or whose parent
 * or stored area changed, and whose drawn area overlaps another unit of its container, makes its
 * boards count as edited. Returns `page` itself when nothing moves. Neither input is mutated.
 */
export const layoutPage = (before, page, links = []) => {
  const prior = new Map((before?.boards ?? []).map((board) => [board.name, board]))
  const sections = page.sections ?? []
  const tree = sectionTree(sections)
  const usable = (board) => finite(board.width) && finite(board.height)
  const laidOut = (board) => usable(board) && isPlaced(board)
  const priorBoards = [...prior.values()].filter(laidOut)
  const space = createSpace(tree, page.boards.filter(laidOut))
  const sectionNow = new Map(page.boards.map((board) => [board.name, board.section]))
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
  const joining = page.boards.filter((board) => usable(board) && !isPlaced(board) && tree.known(board.section))
  for (const name of layoutNewSections(space, was, joining, links).keys()) edited.add(name)
  const pending = []
  for (const board of page.boards) {
    if (!usable(board) || edited.has(board.name)) continue
    const old = prior.get(board.name)
    const added = !old || !isPlaced(old)
    if (!isPlaced(board)) {
      const spot = spotFor(board)
      if (spot) {
        space.put({ ...board, ...spot })
        edited.add(board.name)
      } else pending.push(board)
      continue
    }
    const resized = !added && GEOMETRY.some((key) => old[key] !== board[key])
    if (!added && !resized && old.section === board.section) continue
    if (tree.known(board.section) && !isHandPlaced(board) && (added || old.section !== board.section)) {
      const members = space.members(board.section).filter((other) => other.name !== board.name)
      const spot = (added && isOutlier(board, members)) || collides(space, board) ? spotFor(board) : null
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
    if (collides(space, board)) edited.add(board.name)
    else if ((added || resized) && tree.known(board.section) && tree.chain(board.section).some((id) => sectionCrowds(space, id))) {
      edited.add(board.name)
      for (const id of tree.chain(board.section)) regrouped.add(id)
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
    if (!sectionCrowds(space, entry.id)) continue
    for (const board of space.members(entry.id)) edited.add(board.name)
    regrouped.add(entry.id)
  }
  if (edited.size === 0) return page
  const laid = page.boards.flatMap((board) => space.get(board.name) ?? [])
  const moves = resolveLayout(laid, sections, edited, priorBoards, regrouped)
  const final = new Map(laid.map((board) => [board.name, { ...board, ...moves.get(board.name) }]))
  const shifted = shiftAreas(sections, laid, [...final.values()], areaEdited)
  let changed = shifted !== sections
  const boards = page.boards.map((entry) => {
    const to = final.get(entry.name)
    if (!to || (to.x === entry.x && to.y === entry.y)) return entry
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
 * Recomputes the positions of a page, or of one section and everything in it, from structure alone:
 * section nesting, board order, the layout of each section and the links between boards. Stored
 * section areas in the scope are dropped so each section fits its boards. The top left of the scope
 * stays where it is. With `section`, neighbours that the new size crowds are pushed away. Returns
 * `{ boards, sections }`, or `null` for an unknown section. Throws for a section whose parent chain is
 * a cycle. The inputs are not mutated.
 */
export const arrangeContent = (boards, sections, { edges = [], section = null } = {}) => {
  const tree = sectionTree(sections)
  if (section !== null && !tree.known(section)) return null
  if (section !== null && tree.parentOf.get(tree.chain(section).at(-1)) !== null) {
    throw new Error(`section ${section} is in a parent cycle`)
  }
  const context = contextOf(tree, boards, edges)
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

  let positions
  if (section === null) {
    const items = [
      ...tree.children(null).flatMap((id) => {
        const block = blockOfSection(tree, id, context)
        return block ? [{ name: `section:${id}`, width: block.width, height: block.height, block }] : []
      }),
      ...(context.boardsOf.get(null) ?? []).map((board) => ({
        name: `board:${board.name}`,
        width: board.width,
        height: board.height,
        board,
      })),
    ]
    if (items.length === 0) return { boards, sections: nextSections }
    const block = blockOfItems(items, context, { mode: edges.length > 0 ? undefined : 'wrap' })
    const origin = contentOrigin(tree, boards) ?? { x: 0, y: -TITLE_BAR }
    const now = contentOrigin(sectionTree(nextSections), apply(boards, block.positions))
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
  if (section !== null) {
    const placed = next.filter(isPlaced)
    const moves = resolveLayout(placed, nextSections, positions.keys(), boards.filter(isPlaced), new Set(tree.chain(section)))
    next = next.map((board) => (moves.has(board.name) ? { ...board, ...moves.get(board.name) } : board))
  }
  return { boards: next, sections: nextSections }
}
