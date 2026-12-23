/** Runs the saves, arranges and undos of one page one after another. A task that throws does not stop the next one. */
export function createSaveQueue() {
  let last: Promise<unknown> = Promise.resolve()
  const running = new Set<unknown>()

  const add = <T>(task: () => Promise<T>): Promise<T> => {
    const run = last.then(task)
    last = run.catch(() => undefined)
    return run
  }

  return {
    add,
    /** `add`, or `null` while an earlier task with the same `key` waits or runs: that one gives the answer. */
    addOnce: <T>(key: unknown, task: () => Promise<T>): Promise<T> | null => {
      if (running.has(key)) return null
      running.add(key)
      return add(task).finally(() => running.delete(key))
    },
  }
}
