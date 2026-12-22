export type LayoutMode = 'wrap' | 'grid' | 'free' | 'row' | 'column' | 'flow'
export type SectionColor = 'gray' | 'blue' | 'green' | 'amber' | 'purple' | 'red'
export type SectionProblem = { key: string; rule: string; message: string; fix: string }

export const MAX_SECTION_DEPTH: number
export const LAYOUT_MODES: readonly LayoutMode[]
export const SECTION_COLORS: readonly SectionColor[]
export function colorProblem(section: { id: string; color?: unknown }): SectionProblem | null
export function areaProblem(section: {
  id: string
  x?: unknown
  y?: unknown
  width?: unknown
  height?: unknown
}): SectionProblem | null
export function usableSection<T extends { id: string }>(section: T): T
export function layoutProblems(section: { id: string; layout?: unknown }): SectionProblem[]
export function parentProblem(
  section: { id: string; parent?: unknown },
  byId: ReadonlyMap<string, { parent?: unknown }>,
): SectionProblem | null
