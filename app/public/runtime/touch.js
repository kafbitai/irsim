// @ts-check
import { hasRoom } from './scroll.js'
import {
  accumulateScroll,
  allowsPinchZoom,
  allowsScroll,
  computeVelocity,
  edgeFor,
  findScroller,
  hasSnap,
  isDoubleTap,
  LONG_PRESS_MS,
  lockAxis,
  MIN_VELOCITY,
  panWithOverflow,
  pastThreshold,
  pinchZoom,
  pruneSamples,
  pullRefreshDecision,
  stepMomentum,
  tapActions,
  zoomTranslate,
} from './touch-physics.js'

const TEXT_FIELD = 'input, textarea, [contenteditable=""], [contenteditable="true"]'
const NON_TEXT_INPUT = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])
const FOCUSABLE = 'button, a[href], input, textarea, select, [tabindex], [contenteditable=""], [contenteditable="true"]'

/** @param {boolean} drag */
const css = (drag) =>
  `html,body{scrollbar-width:none}*::-webkit-scrollbar{display:none}${
    drag
      ? 'html{user-select:none;-webkit-user-select:none}input,textarea,select,[contenteditable]{user-select:text;-webkit-user-select:text}'
      : ''
  }`

const DOT =
  'position:fixed;inset:auto;left:0;top:0;margin:0;padding:0;width:28px;height:28px;box-sizing:border-box;border:1px solid rgba(20,22,26,0.9);border-radius:50%;background:rgba(20,22,26,0.22);box-shadow:0 0 0 1.5px rgba(255,255,255,0.85);transform:translate(-50%,-50%);pointer-events:none;z-index:2147483647;display:none'

const SHIELD =
  'position:fixed;inset:0;width:auto;height:auto;margin:0;padding:0;border:0;z-index:2147483646;background:transparent;cursor:grab;user-select:none;-webkit-user-select:none'

const GLOW_BASE =
  'position:fixed;pointer-events:none;z-index:2147483645;opacity:0;transition:opacity 280ms ease-out'

/** @type {Record<import('./touch-physics.js').Edge, string>} */
const GLOW_STYLE = {
  top: `${GLOW_BASE};top:0;left:0;right:0;height:28px;background:radial-gradient(ellipse 65% 100% at 50% 0%,rgba(20,22,26,0.18),transparent 72%)`,
  bottom: `${GLOW_BASE};bottom:0;left:0;right:0;height:28px;background:radial-gradient(ellipse 65% 100% at 50% 100%,rgba(20,22,26,0.18),transparent 72%)`,
  left: `${GLOW_BASE};top:0;bottom:0;left:0;width:28px;background:radial-gradient(ellipse 100% 65% at 0% 50%,rgba(20,22,26,0.18),transparent 72%)`,
  right: `${GLOW_BASE};top:0;bottom:0;right:0;width:28px;background:radial-gradient(ellipse 100% 65% at 100% 50%,rgba(20,22,26,0.18),transparent 72%)`,
}

/** @param {Element | null} el */
const isTextField = (el) => {
  if (!(el instanceof HTMLElement)) return false
  if (el instanceof HTMLTextAreaElement) return !el.disabled && !el.readOnly
  if (el instanceof HTMLInputElement) {
    return !el.disabled && !el.readOnly && !NON_TEXT_INPUT.has(el.type.toLowerCase())
  }
  return el.isContentEditable
}

/** @param {Element} el */
const rangeValueAt = (el, clientX) => {
  const input = /** @type {HTMLInputElement} */ (el)
  const rect = input.getBoundingClientRect()
  if (rect.width <= 0) return input.value
  const rtl = getComputedStyle(input).direction === 'rtl'
  const rawRatio = (clientX - rect.left) / rect.width
  const ratio = Math.min(1, Math.max(0, rtl ? 1 - rawRatio : rawRatio))
  const min = input.min !== '' ? Number(input.min) : 0
  const max = input.max !== '' ? Number(input.max) : 100
  const step = input.step && input.step !== 'any' ? Number(input.step) : 1
  const raw = min + ratio * (max - min)
  const stepped =
    step > 0 && Number.isFinite(step) ? min + Math.round((raw - min) / step) * step : raw
  const clamped = Math.min(max, Math.max(min, stepped))
  return String(Number(clamped.toPrecision(12)))
}

/**
 * @param {Element} node
 * @returns {string[]}
 */
const touchActionsOf = (node) => {
  /** @type {string[]} */
  const list = []
  for (let el = /** @type {Element | null} */ (node); el; el = el.parentElement) {
    list.push(getComputedStyle(el).touchAction || 'auto')
  }
  return list
}

/**
 * @param {Element} node
 */
const styleOf = (node) => {
  const computed = getComputedStyle(node)
  return {
    overflowX: computed.overflowX,
    overflowY: computed.overflowY,
    direction: computed.direction,
    touchAction: computed.touchAction,
    scrollSnapType: computed.scrollSnapType,
  }
}

/**
 * @param {Element} target
 * @param {string} type
 * @param {number} x
 * @param {number} y
 * @param {boolean} pressed
 * @param {number} [pointerId]
 * @param {boolean} [isPrimary]
 * @returns {boolean} true if not prevented
 */
const firePointer = (target, type, x, y, pressed, pointerId = 1, isPrimary = true) => {
  if (typeof PointerEvent !== 'function') return true
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: type !== 'pointercancel',
    composed: true,
    pointerId,
    pointerType: 'touch',
    isPrimary,
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    button: 0,
    buttons: pressed ? 1 : 0,
  })
  return target.dispatchEvent(event)
}

/**
 * @param {Element} target
 * @param {string} type
 * @param {{ x: number, y: number }[]} points
 * @param {boolean} active
 * @returns {boolean} true if not prevented
 */
const fireMultiTouch = (target, type, points, active) => {
  if (typeof Touch !== 'function' || typeof TouchEvent !== 'function') return true
  try {
    const list = points.map(
      (pt, i) =>
        new Touch({
          identifier: i + 1,
          target,
          clientX: pt.x,
          clientY: pt.y,
          pageX: pt.x + window.scrollX,
          pageY: pt.y + window.scrollY,
          screenX: pt.x,
          screenY: pt.y,
        }),
    )
    const event = new TouchEvent(type, {
      bubbles: true,
      cancelable: type !== 'touchcancel',
      composed: true,
      touches: active ? list : [],
      targetTouches: active ? list : [],
      changedTouches: list,
    })
    return target.dispatchEvent(event)
  } catch {
    return true
  }
}

