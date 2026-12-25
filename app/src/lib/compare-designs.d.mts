/** The files of one design version, by path relative to the design folder: `Home.html`, `canvas.json`, `shared/a.css`. */
export type DesignFiles = ReadonlyMap<string, string | Uint8Array>

/**
 * Why a board changed. `source`: its own file. `import`: a board it imports, directly or through
 * another one, or the board file this frame renders. `shared`: a file of `shared/`,
 * with `own` when it is no CSS or script and the file of the board itself names it. `board`: the
 * frame renders another board file. `frame`: its width, height or device. `variant`: its base or label.
 */
export type BoardChange =
  | { kind: 'source' | 'title' | 'props' | 'board' | 'frame' | 'variant' }
  | { kind: 'import'; name: string }
  | { kind: 'shared'; path: string; own?: true }

export type ComparedBoard = {
  name: string
  title: string
  /** The page id, or null for a board file that `canvas.json` does not list. */
  page: string | null
  /** The base board, when this board is a variant. */
  variantOf?: string
  variantLabel?: string
}

export type DesignComparison =
  | { status: 'no-baseline' }
  | {
      status: 'compared'
      added: ComparedBoard[]
      removed: ComparedBoard[]
      changed: { before: ComparedBoard; after: ComparedBoard; changes: BoardChange[] }[]
      /** `changes` is empty when only the name changed. */
      renamed: { before: ComparedBoard; after: ComparedBoard; changes: BoardChange[] }[]
      unchanged: ComparedBoard[]
      /** Every added, changed or removed file of `shared/`, also one that no board is known to use. */
      sharedFiles: string[]
    }

export function stableJson(value: unknown): string
export function compareDesigns(beforeFiles: DesignFiles | null, afterFiles: DesignFiles): DesignComparison
