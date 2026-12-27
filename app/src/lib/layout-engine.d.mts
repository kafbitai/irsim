import type { Cluster } from './clusters.mjs'

export type Rect = { x: number; y: number; width: number; height: number }
export type Point = { x: number; y: number }
export type EngineBoard = { name: string; width: number; height: number; x?: number; y?: number; section?: unknown; cluster?: unknown; board?: unknown }
export type EngineSection = {
  id: string
  parent?: string | null
  x?: unknown
  y?: unknown
  width?: unknown
  height?: unknown
  variantOf?: unknown
  layout?: { mode?: string; gap?: number; columns?: number } | null
}
export type ArrangeMode = 'row' | 'column' | 'wrap' | 'grid' | 'flow'
export type ArrangeOptions = {
  mode?: ArrangeMode | undefined
  gap?: number | undefined
  columns?: number | undefined
  width?: number | undefined
  edges?: [string, string][] | undefined
}
export type SectionTree = {
  byId: Map<string, EngineSection>
  parentOf: Map<string, string | null>
  chain: (id: string | null) => string[]
  known: (id: unknown) => id is string
  children: (id: string | null) => string[]
}
export type Unit = Rect & { name: string; section: string | null }
export type Space<B extends EngineBoard = EngineBoard> = {
  tree: SectionTree
  put: (board: B) => void
  remove: (name: string) => void
  get: (name: string) => B | undefined
  all: () => B[]
  boardsIn: (id: string | null) => B[]
  members: (id: string) => B[]
  area: (id: string) => Rect | null
  units: (container: string | null) => Unit[]
  membersOf: (unit: Unit) => B[]
}

export const SECTION_PAD: number
export function isPlaced(board: object): boolean
export function isHandPlaced(board: object): boolean
export function hull(rects: Rect[]): Rect
export function drawnRect(board: Rect): Rect
export function overlaps(a: Rect, b: Rect): boolean
export function close(a: Rect, b: Rect): boolean
export function storedArea(entry: object | undefined): Rect | null
export function sectionTree(sections: EngineSection[]): SectionTree
export function createSpace<B extends EngineBoard & Rect>(tree: SectionTree, boards: B[]): Space<B>
export function resolveLayout(
  boards: (EngineBoard & Rect)[],
  sections: EngineSection[],
  edited: Iterable<string>,
  before?: (EngineBoard & Rect)[],
  regrouped?: ReadonlySet<string>,
  options?: { settled?: ReadonlySet<string | null>; pinned?: ReadonlySet<string> },
): Map<string, Point>
export function linksIn(source: string): string[]
export function arrange(items: { name: string; width: number; height: number }[], origin: Point, options?: ArrangeOptions): Map<string, Point>
export function arrangeAround(
  items: { name: string; width: number; height: number }[],
  origin: Point,
  options: ArrangeOptions,
  fixed: Rect[],
): Map<string, Point>
export function placeInSpace<B extends EngineBoard & Rect>(space: Space<B>, was: Space<B>, self: B): Point | null
export function shiftAreas<S extends EngineSection>(
  sections: S[],
  before: (EngineBoard & Rect)[],
  after: (EngineBoard & Rect)[],
  skip?: ReadonlySet<string>,
): S[]
export function needsLinks(before: EnginePage | undefined, page: EnginePage): boolean
type EnginePage = { sections?: unknown[]; boards: { name: string }[] }
export function layoutPage<P extends EnginePage>(before: EnginePage | undefined, page: P, links?: [string, string][]): P
export function clustersOfPage<B extends EngineBoard>(boards: B[], sections: EngineSection[]): Map<string | null, Cluster<B>[]>
export function arrangeContent<B extends EngineBoard, S extends EngineSection>(
  boards: B[],
  sections: S[],
  options?: { edges?: [string, string][]; section?: string | null },
): { boards: B[]; sections: S[] } | null
