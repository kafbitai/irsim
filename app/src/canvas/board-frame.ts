/**
 * What a board frame may do. Without `allow-same-origin` the browser gives each frame its own origin, so
 * a board script cannot read the canvas, its storage or the answers of its API. The canvas and a board
 * talk only through messages, see `public/runtime/support.js`.
 */
export const BOARD_FRAME = {
  sandbox: 'allow-scripts',
  // A frame of another origin gets these only when the page that holds it passes them on.
  allow: 'autoplay; clipboard-write; fullscreen',
} as const

/** The frame of this page that sent `event`. A board has the origin `null`, so only the window tells who it is. */
export const frameOf = (event: MessageEvent): HTMLIFrameElement | null => {
  if (!event.source) return null
  for (const frame of document.querySelectorAll('iframe')) {
    if (frame.contentWindow === event.source) return frame
  }
  return null
}

export const fromFrame = (event: MessageEvent): boolean => frameOf(event) !== null

/** Sends a message to a board. The origin of a board is opaque, so no target origin can name it. */
export const postToFrame = (win: Window | null | undefined, message: { type: string } & Record<string, unknown>) =>
  win?.postMessage(message, '*')
