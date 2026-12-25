import { randomBytes } from 'node:crypto'

/**
 * What a board may reach on the server. A board runs in an origin of its own, which the browser sends as
 * `Origin: null`, so the API can tell a board from the canvas, the CLI and the plugins.
 */

/** Gives a board its own origin when it is opened without the canvas too: in a tab, for a check or a thumbnail. */
export const BOARD_POLICY =
  'sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads'

const hostOf = (address: string | null): string | null => {
  try {
    return address === null ? null : new URL(address).host
  } catch {
    return null
  }
}

/** A secret of this server process that only a frame document holds. Another website cannot read that document. */
export const boardKey = (): string => {
  const holder = globalThis as unknown as { __irsimBoardKey?: string }
  holder.__irsimBoardKey ??= randomBytes(16).toString('hex')
  return holder.__irsimBoardKey
}

/**
 * Headers for a file of `shared/`. A board may read it. A sandboxed frame on another website has the same
 * origin `null`, so a module needs the referrer of a board of this server, and a `fetch` or a font, which
 * has no referrer, needs the key.
 */
export const sharedHeaders = (request: Request): Record<string, string> => {
  const headers = { Vary: 'Origin, Referer', 'Content-Security-Policy': BOARD_POLICY }
  if (request.headers.get('origin') !== 'null') return headers
  const keyed = new URL(request.url).searchParams.get('key') === boardKey()
  const from = hostOf(request.headers.get('referer'))
  const hosts = [
    request.headers.get('host') ?? new URL(request.url).host,
    request.headers.get('x-forwarded-host'),
  ]
  return keyed || (from !== null && hosts.includes(from)) ? { ...headers, 'Access-Control-Allow-Origin': 'null' } : headers
}

/**
 * Whether a request to the API comes from a board or from another website. The canvas is `same-origin`,
 * and the CLI and the plugins send neither header. A link to an address of the API and a picture still
 * work, because the page that asks cannot read them.
 */
export const fromOutside = (method: string, headers: Headers): boolean => {
  const outside = headers.get('origin') === 'null' || headers.get('sec-fetch-site') === 'cross-site'
  if (!outside) return false
  const shows = headers.get('sec-fetch-mode') === 'navigate' || headers.get('sec-fetch-dest') === 'image'
  return !(method === 'GET' && shows)
}
