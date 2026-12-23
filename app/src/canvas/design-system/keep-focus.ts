const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

export const focusableIn = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (item) => item.tabIndex >= 0 && item.offsetParent !== null,
  )

/**
 * A ref that keeps the keyboard in place inside `box`. When the focused control goes away, as the Ignore button
 * of an ignored row does, the control that takes its position gets the focus.
 */
export const keepFocus = (box: HTMLElement | null): (() => void) | undefined => {
  if (!box) return undefined
  let last: { item: HTMLElement; index: number } | null = null
  const remember = ({ target }: FocusEvent) => {
    if (target instanceof HTMLElement) last = { item: target, index: focusableIn(box).indexOf(target) }
  }
  // A press on an empty part of the page takes the focus away on purpose.
  const forget = () => {
    last = null
  }
  const restore = () => {
    if (!last) return
    const { item, index } = last
    if (item.isConnected && item.getAttribute('aria-busy') === 'true') return
    const gone = !item.isConnected || item.matches(':disabled')
    const active = document.activeElement
    if (active !== document.body && !(active === item && gone)) return
    const dialog = document.querySelector('[role="dialog"]')
    if (dialog && dialog !== box) return
    const items = focusableIn(box)
    const next = gone ? items[Math.min(Math.max(index, 0), items.length - 1)] : item
    next?.focus()
  }
  const observer = new MutationObserver(restore)
  observer.observe(box, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'aria-busy'],
  })
  box.addEventListener('focusin', remember)
  document.addEventListener('pointerdown', forget, true)
  return () => {
    observer.disconnect()
    box.removeEventListener('focusin', remember)
    document.removeEventListener('pointerdown', forget, true)
  }
}
