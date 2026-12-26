// @ts-check
/**
 * Comment mode on the canvas: the frame takes the pointer, so it sends a middle-button drag and the tool
 * keys to the canvas, which moves the camera and picks the tool. The wheel is in support.js.
 */

const FORWARDED_KEYS = new Set([' ', 'c', 'v', 'h'])
const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

/**
 * @param {(type: string, details?: unknown) => void} post
 * @returns {(on: boolean) => void}
 */
export const createInputForwarding = (post) => {
  let panning = false

  /**
   * @param {string} phase
   * @param {PointerEvent} event
   */
  const pan = (phase, { screenX, screenY, clientX, clientY }) =>
    post('pan', { phase, x: screenX, y: screenY, clientX, clientY })

  /** @param {PointerEvent} event */
  const onPointerDown = (event) => {
    if (event.button !== 1) return
    event.preventDefault()
    panning = true
    pan('start', event)
    ;/** @type {Element} */ (event.target).setPointerCapture(event.pointerId)
  }

  /** @param {PointerEvent} event */
  const onPointerMove = (event) => {
    if (panning) pan('move', event)
  }

  const onPointerUp = () => {
    if (!panning) return
    panning = false
    post('pan', { phase: 'end' })
  }

  /** @param {MouseEvent} event */
  const onMouseDown = (event) => event.button === 1 && event.preventDefault()

  /** @param {KeyboardEvent} event */
  const onKey = (event) => {
    if (!FORWARDED_KEYS.has(event.key.toLowerCase())) return
    if (event.target instanceof Element && event.target.closest(EDITABLE)) return
    event.preventDefault()
    const { type, key, code, shiftKey, ctrlKey, metaKey, altKey, repeat } = event
    post('tool-key', { event: type, key, code, shiftKey, ctrlKey, metaKey, altKey, repeat })
  }

  let active = false
  return (on) => {
    if (on === active) return
    active = on
    if (!on) onPointerUp()
    const action = on ? 'addEventListener' : 'removeEventListener'
    // Captured on the window: the picker stops these events at the document.
    window[action]('mousedown', /** @type {EventListener} */ (onMouseDown), true)
    window[action]('pointerdown', /** @type {EventListener} */ (onPointerDown), true)
    document[action]('pointermove', /** @type {EventListener} */ (onPointerMove))
    document[action]('pointerup', onPointerUp)
    document[action]('pointercancel', onPointerUp)
    document[action]('keydown', /** @type {EventListener} */ (onKey))
    document[action]('keyup', /** @type {EventListener} */ (onKey))
  }
}