/**
 * @param {Element} target
 * @param {string} type
 * @param {number} x
 * @param {number} y
 * @param {boolean} active
 * @returns {boolean} true if not prevented
 */
const fireTouch = (target, type, x, y, active) =>
  fireMultiTouch(target, type, [{ x, y }], active)

/** @param {Document} doc @param {Set<Element>} [dirtyEditables] */
const hasDirtyTextField = (doc, dirtyEditables) => {
  if (dirtyEditables) {
    for (const el of dirtyEditables) {
      if (el.isConnected) return true
      dirtyEditables.delete(el)
    }
  }
  for (const el of doc.querySelectorAll('input, textarea')) {
    if (el instanceof HTMLTextAreaElement && el.value !== el.defaultValue) return true
    if (
      el instanceof HTMLInputElement &&
      !NON_TEXT_INPUT.has(el.type.toLowerCase()) &&
      el.value !== el.defaultValue
    ) {
      return true
    }
  }
  return false
}

/** @param {Element} target @param {Element} root */
const isInNestedScroller = (target, root) => {
  for (let el = target.parentElement; el && el !== root; el = el.parentElement) {
    const ov = getComputedStyle(el).overflowY
    if ((ov === 'auto' || ov === 'scroll' || ov === 'overlay') && el.scrollHeight > el.clientHeight) {
      return true
    }
  }
  return false
}

/** @param {Document} doc */
const rootOverscrollY = (doc) => {
  const htmlOv = getComputedStyle(doc.documentElement).overscrollBehaviorY || ''
  if (htmlOv === 'contain' || htmlOv === 'none') return htmlOv
  const bodyOv = doc.body ? getComputedStyle(doc.body).overscrollBehaviorY || '' : ''
  if (bodyOv === 'contain' || bodyOv === 'none') return bodyOv
  return htmlOv || bodyOv || 'auto'
}

const PINCH_PT =
  'position:fixed;inset:auto;left:0;top:0;margin:0;padding:0;width:32px;height:32px;box-sizing:border-box;border:2px solid #ffffff;box-shadow:0 0 0 1.5px #2563eb,0 2px 6px rgba(20,22,26,0.28);border-radius:50%;background:#2563eb;color:#ffffff;font:700 12px/1 system-ui,sans-serif;display:none;place-items:center;transform:translate(-50%,-50%);pointer-events:none;z-index:2147483647'

const PINCH_LINE =
  'position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:transparent;pointer-events:none;display:none;z-index:2147483646'

const PULL_INDICATOR =
  'position:fixed;inset:auto;left:50%;top:12px;margin:0;padding:6px 12px;border:1px solid #e4e4e0;border-radius:9999px;background:#ffffff;color:#14161a;font:500 12px/1 system-ui,sans-serif;box-shadow:0 4px 14px rgba(20,22,26,0.12);transform:translate(-50%,-16px);opacity:0;pointer-events:none;display:none;align-items:center;gap:6px;z-index:2147483647;transition:opacity 120ms ease,transform 160ms ease'

/** @type {(type: string, details?: unknown) => void} */
let postFn = () => {}

/** @param {(type: string, details?: unknown) => void} fn */
export const setTouchPost = (fn) => {
  postFn = fn
}

/** @type {{ setPinchMode: (on: boolean) => void, resetPinch: () => void } | null} */
let activeApi = null

/** @param {boolean} on */
export const setPinchMode = (on) => {
  activeApi?.setPinchMode(on)
}

export const resetPinchZoom = () => {
  activeApi?.resetPinch()
}

/**
 * @param {Element} target
 * @param {string} type
 * @param {number} x
 * @param {number} y
 * @param {number} [detail]
 * @returns {boolean} true if not prevented
 */
const fireMouse = (target, type, x, y, detail = 1) => {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: target.ownerDocument.defaultView,
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    button: 0,
    buttons: type === 'mousedown' ? 1 : 0,
    detail,
  })
  return target.dispatchEvent(event)
}

/**
 * @param {{ drag: boolean }} options
 * @returns {() => void}
 */
