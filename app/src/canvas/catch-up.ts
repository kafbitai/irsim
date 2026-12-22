/**
 * Compares the revision of the loaded data with the one a new events connection sends, and calls `refetch`
 * when they differ. `connected` returns whether it did. Before the first load ends it waits for that load.
 */
export function createCatchUp(refetch: () => void) {
  let shown: string | null | undefined
  let awaited: string | null = null
  return {
    /** The data of `revision` arrived, or `null` when the request failed. */
    loaded(revision: string | null): void {
      shown = revision
      const missed = awaited !== null && awaited !== revision
      awaited = null
      if (missed) refetch()
    },
    connected(revision: string): boolean {
      if (shown === undefined) {
        awaited = revision
        return false
      }
      if (shown === revision) return false
      refetch()
      return true
    },
  }
}
