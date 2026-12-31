export type Seen = { url: string } & (
  | { status: 'loaded' | 'stale' | 'pending' }
  // The image did not load and the server has not said why yet. `reason` is the one before it.
  | { status: 'checking'; reason?: string | undefined }
  | { status: 'failed'; reason: string }
)

export const THUMB_ICON_PX = 14
export const THUMB_ICON_MAX_FRACTION = 0.5

const formatCssNumber = (value: number): string =>
  value.toFixed(4).replace(/(?:\.0+|(\.\d*?[1-9])0+)$/, '$1')

/**
 * Computes scale-safe inline `width` and `height` for thumbnail placeholder icons
 * (`LoaderCircle` / `TriangleAlert`) rendered inside `ScreenSized`.
 * Keeps the normal `14px` screen size at regular zoom levels while clamping to
 * `50%` of the frame's smaller dimension so icons never overflow or clip at low zoom.
 */
export const thumbIconStyle = (
  width: number,
  height: number,
): { width: string; height: string } => {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 0
  const maxScreenSize = Math.min(safeWidth, safeHeight) * THUMB_ICON_MAX_FRACTION
  const size = `min(${THUMB_ICON_PX}px, calc(var(--k, 1) * ${formatCssNumber(maxScreenSize)}px))`
  return { width: size, height: size }
}

export const thumbUrl = (src: string, rev: number, generation: number, attempt: number): string =>
  rev || generation || attempt ? `${src}&r=${rev}.${generation}.${attempt}` : src

/** `opens` counts the openings of the event stream that the frame has seen. */
export type Retry = { opens: number; generation: number }

// A `thumb` event may be lost before the stream opens. A loaded picture is not downloaded again.
export const retryOnOpen = (retry: Retry, opens: number, seen: Seen | null): Retry => {
  if (opens === retry.opens) return retry
  const unsettled = seen !== null && seen.status !== 'loaded'
  return { opens, generation: unsettled ? retry.generation + 1 : retry.generation }
}

export const checkingSeen = (prev: Seen | null, url: string): Seen => ({
  url,
  status: 'checking',
  reason: prev?.status === 'failed' || prev?.status === 'checking' ? prev.reason : undefined,
})

/** What the frame draws: the answer for `url`, and until it arrives the answer for the URL before it. */
export const thumbView = (
  seen: Seen | null,
  url: string,
): { requested: boolean; picture: 'loaded' | 'stale' | null; reason: string | null; waiting: boolean } => {
  const status = seen?.status
  const picture = status === 'loaded' || status === 'stale' ? status : null
  return {
    requested: seen?.url !== url || status === 'loaded' || status === 'stale',
    picture,
    reason: seen?.status === 'failed' || seen?.status === 'checking' ? (seen.reason ?? null) : null,
    waiting: status === 'pending' || status === 'stale',
  }
}

export const readThumbError = async (
  response: Response,
): Promise<
  { status: 'pending' } | { status: 'ready' } | { status: 'failed'; reason: string }
> => {
  if (response.status === 202) return { status: 'pending' }
  if (response.ok) return { status: 'ready' }
  const plain = response.headers.get('Content-Type')?.startsWith('text/plain')
  const reason = plain ? (await response.text()).split('\n')[0]?.trim() : ''
  return { status: 'failed', reason: reason || `the thumbnail request failed (${response.status})` }
}

export const thumbFix = (reason: string): string | null => {
  if (reason.startsWith('No Chromium')) return 'Install one or set IRSIM_BROWSER, then restart irsim serve.'
  if (reason.startsWith('IRSIM_BROWSER ')) {
    return 'Point IRSIM_BROWSER at a browser or unset it, then restart irsim serve.'
  }
  if (reason.startsWith('board error:') || reason.startsWith('the board was not ready')) {
    return 'Open the board and run the check. A saved fix renders again.'
  }
  return null
}

/** The reason as a failed frame shows it. The full missing browser message does not fit in a frame. */
export const thumbSummary = (reason: string): string =>
  reason.startsWith('No Chromium') ? 'No browser found' : reason

export const thumbPrompt = ({
  board,
  reason,
  origin,
  page,
}: {
  board: string
  reason: string
  origin: string
  page: string
}): string => {
  const pageUrl = `${origin}/p/${encodeURIComponent(page)}`
  const fix = thumbFix(reason)
  return [
    `The thumbnail of the irsim board ${board} failed to render.`,
    `Error: ${reason}`,
    ...(fix ? [`How to fix: ${fix}`] : []),
    `Page: ${pageUrl}`,
    `Board: ${pageUrl}?board=${encodeURIComponent(board)}`,
    `Check it: design_canvas {action: "check", board: "${board}"} (CLI: irsim bridge tool --action check --board ${board})`,
    ...(reason.startsWith('the board was not ready')
      ? [`If the board is correct, render it again: irsim thumbs --board ${board} --force`]
      : []),
  ].join('\n')
}
