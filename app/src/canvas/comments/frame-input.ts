import type { Camera } from '../camera'

const FORWARDED_KEYS = new Set([' ', 'c', 'v', 'h'])

type InputMessage = { type?: unknown; details?: unknown }

type Point = { x: number; y: number }
type Drag = { screen: Point; client: Point; view: Point; scale: number; ownProcess: boolean | null }

const DECIDES = 4

const pointOf = (x: unknown, y: unknown): Point | null =>
  typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null

/**
 * Whether the frame runs in a process of its own. There the browser does not know that the canvas scales
 * the frame, and `screenX` moves as far as `clientX` does. Null when the pointer moved too little to tell.
 */
export const inOwnProcess = (screen: number, client: number, scale: number): boolean | null =>
  Math.abs(client) < DECIDES ? null : Math.abs(screen - client) <= Math.abs(screen - client * scale)

/** How far the pointer moved on the screen since the drag started, on one axis. */
export const movedBy = (screen: number, client: number, scale: number, ownProcess: boolean): number =>
  ownProcess ? screen - client * (1 - scale) : screen

/**
 * A live frame in comment mode takes the pointer, so a middle-button drag and the tool keys would never
 * reach the canvas. The frame sends them as messages (see `public/runtime/input.js`), and this hands
 * them to the camera and the window shortcuts. The wheel takes the path it has outside comment mode.
 */
export function frameInput(camera: Camera): (message: InputMessage, frame: HTMLIFrameElement) => void {
  let drag: Drag | null = null

  const pan = ({ phase, x, y, clientX, clientY }: Record<string, unknown>, frame: HTMLIFrameElement) => {
    const screen = pointOf(x, y)
    const client = pointOf(clientX, clientY)
    if (phase === 'end') {
      if (!drag) return
      drag = null
      camera.settle()
      return
    }
    if (!screen || !client) return
    if (phase === 'start') {
      camera.stop()
      const scale = frame.offsetWidth ? frame.getBoundingClientRect().width / frame.offsetWidth : 1
      drag = { screen, client, view: { x: camera.view.x, y: camera.view.y }, scale, ownProcess: null }
      return
    }
    if (phase !== 'move' || !drag) return
    const { scale, view } = drag
    const dx = [screen.x - drag.screen.x, client.x - drag.client.x] as const
    const dy = [screen.y - drag.screen.y, client.y - drag.client.y] as const
    // The camera has not moved yet, so the first clear step tells how to read the others.
    drag.ownProcess ??= inOwnProcess(...dx, scale) ?? inOwnProcess(...dy, scale)
    if (drag.ownProcess === null) return
    camera.move({
      ...camera.view,
      x: view.x + movedBy(...dx, scale, drag.ownProcess),
      y: view.y + movedBy(...dy, scale, drag.ownProcess),
    })
  }

  const press = ({ event, key, code, shiftKey, ctrlKey, metaKey, altKey, repeat }: Record<string, unknown>) => {
    if (event !== 'keydown' && event !== 'keyup') return
    if (typeof key !== 'string' || !FORWARDED_KEYS.has(key.toLowerCase())) return
    window.dispatchEvent(
      new KeyboardEvent(event, {
        key,
        code: typeof code === 'string' ? code : '',
        shiftKey: shiftKey === true,
        ctrlKey: ctrlKey === true,
        metaKey: metaKey === true,
        altKey: altKey === true,
        repeat: repeat === true,
      }),
    )
  }

  return ({ type, details }, frame) => {
    if (typeof details !== 'object' || details === null) return
    if (type === 'pan') pan(details as Record<string, unknown>, frame)
    else if (type === 'tool-key') press(details as Record<string, unknown>)
  }
}