const attachTouch = (options) => {
  const doc = document
  const root = doc.documentElement
  const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
  const isReducedMotion = () => reducedMotionQuery?.matches === true

  const style = doc.createElement('style')
  style.setAttribute('data-irsim-touch', '')
  style.textContent = css(options.drag)
  doc.head.appendChild(style)

  const dot = doc.createElement('div')
  dot.setAttribute('aria-hidden', 'true')
  dot.setAttribute('data-irsim-touch-dot', '')
  dot.style.cssText = DOT
  doc.body.appendChild(dot)

  /** @param {PointerEvent} event */
  const place = (event) => {
    if (event.pointerType !== 'mouse') return
    dot.style.display = 'block'
    dot.style.left = `${event.clientX}px`
    dot.style.top = `${event.clientY}px`
  }
  const hide = () => {
    dot.style.display = 'none'
  }

  // Comment mode passes drag: false so pick.js receives real pointer and mouse events.
  if (!options.drag) {
    doc.addEventListener('pointerdown', place, true)
    doc.addEventListener('pointermove', place, true)
    root.addEventListener('pointerleave', hide)
    root.addEventListener('mouseleave', hide)
    return () => {
      style.remove()
      dot.remove()
      doc.removeEventListener('pointerdown', place, true)
      doc.removeEventListener('pointermove', place, true)
      root.removeEventListener('pointerleave', hide)
      root.removeEventListener('mouseleave', hide)
    }
  }

  /** @type {Record<import('./touch-physics.js').Edge, HTMLDivElement>} */
  const glows = {
    top: doc.createElement('div'),
    bottom: doc.createElement('div'),
    left: doc.createElement('div'),
    right: doc.createElement('div'),
  }
  /** @type {Set<Element>} */
  const glowSet = new Set()
  /** @type {Record<import('./touch-physics.js').Edge, ReturnType<typeof setTimeout> | null>} */
  const glowTimers = { top: null, bottom: null, left: null, right: null }
  for (const edge of /** @type {const} */ (['top', 'bottom', 'left', 'right'])) {
    const el = glows[edge]
    el.setAttribute('aria-hidden', 'true')
    el.setAttribute('data-irsim-touch-glow', edge)
    el.style.cssText = GLOW_STYLE[edge]
    glowSet.add(el)
    doc.body.appendChild(el)
  }

  const shield = doc.createElement('div')
  shield.setAttribute('aria-hidden', 'true')
  shield.setAttribute('data-irsim-touch-shield', '')
  shield.style.cssText = SHIELD
  doc.body.appendChild(shield)

  // Pinch overlay elements (stay in top layer at 1x size even when preview content is zoomed).
  // Wrap the SVG in a div because SVGElement does not implement showPopover().
  const pinchLineHost = doc.createElement('div')
  pinchLineHost.setAttribute('aria-hidden', 'true')
  pinchLineHost.setAttribute('data-irsim-pinch-line', '')
  pinchLineHost.style.cssText = PINCH_LINE
  const pinchSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
  pinchSvg.style.cssText = 'width:100%;height:100%;display:block;pointer-events:none'
  const pinchLine = doc.createElementNS('http://www.w3.org/2000/svg', 'line')
  pinchLine.setAttribute('stroke', '#2563eb')
  pinchLine.setAttribute('stroke-width', '2')
  pinchLine.setAttribute('stroke-dasharray', '5 5')
  pinchSvg.appendChild(pinchLine)
  pinchLineHost.appendChild(pinchSvg)
  doc.body.appendChild(pinchLineHost)

  const pt1 = doc.createElement('div')
  pt1.setAttribute('aria-label', 'Touch point 1')
  pt1.setAttribute('data-irsim-pinch-point', '1')
  pt1.style.cssText = PINCH_PT
  pt1.textContent = '1'
  doc.body.appendChild(pt1)

  const pt2 = doc.createElement('div')
  pt2.setAttribute('aria-label', 'Touch point 2')
  pt2.setAttribute('data-irsim-pinch-point', '2')
  pt2.style.cssText = PINCH_PT
  pt2.textContent = '2'
  doc.body.appendChild(pt2)

  const pullInd = doc.createElement('div')
  pullInd.setAttribute('role', 'status')
  pullInd.setAttribute('data-irsim-pull-indicator', '')
  pullInd.style.cssText = PULL_INDICATOR
  pullInd.textContent = 'Pull to refresh'
  doc.body.appendChild(pullInd)

  let pinchMode = false
  let zoomScale = 1
  let panX = 0
  let panY = 0
  let p1 = { x: 130, y: 440 }
  let p2 = { x: 260, y: 310 }

  const applyZoomTransform = (pullOffset = 0, spring = false) => {
    if (zoomScale <= 1 && pullOffset === 0) {
      root.style.transform = ''
      root.style.transformOrigin = ''
      root.style.transition = spring ? 'transform 180ms ease-out' : ''
      if (spring) setTimeout(() => { if (zoomScale <= 1) root.style.transition = '' }, 200)
      return
    }
    root.style.transition = spring ? 'transform 180ms ease-out' : ''
    root.style.transformOrigin = '0 0'
    const parts = []
    if (pullOffset !== 0) parts.push(`translateY(${pullOffset}px)`)
    if (zoomScale > 1) {
      const { tx, ty } = zoomTranslate({
        panX,
        panY,
        scale: zoomScale,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      })
      parts.push(`translate3d(${tx}px, ${ty}px, 0) scale(${zoomScale})`)
    }
    root.style.transform = parts.join(' ')
  }

  const updatePinchVisuals = (show = pinchMode) => {
    if (!show) {
      pinchLineHost.style.display = 'none'
      pt1.style.display = 'none'
      pt2.style.display = 'none'
      return
    }
    pinchLineHost.style.display = 'block'
    pinchLine.setAttribute('x1', String(p1.x))
    pinchLine.setAttribute('y1', String(p1.y))
    pinchLine.setAttribute('x2', String(p2.x))
    pinchLine.setAttribute('y2', String(p2.y))
    pt1.style.display = 'grid'
    pt1.style.left = `${p1.x}px`
    pt1.style.top = `${p1.y}px`
    pt2.style.display = 'grid'
    pt2.style.left = `${p2.x}px`
    pt2.style.top = `${p2.y}px`
  }

  const emitPinchState = () => {
    postFn('pinch-state', { active: pinchMode, scale: zoomScale })
  }

  const setLocalPinchMode = (/** @type {boolean} */ on) => {
    pinchMode = on
    if (on) {
      const w = window.innerWidth
      const h = window.innerHeight
      p1 = { x: Math.round(w * 0.34), y: Math.round(h * 0.56) }
      p2 = { x: Math.round(w * 0.66), y: Math.round(h * 0.38) }
    }
    updatePinchVisuals(on)
    emitPinchState()
  }

  const resetLocalPinch = () => {
    zoomScale = 1
    panX = 0
    panY = 0
    applyZoomTransform(0, false)
    emitPinchState()
  }

  activeApi = {
    setPinchMode: setLocalPinchMode,
    resetPinch: resetLocalPinch,
  }

  // Track open popovers and modal dialogs so shield and dot live inside the topmost one.
  // Top-layer popover promotion keeps them immune to transform, overflow and contain clipping,
  // while DOM placement keeps real presses inside the overlay (no premature light-dismiss or inert).
  /** @type {HTMLElement[]} */
  const overlayStack = []
  const isOwnOverlay = (/** @type {EventTarget | null} */ el) =>
    el === shield || el === dot || el === pt1 || el === pt2 || el === pinchLineHost || el === pinchSvg || el === pullInd
  const isOpenOverlay = (/** @type {Element | null} */ el) => {
    if (!(el instanceof HTMLElement) || !el.isConnected || isOwnOverlay(el)) return false
    try {
      if (el.matches(':popover-open')) return true
    } catch {
      // Ignore browsers without :popover-open.
    }
    try {
      if (el instanceof HTMLDialogElement && el.open && el.matches(':modal')) return true
    } catch {
      // Ignore browsers without :modal.
    }
    return false
  }
  const syncOverlayStack = () => {
    for (let i = overlayStack.length - 1; i >= 0; i--) {
      if (!isOpenOverlay(overlayStack[i])) overlayStack.splice(i, 1)
    }
  }
  /** @returns {HTMLElement | null} */
  const topmostOverlay = () => {
    syncOverlayStack()
    return overlayStack.length > 0 ? overlayStack[overlayStack.length - 1] : null
  }
  const isAutoPopover = (/** @type {HTMLElement} */ el) => {
    if (!el.hasAttribute('popover')) return false
    const attr = (el.getAttribute('popover') ?? '').trim().toLowerCase()
    return attr === '' || attr === 'auto'
  }
  const promoteTopLayer = () => {
    const host = topmostOverlay() ?? doc.body
    if (shield.parentNode !== host) host.appendChild(shield)
    if (dot.parentNode !== host) host.appendChild(dot)
    for (const el of [shield, pinchLineHost, pt1, pt2, pullInd, dot]) {
      if (typeof el.showPopover !== 'function') continue
      try {
        el.setAttribute('popover', 'manual')
        if (el.matches(':popover-open')) el.hidePopover()
        el.showPopover()
      } catch {
        // Older browsers or detached elements can skip top-layer promotion.
      }
    }
  }
  const registerOverlay = (/** @type {HTMLElement} */ el) => {
    if (isOwnOverlay(el)) return
    const idx = overlayStack.indexOf(el)
    if (idx !== -1) overlayStack.splice(idx, 1)
    overlayStack.push(el)
    promoteTopLayer()
  }
  const seedOverlays = () => {
    for (const el of doc.querySelectorAll('[popover], dialog')) {
      if (el instanceof HTMLElement && isOpenOverlay(el)) registerOverlay(el)
    }
  }
  seedOverlays()
  promoteTopLayer()
  const onToggle = (/** @type {Event} */ event) => {
    const target = event.target
    if (!(target instanceof HTMLElement) || isOwnOverlay(target)) return
    if (isOpenOverlay(target)) {
      registerOverlay(target)
    } else {
      const idx = overlayStack.indexOf(target)
      if (idx !== -1) overlayStack.splice(idx, 1)
      promoteTopLayer()
    }
  }
  const dialogObserver = new MutationObserver((records) => {
    let changed = false
    for (const rec of records) {
      const target = rec.target
      if (!(target instanceof HTMLDialogElement)) continue
      if (isOpenOverlay(target)) {
        if (!overlayStack.includes(target)) {
          overlayStack.push(target)
          changed = true
        }
      } else {
        const idx = overlayStack.indexOf(target)
        if (idx !== -1) {
          overlayStack.splice(idx, 1)
          changed = true
        }
      }
    }
    if (changed) promoteTopLayer()
  })
  dialogObserver.observe(root, { subtree: true, attributes: true, attributeFilter: ['open'] })

  /** @param {import('./touch-physics.js').Edge} edge */
  const showGlow = (edge) => {
    if (isReducedMotion()) return
    const el = glows[edge]
    el.style.opacity = '1'
    if (glowTimers[edge]) clearTimeout(glowTimers[edge])
    glowTimers[edge] = setTimeout(() => {
      el.style.opacity = '0'
      glowTimers[edge] = null
    }, 160)
  }

  /** @param {number} x @param {number} y */
  const targetAt = (x, y) => {
    const stack = doc.elementsFromPoint(x, y)
    for (const el of stack) {
      if (isOwnOverlay(el) || glowSet.has(el)) continue
      return el
    }
    return doc.body || root
  }

  /** @type {Set<Element>} */
  const dirtyEditables = new Set()
  const onEditableInput = (/** @type {Event} */ event) => {
    const target = event.target
    if (target instanceof HTMLElement && target.isContentEditable) {
      dirtyEditables.add(target)
    }
  }

  // Cut a hole in the fixed shield over a focused text field so caret, selection and keyboard work.
  /** @type {HTMLElement | null} */
  let focusedField = null
  const updateCutout = () => {
    if (!focusedField || !focusedField.isConnected) {
      focusedField = null
      shield.style.clipPath = ''
      return
    }
    const r = focusedField.getBoundingClientRect()
    const l = Math.max(0, r.left)
    const t = Math.max(0, r.top)
    const ri = Math.max(l, r.right)
    const b = Math.max(t, r.bottom)
    shield.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, ${l}px ${t}px, ${l}px ${b}px, ${ri}px ${b}px, ${ri}px ${t}px)`
  }
  const onFocusIn = (/** @type {FocusEvent} */ event) => {
    const target = event.target instanceof Element ? event.target.closest(TEXT_FIELD) : null
    if (isTextField(target)) {
      focusedField = /** @type {HTMLElement} */ (target)
      updateCutout()
    }
  }
  const onFocusOut = () => {
    queueMicrotask(() => {
      const active = doc.activeElement
      if (isTextField(active)) {
        focusedField = /** @type {HTMLElement} */ (active)
        updateCutout()
      } else {
        focusedField = null
        shield.style.clipPath = ''
      }
    })
  }

  // Momentum animation state.
  let rafId = 0
  /** @type {{ scroller: Element, axis: 'x' | 'y', velocity: number, lastTime: number, remainder: number } | null} */
  let momentum = null
  const stopMomentum = () => {
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
    const wasRunning = momentum !== null
    momentum = null
    return wasRunning
  }

  /** @param {Element} scroller @param {'x' | 'y'} axis @param {number} velocity */
  const startMomentum = (scroller, axis, velocity) => {
    stopMomentum()
    if (isReducedMotion()) return
    if (hasSnap(getComputedStyle(scroller).scrollSnapType, axis)) return
    if (Math.abs(velocity) < MIN_VELOCITY) return
    momentum = { scroller, axis, velocity, lastTime: performance.now(), remainder: 0 }
    const tick = (/** @type {number} */ now) => {
      if (!momentum) return
      const { scroller: el, axis: ax } = momentum
      if (!el.isConnected || hasSnap(getComputedStyle(el).scrollSnapType, ax)) {
        stopMomentum()
        return
      }
      const dt = now - momentum.lastTime
      momentum.lastTime = now
      const { step, velocity: nextV, done } = stepMomentum(momentum.velocity, dt)
      if (step === 0) {
        stopMomentum()
        return
      }
      const { whole, remainder } = accumulateScroll(momentum.remainder, step)
      momentum.remainder = remainder
      if (whole !== 0) {
        const isRoot = el === doc.scrollingElement
        const rtl = ax === 'x' && getComputedStyle(el).direction === 'rtl'
        const room =
          ax === 'x'
            ? hasRoom(el.scrollLeft, el.scrollWidth, el.clientWidth, whole, rtl)
            : hasRoom(el.scrollTop, el.scrollHeight, el.clientHeight, whole, false)
        if (!room) {
          if (isRoot) showGlow(edgeFor(ax, whole))
          stopMomentum()
          return
        }
        el.scrollBy({ left: ax === 'x' ? whole : 0, top: ax === 'y' ? whole : 0, behavior: 'instant' })
      }
      if (done) {
        stopMomentum()
        return
      }
      momentum.velocity = nextV
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
  }

  /** @type {ReturnType<typeof setTimeout> | null} */
  let longPressTimer = null
  const clearLongPress = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer)
      longPressTimer = null
    }
  }

  /**
   * @typedef {{
   *   startX: number,
   *   startY: number,
   *   lastX: number,
   *   lastY: number,
   *   target: Element,
   *   pointerDownPrevented: boolean,
   *   touchStartPrevented: boolean,
   *   mode: 'pending' | 'scroll' | 'board' | 'pinch' | 'pan' | 'pull',
   *   axis: 'x' | 'y' | null,
   *   scroller: Element | null,
   *   samples: import('./touch-physics.js').VelocitySample[],
   *   longPressed: boolean,
   *   stoppedMomentum: boolean,
   *   isRange: boolean,
   *   pinchHandle?: 1 | 2 | 'alt',
   *   pinchBoardHandled?: boolean,
   *   pinchStartDist?: number,
   *   pinchStartScale?: number,
   *   pinchStartPan?: { x: number, y: number },
   *   pinchStartMid?: { x: number, y: number },
   *   pinchCenter?: { x: number, y: number },
   *   pullTriggered?: boolean,
   *   inNested?: boolean,
   * }} Gesture
   */
  /** @type {Gesture | null} */
  let gesture = null
  /** @type {{ t: number, x: number, y: number } | null} */
  let lastTap = null
  let realTouchActive = false

  // Real touch input goes straight through the shield untouched; mouse re-enables it.
  const dropShieldForRealTouch = () => {
    realTouchActive = true
    shield.style.pointerEvents = 'none'
  }
  const onDocPointer = (/** @type {PointerEvent} */ event) => {
    if (!event.isTrusted) return
    if (event.pointerType === 'touch') {
      dropShieldForRealTouch()
    } else if (event.pointerType === 'mouse' && realTouchActive) {
      realTouchActive = false
      shield.style.pointerEvents = ''
    }
  }

  /** @param {PointerEvent} event */
  const onShieldDown = (event) => {
    if (event.pointerType === 'touch') {
      dropShieldForRealTouch()
      return
    }
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    place(event)
    event.preventDefault()

    const stoppedMomentum = stopMomentum()
    const target = targetAt(event.clientX, event.clientY)
    if (focusedField && !focusedField.contains(target)) {
      focusedField.blur()
    }
    const isRange =
      target instanceof HTMLInputElement && target.type === 'range' && !target.disabled

    try {
      shield.setPointerCapture(event.pointerId)
    } catch {
      // Capture may fail when the element is detached.
    }

    shield.style.cursor = 'grabbing'

    if (isRange) {
      target.focus()
      const next = rangeValueAt(target, event.clientX)
      if (next !== target.value) {
        target.value = next
        target.dispatchEvent(new Event('input', { bubbles: true }))
      }
      gesture = {
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        target,
        pointerDownPrevented: false,
        touchStartPrevented: false,
        mode: 'board',
        axis: null,
        scroller: null,
        samples: [],
        longPressed: false,
        stoppedMomentum,
        isRange: true,
      }
      return
    }

    // Check pinch handle drag (in pinch mode) or Alt+drag pinch anywhere.
    /** @type {1 | 2 | 'alt' | null} */
    let pinchHandle = null
    if (pinchMode) {
      const d1 = Math.hypot(event.clientX - p1.x, event.clientY - p1.y)
      const d2 = Math.hypot(event.clientX - p2.x, event.clientY - p2.y)
      if (d1 <= 26) pinchHandle = 1
      else if (d2 <= 26) pinchHandle = 2
    }
    if (!pinchHandle && event.altKey) {
      pinchHandle = 'alt'
      const cx = Math.round(window.innerWidth / 2)
      const cy = Math.round(window.innerHeight / 2)
      p1 = { x: event.clientX, y: event.clientY }
      p2 = { x: cx * 2 - event.clientX, y: cy * 2 - event.clientY }
      updatePinchVisuals(true)
    }

    if (pinchHandle) {
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
      const pinchTarget = targetAt(mid.x, mid.y)
      firePointer(pinchTarget, 'pointerdown', p1.x, p1.y, true, 1, true)
      firePointer(pinchTarget, 'pointerdown', p2.x, p2.y, true, 2, false)
      const tMultiOk = fireMultiTouch(pinchTarget, 'touchstart', [p1, p2], true)
      const canZoom = tMultiOk && allowsPinchZoom(touchActionsOf(pinchTarget))
      gesture = {
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        target: pinchTarget,
        pointerDownPrevented: false,
        touchStartPrevented: !tMultiOk,
        mode: 'pinch',
        axis: null,
        scroller: null,
        samples: [],
        longPressed: false,
        stoppedMomentum,
        isRange: false,
        pinchHandle,
        pinchBoardHandled: !canZoom,
        pinchStartDist: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        pinchStartScale: zoomScale,
        pinchStartPan: { x: panX, y: panY },
        pinchStartMid: mid,
        pinchCenter: mid,
      }
      return
    }

    const pOk = firePointer(target, 'pointerdown', event.clientX, event.clientY, true)
    const tOk = fireTouch(target, 'touchstart', event.clientX, event.clientY, true)
    const scrollingEl = doc.scrollingElement || root

    gesture = {
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      target,
      pointerDownPrevented: !pOk,
      touchStartPrevented: !tOk,
      mode: 'pending',
      axis: null,
      scroller: null,
      samples: [],
      longPressed: false,
      stoppedMomentum,
      isRange: false,
      inNested: isInNestedScroller(target, scrollingEl),
    }

    clearLongPress()
    longPressTimer = setTimeout(() => {
      longPressTimer = null
      if (!gesture || gesture.mode !== 'pending') return
      gesture.longPressed = true
      fireMouse(gesture.target, 'contextmenu', gesture.lastX, gesture.lastY, 1)
    }, LONG_PRESS_MS)
  }

  /** @param {PointerEvent} event */
  const onShieldMove = (event) => {
    if (event.pointerType !== 'mouse') return
    place(event)
    if (!gesture) return
    if ((event.buttons & 1) === 0) {
      clearLongPress()
      shield.style.cursor = 'grab'
      firePointer(gesture.target, 'pointercancel', event.clientX, event.clientY, false)
      fireTouch(gesture.target, 'touchcancel', event.clientX, event.clientY, false)
      gesture = null
      return
    }

    const g = gesture
    if (g.isRange) {
      const next = rangeValueAt(g.target, event.clientX)
      if (next !== /** @type {HTMLInputElement} */ (g.target).value) {
        ;/** @type {HTMLInputElement} */ (g.target).value = next
        g.target.dispatchEvent(new Event('input', { bubbles: true }))
      }
      g.lastX = event.clientX
      g.lastY = event.clientY
      return
    }

    if (g.mode === 'pinch') {
      if (g.pinchHandle === 1) {
        p1 = { x: event.clientX, y: event.clientY }
      } else if (g.pinchHandle === 2) {
        p2 = { x: event.clientX, y: event.clientY }
      } else if (g.pinchHandle === 'alt' && g.pinchCenter) {
        p1 = { x: event.clientX, y: event.clientY }
        p2 = { x: g.pinchCenter.x * 2 - event.clientX, y: g.pinchCenter.y * 2 - event.clientY }
      }
      updatePinchVisuals(true)
      firePointer(g.target, 'pointermove', p1.x, p1.y, true, 1, true)
      firePointer(g.target, 'pointermove', p2.x, p2.y, true, 2, false)
      const tMultiMoveOk = fireMultiTouch(g.target, 'touchmove', [p1, p2], true)
      if (!tMultiMoveOk) g.pinchBoardHandled = true
      if (!g.pinchBoardHandled && g.pinchStartDist && g.pinchStartScale && g.pinchStartPan && g.pinchStartMid) {
        const curDist = Math.hypot(p2.x - p1.x, p2.y - p1.y)
        const curMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
        const res = pinchZoom({
          startDist: g.pinchStartDist,
          currentDist: curDist,
          startScale: g.pinchStartScale,
          startPan: g.pinchStartPan,
          startMid: g.pinchStartMid,
          currentMid: curMid,
          width: window.innerWidth,
          height: window.innerHeight,
        })
        zoomScale = res.scale
        panX = res.panX
        panY = res.panY
        applyZoomTransform(0, false)
        emitPinchState()
      }
      return
    }

    if (g.mode === 'pan') {
      const dx = event.clientX - g.lastX
      const dy = event.clientY - g.lastY
      g.lastX = event.clientX
      g.lastY = event.clientY
      const next = panWithOverflow({
        panX,
        panY,
        dx,
        dy,
        scale: zoomScale,
        width: window.innerWidth,
        height: window.innerHeight,
      })
      panX = next.panX
      panY = next.panY
      const scrollingEl = doc.scrollingElement || root
      if (next.scrollY !== 0) {
        const sy = findScroller(g.target, scrollingEl, 'y', next.scrollY, (node) => styleOf(/** @type {Element} */ (node)))
        if (sy) /** @type {Element} */ (sy).scrollBy({ top: next.scrollY, behavior: 'instant' })
      }
      if (next.scrollX !== 0) {
        const sx = findScroller(g.target, scrollingEl, 'x', next.scrollX, (node) => styleOf(/** @type {Element} */ (node)))
        if (sx) /** @type {Element} */ (sx).scrollBy({ left: next.scrollX, behavior: 'instant' })
      }
      applyZoomTransform(0, false)
      return
    }

    const now = performance.now()
    const totalDx = event.clientX - g.startX
    const totalDy = event.clientY - g.startY

    if (g.mode === 'pull') {
      const scrollingEl = doc.scrollingElement || root
      const pull = pullRefreshDecision({
        dy: totalDy,
        atTop: scrollingEl.scrollTop <= 0,
        overscrollY: rootOverscrollY(doc),
        inNestedScroller: Boolean(g.inNested),
        hasDirtyField: hasDirtyTextField(doc, dirtyEditables),
      })
      g.pullTriggered = pull.triggered
      if (pull.allowed) {
        pullInd.style.display = 'inline-flex'
        pullInd.style.opacity = '1'
        pullInd.style.transform = `translate(-50%, ${Math.max(0, pull.pull - 24)}px)`
        pullInd.textContent = pull.triggered ? 'Release to refresh' : 'Pull to refresh'
        applyZoomTransform(pull.pull, false)
      } else {
        pullInd.style.opacity = '0'
        pullInd.style.display = 'none'
        applyZoomTransform(0, false)
      }
      return
    }

    if (g.mode === 'pending') {
      if (!pastThreshold(totalDx, totalDy)) return
      clearLongPress()
      if (g.longPressed) return

      if (g.touchStartPrevented) {
        g.mode = 'board'
      } else {
        firePointer(g.target, 'pointermove', event.clientX, event.clientY, true)
        const tMoveOk = fireTouch(g.target, 'touchmove', event.clientX, event.clientY, true)
        if (!tMoveOk) {
          g.mode = 'board'
          g.lastX = event.clientX
          g.lastY = event.clientY
          return
        }

        const axis = lockAxis(totalDx, totalDy)
        const delta = axis === 'x' ? -totalDx : -totalDy
        if (!allowsScroll(touchActionsOf(g.target), axis, delta)) {
          g.mode = 'board'
          g.lastX = event.clientX
          g.lastY = event.clientY
          return
        }

        const scrollingEl = doc.scrollingElement || root
        if (zoomScale > 1) {
          g.mode = 'pan'
          g.lastX = event.clientX
          g.lastY = event.clientY
          firePointer(g.target, 'pointercancel', event.clientX, event.clientY, false)
          fireTouch(g.target, 'touchcancel', event.clientX, event.clientY, false)
          const next = panWithOverflow({
            panX,
            panY,
            dx: totalDx,
            dy: totalDy,
            scale: zoomScale,
            width: window.innerWidth,
            height: window.innerHeight,
          })
          panX = next.panX
          panY = next.panY
          if (next.scrollY !== 0) {
            const sy = findScroller(g.target, scrollingEl, 'y', next.scrollY, (node) => styleOf(/** @type {Element} */ (node)))
            if (sy) /** @type {Element} */ (sy).scrollBy({ top: next.scrollY, behavior: 'instant' })
          }
          if (next.scrollX !== 0) {
            const sx = findScroller(g.target, scrollingEl, 'x', next.scrollX, (node) => styleOf(/** @type {Element} */ (node)))
            if (sx) /** @type {Element} */ (sx).scrollBy({ left: next.scrollX, behavior: 'instant' })
          }
          applyZoomTransform(0, false)
          return
        }
        if (axis === 'y' && totalDy > 0) {
          const pull = pullRefreshDecision({
            dy: totalDy,
            atTop: scrollingEl.scrollTop <= 0,
            overscrollY: rootOverscrollY(doc),
            inNestedScroller: Boolean(g.inNested),
            hasDirtyField: hasDirtyTextField(doc, dirtyEditables),
          })
          if (pull.allowed) {
            g.mode = 'pull'
            g.pullTriggered = pull.triggered
            firePointer(g.target, 'pointercancel', event.clientX, event.clientY, false)
            fireTouch(g.target, 'touchcancel', event.clientX, event.clientY, false)
            pullInd.style.display = 'inline-flex'
            pullInd.style.opacity = '1'
            pullInd.style.transform = `translate(-50%, ${Math.max(0, pull.pull - 24)}px)`
            pullInd.textContent = pull.triggered ? 'Release to refresh' : 'Pull to refresh'
            applyZoomTransform(pull.pull, false)
            return
          }
        }
        const found = findScroller(
          g.target,
          scrollingEl,
          axis,
          delta,
          (node) => styleOf(/** @type {Element} */ (node)),
        )
        g.mode = 'scroll'
        g.axis = axis
        g.scroller = /** @type {Element | null} */ (found)
        g.samples = [{ t: now, pos: axis === 'x' ? event.clientX : event.clientY }]
        g.lastX = event.clientX
        g.lastY = event.clientY

        firePointer(g.target, 'pointercancel', event.clientX, event.clientY, false)
        fireTouch(g.target, 'touchcancel', event.clientX, event.clientY, false)

        if (g.scroller) {
          g.scroller.scrollBy({
            left: axis === 'x' ? delta : 0,
            top: axis === 'y' ? delta : 0,
            behavior: 'instant',
          })
        } else {
          showGlow(edgeFor(axis, delta))
        }
        return
      }
    }

    if (g.mode === 'board') {
      firePointer(g.target, 'pointermove', event.clientX, event.clientY, true)
      fireTouch(g.target, 'touchmove', event.clientX, event.clientY, true)
      g.lastX = event.clientX
      g.lastY = event.clientY
      return
    }

    if (g.mode === 'scroll' && g.axis) {
      const axis = g.axis
      const step = axis === 'x' ? -(event.clientX - g.lastX) : -(event.clientY - g.lastY)
      g.lastX = event.clientX
      g.lastY = event.clientY
      const pos = axis === 'x' ? event.clientX : event.clientY
      g.samples.push({ t: now, pos })
      g.samples = pruneSamples(g.samples, now)

      if (step === 0) return
      if (!g.scroller) {
        showGlow(edgeFor(axis, step))
        return
      }
      const rtl = axis === 'x' && getComputedStyle(g.scroller).direction === 'rtl'
      const room =
        axis === 'x'
          ? hasRoom(g.scroller.scrollLeft, g.scroller.scrollWidth, g.scroller.clientWidth, step, rtl)
          : hasRoom(g.scroller.scrollTop, g.scroller.scrollHeight, g.scroller.clientHeight, step, false)
      if (room) {
        g.scroller.scrollBy({
          left: axis === 'x' ? step : 0,
          top: axis === 'y' ? step : 0,
          behavior: 'instant',
        })
      } else if (g.scroller === doc.scrollingElement) {
        showGlow(edgeFor(axis, step))
      }
    }
  }

  /** @param {PointerEvent} event */
  const onShieldUp = (event) => {
    if (event.pointerType !== 'mouse') return
    if (shield.hasPointerCapture(event.pointerId)) {
      shield.releasePointerCapture(event.pointerId)
    }
    shield.style.cursor = 'grab'
    clearLongPress()
    if (!gesture) return
    const g = gesture
    gesture = null

    if (g.isRange) {
      g.target.dispatchEvent(new Event('change', { bubbles: true }))
      return
    }

    if (g.mode === 'pinch') {
      firePointer(g.target, 'pointerup', p1.x, p1.y, false, 1, true)
      firePointer(g.target, 'pointerup', p2.x, p2.y, false, 2, false)
      fireMultiTouch(g.target, 'touchend', [p1, p2], false)
      if (g.pinchHandle === 'alt' && !pinchMode) updatePinchVisuals(false)
      return
    }

    if (g.mode === 'pan') return

    if (g.mode === 'pull') {
      pullInd.style.opacity = '0'
      pullInd.style.display = 'none'
      applyZoomTransform(0, true)
      if (g.pullTriggered) postFn('pull-refresh')
      return
    }

    const now = performance.now()
    if (g.mode === 'scroll' && g.axis) {
      if (g.scroller) {
        const velocity = -computeVelocity(g.samples, now)
        startMomentum(g.scroller, g.axis, velocity)
      }
      return
    }

    if (g.mode === 'board' || g.longPressed || g.stoppedMomentum) {
      firePointer(g.target, 'pointerup', event.clientX, event.clientY, false)
      fireTouch(g.target, 'touchend', event.clientX, event.clientY, false)
      return
    }

    // Handle light-dismiss for auto popovers when the tapped target is outside them.
    const activeOverlay = topmostOverlay()
    if (activeOverlay && isAutoPopover(activeOverlay) && !activeOverlay.contains(g.target)) {
      for (let i = overlayStack.length - 1; i >= 0; i--) {
        const ov = overlayStack[i]
        if (ov.contains(g.target)) break
        if (!isAutoPopover(ov)) break
        overlayStack.splice(i, 1)
        try {
          ov.hidePopover?.()
        } catch {
          // Ignore if already closed.
        }
      }
      promoteTopLayer()
      return
    }

    // Tap sequence: pointerup, touchend, optional mouse events, focus, optional click & dblclick.
    firePointer(g.target, 'pointerup', event.clientX, event.clientY, false)
    const tEndOk = fireTouch(g.target, 'touchend', event.clientX, event.clientY, false)
    const actions = tapActions({
      pointerPrevented: g.pointerDownPrevented,
      touchPrevented: g.touchStartPrevented || !tEndOk,
    })
    if (!actions.mouse && !actions.click) return

    if (actions.mouse) {
      fireMouse(g.target, 'mousedown', event.clientX, event.clientY, 1)
      fireMouse(g.target, 'mouseup', event.clientX, event.clientY, 1)
    }

    if (g.target instanceof HTMLSelectElement && !g.target.disabled) {
      g.target.focus()
      try {
        g.target.showPicker?.()
      } catch {
        // showPicker can throw if blocked by browser policy or hidden element.
      }
    } else {
      const focusable = g.target.closest(FOCUSABLE)
      if (focusable instanceof HTMLElement) focusable.focus()
    }

    const currentTap = { t: now, x: event.clientX, y: event.clientY }
    const double = isDoubleTap(lastTap, currentTap)
    const tapTarget = g.target
    const tapX = event.clientX
    const tapY = event.clientY
    const dispatchClick = () => {
      fireMouse(tapTarget, 'click', tapX, tapY, double ? 2 : 1)
      if (double) {
        fireMouse(tapTarget, 'dblclick', tapX, tapY, 2)
      }
    }
    if (double) lastTap = null
    else lastTap = currentTap

    // Opening a popover="auto" synchronously inside pointerup lets the browser light-dismiss it
    // immediately because the real pointerdown hit the shield outside the popover. Deferring the
    // synthetic click past pointerup avoids that while keeping focus and showPicker synchronous.
    const opensPopover =
      tapTarget.closest('button[popovertarget], input[popovertarget]') !== null
    if (opensPopover) {
      setTimeout(dispatchClick, 0)
    } else {
      dispatchClick()
    }
  }

  /** @param {PointerEvent} event */
  const onShieldCancel = (event) => {
    if (shield.hasPointerCapture(event.pointerId)) {
      shield.releasePointerCapture(event.pointerId)
    }
    shield.style.cursor = 'grab'
    clearLongPress()
    if (!gesture) return
    const g = gesture
    gesture = null
    firePointer(g.target, 'pointercancel', event.clientX, event.clientY, false)
    fireTouch(g.target, 'touchcancel', event.clientX, event.clientY, false)
  }

  /** @param {WheelEvent} event */
  const onShieldWheel = (event) => {
    if (event.ctrlKey || event.metaKey) return
    const scrollingEl = doc.scrollingElement || root
    const target = targetAt(event.clientX, event.clientY)
    const axis = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? 'y' : 'x'
    const delta = axis === 'y' ? event.deltaY : event.deltaX
    if (delta === 0) return
    const scroller = findScroller(
      target,
      scrollingEl,
      axis,
      delta,
      (node) => styleOf(/** @type {Element} */ (node)),
    )
    if (!scroller) return
    ;/** @type {Element} */ (scroller).scrollBy({
      left: axis === 'x' ? delta : 0,
      top: axis === 'y' ? delta : 0,
      behavior: 'instant',
    })
    event.preventDefault()
    event.stopPropagation()
  }

  shield.addEventListener('pointerdown', onShieldDown)
  shield.addEventListener('pointermove', onShieldMove)
  shield.addEventListener('pointerup', onShieldUp)
  shield.addEventListener('pointercancel', onShieldCancel)
  shield.addEventListener('wheel', onShieldWheel, { passive: false })
  shield.addEventListener('pointerleave', hide)
  shield.addEventListener('mouseleave', hide)
  doc.addEventListener('toggle', onToggle, true)
  doc.addEventListener('pointerdown', onDocPointer, true)
  doc.addEventListener('pointermove', onDocPointer, true)
  doc.addEventListener('focusin', onFocusIn, true)
  doc.addEventListener('focusout', onFocusOut, true)
  doc.addEventListener('input', onEditableInput, true)
  const onWindowScroll = () => {
    updateCutout()
    if (zoomScale > 1) applyZoomTransform(0, false)
  }
  window.addEventListener('scroll', onWindowScroll, true)
  window.addEventListener('resize', updateCutout)

  return () => {
    stopMomentum()
    clearLongPress()
    for (const edge of /** @type {const} */ (['top', 'bottom', 'left', 'right'])) {
      if (glowTimers[edge]) clearTimeout(glowTimers[edge])
      glows[edge].remove()
    }
    shield.removeEventListener('wheel', onShieldWheel)
    doc.removeEventListener('toggle', onToggle, true)
    dialogObserver.disconnect()
    activeApi = null
    root.style.transform = ''
    root.style.transformOrigin = ''
    root.style.transition = ''
    pinchLineHost.remove()
    pt1.remove()
    pt2.remove()
    pullInd.remove()
    shield.remove()
    style.remove()
    dot.remove()
    doc.removeEventListener('pointerdown', onDocPointer, true)
    doc.removeEventListener('pointermove', onDocPointer, true)
    doc.removeEventListener('focusin', onFocusIn, true)
    doc.removeEventListener('focusout', onFocusOut, true)
    doc.removeEventListener('input', onEditableInput, true)
    dirtyEditables.clear()
    window.removeEventListener('scroll', onWindowScroll, true)
    window.removeEventListener('resize', updateCutout)
  }
}

/** @type {(() => void) | null} */
let detach = null

/**
 * Touch mode: no scrollbars, a dot under the pointer and, with `drag`, a touch shield with
 * gesture scrolling, momentum and edge glow.
 * @param {boolean} on
 * @param {boolean} drag
 */
export const setTouch = (on, drag) => {
  detach?.()
  detach = on ? attachTouch({ drag }) : null
}
