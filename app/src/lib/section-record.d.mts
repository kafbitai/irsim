type RecordedPage = Record<string, [string | null, number, number]>
export function sectionRecordFile(root: string, designDir: string, override?: string): string | null
export function readSectionRecord(file: string | null, designDir: string): Record<string, RecordedPage>
export function recordedSection(page: RecordedPage | undefined, board: { name: string; x?: unknown; y?: unknown; section?: unknown }): unknown
export function writeSectionRecord(file: string | null, designDir: string, canvas: { pages: { id: string; boards: object[] }[] }): void
