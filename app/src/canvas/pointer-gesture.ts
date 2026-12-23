let active = 0
const idle = new Set<() => void>()

/** Whether a frame or a section is being dragged or resized. */
export const isGesturing = (): boolean => active > 0

/** Calls `listener` each time the last gesture ends, after its `onEnd`. */
export const onGesturesEnd = (listener: () => void): (() => void) => {
  idle.add(listener)
  return () => {
    idle.delete(listener)
  }
}

/**
 * Manages the listener lifecycle for a single pointer drag gesture.
 *
 * Cancels cleanly when the pointer is cancelled, capture is lost, the window loses focus, the tab
 * becomes hidden, Escape is pressed, or a mouse drag resumes after the primary button was released
 * outside the window. Returns a cancel callback for unmount cleanup.
 */
export function bindPointerGesture(options: {
  element: HTMLElement
  pointerId: number
  onMove: (event: PointerEvent) => void
  onEnd: (commit: boolean) => void
}): () => void {
  const { element, pointerId, onMove, onEnd } = options
  let ended = false

  const finish = (commit: boolean) => {
    if (ended) return
    ended = true
    element.removeEventListener('pointermove', move)
    element.removeEventListener('pointerup', up)
    element.removeEventListener('pointercancel', cancel)
    element.removeEventListener('lostpointercapture', cancel)
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('blur', cancel)
    document.removeEventListener('visibilitychange', visibility)
    if (element.hasPointerCapture?.(pointerId)) element.releasePointerCapture(pointerId)
    active -= 1
    onEnd(commit)
    if (active === 0) for (const listener of idle) listener()
  }

  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) {
      finish(false)
      return
    }
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return
    onMove(event)
  }

  const up = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    finish(true)
  }

  const cancel = () => finish(false)

  const visibility = () => {
    if (document.visibilityState === 'hidden') finish(false)
  }

  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    finish(false)
  }

  active += 1
  element.setPointerCapture?.(pointerId)
  element.addEventListener('pointermove', move)
  element.addEventListener('pointerup', up)
  element.addEventListener('pointercancel', cancel)
  element.addEventListener('lostpointercapture', cancel)
  window.addEventListener('keydown', key, true)
  window.addEventListener('blur', cancel)
  document.addEventListener('visibilitychange', visibility)

  return cancel
}
