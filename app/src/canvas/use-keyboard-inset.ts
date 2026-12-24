import { useEffect, useState } from 'react'

/** The height that a phone keyboard covers at the bottom of the window. A pinch zoom is not a keyboard. */
export const keyboardInset = (
  windowHeight: number,
  view: { height: number; offsetTop: number; scale: number },
): number =>
  view.scale > 1.01 ? 0 : Math.max(0, Math.round(windowHeight - view.offsetTop - view.height))

export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0)
  // Syncs with the visual viewport, an external system: the phone keyboard shrinks it and not the page.
  useEffect(() => {
    const view = window.visualViewport
    if (!view) return
    const read = () => setInset(keyboardInset(window.innerHeight, view))
    read()
    view.addEventListener('resize', read)
    view.addEventListener('scroll', read)
    return () => {
      view.removeEventListener('resize', read)
      view.removeEventListener('scroll', read)
    }
  }, [])
  return inset
}
