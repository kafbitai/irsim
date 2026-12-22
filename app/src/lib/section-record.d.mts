type RecordedPage = Record<string, [string | null, number, number]>
export function sectionRecordFile(root: string, designDir: string, override?: string): string | null
export function readSectionRecord(file: string | null, designDir: string): Record<string, RecordedPage>
type PlacedEntry = { name: string; x?: unknown; y?: unknown; section?: unknown }
export function committedPlaces(designDir: string): (pageId: string, board: PlacedEntry) => boolean
export function committedBefore<C extends { pages: { id: string; boards: PlacedEntry[] }[] }>(designDir: string, previous: C, next: C): C
export function recordedSection(page: RecordedPage | undefined, pageId: string, board: PlacedEntry, isCommitted: (pageId: string, board: PlacedEntry) => boolean): unknown
export function writeSectionRecord(file: string | null, designDir: string, canvas: { pages: { id: string; boards: object[] }[] }): void
