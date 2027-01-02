export type Problem = {
  severity: 'error' | 'warning' | 'note'
  file: string
  path: string
  rule: string
  message: string
  fix: string
  source?: string
  boards?: string[]
}
export function lintDesignFromFiles(
  files: ReadonlyMap<string, string | Uint8Array>,
  options?: { boardLanguage?: string | null },
): { ok: boolean; problems: Problem[] }
export function lintDesign(designDir: string): { ok: boolean; problems: Problem[] }
export function readBoardMeta(source: string): { title: string; width: number; height: number }
