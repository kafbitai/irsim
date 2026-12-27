import { deviceBodyOf, drawnBoardRect } from '../lib/device-frame'
import { GAP } from '../lib/board-placement.mjs'
import { clustersOfPage } from '../lib/layout-engine.mjs'
import { boundsOf, intersects, MIN_SCALE, NAME_HEIGHT, type PlacedBoard, type Rect, TITLE_BAR } from './geometry'
import type { CanvasSection, ManifestBoard } from './types'

/** The screen pixels a cluster name takes above its boards, or above their names. */
export const CLUSTER_NAME_ROOM = 24
/** At this height a cluster name fits at every scale. */
const MAX_CLUSTER_ROOM = CLUSTER_NAME_ROOM / MIN_SCALE
/** At the scale where this is as high as both names, a board name fits between two rows of a cluster. */
export const BOTH_NAMES_ROOM = (GAP * (NAME_HEIGHT + CLUSTER_NAME_ROOM)) / NAME_HEIGHT
/** An arrange leaves at least this between two clusters, and less between two boards of one. */
const APART = 240

export type ClusterGroup = { key: string; name: string; section: string | null; boards: string[] }
export type NamedCluster = ClusterGroup & {
  bounds: Rect
  /** The height of the device body above the first boards, in world units. */
  body: number
  /** The free height above the cluster, in world units. */
  room: number
  /** From the start of the cluster to the next board or cluster name beside its name, in world units. */
  reach: number
}

/** The clusters an arrange makes in each section, and outside the sections, that has more than one. */
export function clusterGroups(
  boards: Pick<ManifestBoard, 'name' | 'board' | 'cluster' | 'width' | 'height'>[],
  sectionOf: Record<string, string>,
  sections: CanvasSection[],
): ClusterGroup[] {
  const members = boards.map(({ name, board, cluster, width, height }) => ({
    name,
    width,
    height,
    ...(board === undefined ? {} : { board }),
    ...(cluster === undefined ? {} : { cluster }),
    ...(sectionOf[name] === undefined ? {} : { section: sectionOf[name] }),
  }))
  return [...clustersOfPage(members, sections)].flatMap(([section, found]) =>
    found.length < 2
      ? []
      : found.map((cluster) => ({
          key: `${section ?? ''}/${cluster.name}`,
          name: cluster.name,
          section,
          boards: cluster.boards.map((board) => board.name),
        })),
  )
}

const bodyAbove = ({ device, width, height, turn }: PlacedBoard) =>
  deviceBodyOf(device, width, height, turn)?.titleOffset ?? 0

const clusterRect = (board: PlacedBoard): Rect => {
  const rect = drawnBoardRect({ ...board, device: board.deviceFlag ?? board.device }, TITLE_BAR)
  // Exclude the title bar added by drawnBoardRect so bounds remain board+body relative to board.y
  return { x: rect.x, y: rect.y + TITLE_BAR, width: rect.width, height: rect.height - TITLE_BAR }
}

const besideX = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width

/** Whether the ranges leave no empty band as wide as the gap between two clusters. */
const isUnbroken = (ranges: [number, number][]) => {
  let end = Infinity
  return [...ranges]
    .sort((a, b) => a[0] - b[0])
    .every(([from, to]) => {
      const isNear = from - end < APART
      end = end === Infinity ? to : Math.max(end, to)
      return isNear
    })
}

const isTogether = (boards: Rect[]) =>
  isUnbroken(boards.map(({ x, width }) => [x, x + width])) && isUnbroken(boards.map(({ y, height }) => [y, y + height]))

/**
 * The clusters whose boards stand together and apart from the other boards of their section, as an arrange leaves them,
 * with the place of each name. `rooms`, from `nameRooms`, is the free height above each board. `under` has that height
 * for the boards that share it with a cluster name.
 */
export function placeClusters(
  groups: ClusterGroup[],
  boards: PlacedBoard[],
  rooms: ReadonlyMap<string, number>,
  sectionBounds: ReadonlyMap<string, Rect> = new Map(),
): { clusters: NamedCluster[]; under: Map<string, number> } {
  const byName = new Map(boards.map((board) => [board.name, board]))
  const under = new Map<string, number>()
  const standing = groups.flatMap((group) => {
    const own = group.boards.flatMap((name) => byName.get(name) ?? [])
    const ownRects = own.map(clusterRect)
    const bounds = boundsOf(ownRects)
    if (!bounds || !isTogether(ownRects)) return []
    const names = new Set(group.boards)
    const crowded = boards.some(
      (board) =>
        !names.has(board.name) &&
        intersects(bounds, clusterRect(board), (board.section ?? null) === group.section ? APART : 0),
    )
    if (crowded) return []
    const top = own.filter((board) => !own.some((other) => other.y < board.y && besideX(other, board)))
    const room = Math.max(0, Math.min(MAX_CLUSTER_ROOM, ...top.map((board) => (rooms.get(board.name) ?? 0) - (board.y - bounds.y))))
    for (const board of top) under.set(board.name, room + board.y - bounds.y)
    const body = bounds.y - Math.min(...top.map((board) => board.y - bodyAbove(board)))
    return [{ ...group, bounds, body, room }]
  })
  const clusters = standing.map((cluster) => {
    const { x, y } = cluster.bounds
    const strip = { x, y: y - cluster.room, width: Infinity, height: cluster.room }
    const section = cluster.section !== null ? sectionBounds.get(cluster.section) : undefined
    const next = [
      ...boards.filter((board) => board.x > x && intersects(strip, clusterRect(board))).map(clusterRect),
      ...standing.flatMap(({ bounds }) => (bounds.x > x && Math.abs(bounds.y - y) < Math.max(cluster.room, 1) ? [bounds] : [])),
    ]
    const edge = section ? section.x + section.width : Infinity
    return { ...cluster, reach: Math.min(edge, ...next.map((rect) => rect.x)) - x }
  })
  return { clusters, under }
}
