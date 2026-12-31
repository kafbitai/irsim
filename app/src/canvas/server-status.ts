import { projectUrl } from './project'
import { setProjectRoot } from './project-identity'

export const probeServerHealth = async (fetcher: typeof fetch = fetch): Promise<boolean> => {
  try {
    const response = await fetcher(projectUrl('health'), {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return false
    const body = (await response.json().catch(() => null)) as { root?: unknown } | null
    if (typeof body?.root === 'string') setProjectRoot(body.root)
    return true
  } catch {
    return false
  }
}

/** A server that sends no revision on a new connection does not hold the page back longer than this. */
const REVISION_WAIT_MS = 3000

/**
 * Whether the irsim server answers. A dropped events connection asks the health route, and only a
 * failure there counts. After that the page counts as offline until the events connection is open
 * again and every `load` that its revision started has ended, so nothing is saved over a page that
 * changed in between.
 */
export function createServerConnection(probe: () => Promise<boolean>) {
  const listeners = new Set<() => void>()
  let down = false
  let probing = false
  let opened = 0
  let loads = 0
  let waiting = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const set = (next: boolean) => {
    if (down === next) return
    down = next
    for (const listener of listeners) listener()
  }
  const settle = () => {
    if (!waiting || loads > 0) return
    waiting = false
    set(false)
  }
  const ready = () => {
    clearTimeout(timer)
    if (!down) return
    waiting = true
    settle()
  }

  return {
    isDown: () => down,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** The events connection dropped or went silent. */
    dropped: () => {
      waiting = false
      clearTimeout(timer)
      if (probing) return
      probing = true
      const before = opened
      void probe().then((ok) => {
        probing = false
        if (!ok && opened === before) set(true)
      })
    },
    opened: () => {
      opened += 1
      clearTimeout(timer)
      if (down) timer = setTimeout(ready, REVISION_WAIT_MS)
    },
    /** Runs after the handlers of the revision, which start the loads of what changed. */
    revision: ready,
    load: (work: Promise<unknown>) => {
      loads += 1
      void work.finally(() => {
        loads -= 1
        settle()
      })
    },
  }
}

export const serverConnection = createServerConnection(() => probeServerHealth())

export const visibleQueuedThumbs = (queued: number, serverDown: boolean): number =>
  serverDown ? 0 : queued
