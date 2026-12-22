export type LayoutMode = 'wrap' | 'grid' | 'free' | 'row' | 'column' | 'flow'
export type SectionProblem = { key: string; rule: string; message: string; fix: string }

export const MAX_SECTION_DEPTH: number
export const LAYOUT_MODES: readonly LayoutMode[]
export function layoutProblems(section: { id: string; layout?: unknown }): SectionProblem[]
export function parentProblem(
  section: { id: string; parent?: unknown },
  byId: ReadonlyMap<string, { parent?: unknown }>,
): SectionProblem | null
