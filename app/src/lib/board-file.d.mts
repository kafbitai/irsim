export const BOARD_SUFFIX: '.html'
export const LEGACY_SUFFIX: '.dc.html'
export function isSafeRelativePath(path: string): boolean
export function textOfFile(value: string | Uint8Array): string
export function boardNameOf(value: string): string
export function isBoardSource(source: string): boolean
export function currentFormOf(source: string): string
export function legacyFormOf(source: string): string
export function hasLegacyForm(source: string): boolean
export function keepsScriptTag(source: string): boolean
export function importsOf(source: string): string[]
export function boardFileNameIn(files: ReadonlyMap<string, string | Uint8Array>, name: string): string | null
export function listBoardsIn(files: ReadonlyMap<string, string | Uint8Array>): { name: string; file: string; legacy: boolean }[]
export function boardFileName(dir: string, name: string): string | null
export function listBoards(dir: string): { name: string; file: string; legacy: boolean }[]
