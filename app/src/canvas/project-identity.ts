import { projectUrl } from './project'

let currentRoot: string | null = null
let fetching = false
const listeners = new Set<() => void>()

export const getProjectRoot = (): string | null => currentRoot

export const setProjectRoot = (root: string | null): void => {
  const normalized = typeof root === 'string' && root.trim() !== '' ? root.trim() : null
  if (!normalized || normalized === currentRoot) return
  currentRoot = normalized
  for (const listener of listeners) listener()
}

export const subscribeProjectRoot = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Fetches the health operation once to learn the server's stable project root identity. */
export const ensureProjectRoot = async (fetcher: typeof fetch = fetch): Promise<string | null> => {
  if (currentRoot) return currentRoot
  if (fetching) return currentRoot
  fetching = true
  try {
    const response = await fetcher(projectUrl('health'), {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return currentRoot
    const body = (await response.json().catch(() => null)) as { root?: unknown } | null
    if (typeof body?.root === 'string') setProjectRoot(body.root)
  } catch {
    // Offline at startup or transient error; next probe will retry.
  } finally {
    fetching = false
  }
  return currentRoot
}
