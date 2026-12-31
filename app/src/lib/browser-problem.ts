import { findBrowser } from './browser-path'

export type BrowserProblem = { kind: 'missing' } | { kind: 'override'; path: string }

/**
 * Why this server has no browser to render with, or null. `bundled` covers the Chromium that
 * Playwright launches when `findBrowser` finds none. `failed` is the browser error the thumbnail
 * queue caches until irsim serve restarts.
 */
export const browserProblem = ({
  env = process.env,
  bundled,
  failed,
}: {
  env?: NodeJS.ProcessEnv | undefined
  bundled: () => boolean
  failed?: string | undefined
}): BrowserProblem | null => {
  const chosen = env.IRSIM_BROWSER
  const found = findBrowser(env) !== undefined || (!chosen && bundled())
  if (found && !failed) return null
  return chosen ? { kind: 'override', path: chosen } : { kind: 'missing' }
}
