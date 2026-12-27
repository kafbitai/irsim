// @ts-check
import { hasRoom } from './scroll.js'
import {
  accumulateScroll,
  allowsScroll,
  computeVelocity,
  edgeFor,
  findScroller,
  hasSnap,
  isDoubleTap,
  LONG_PRESS_MS,
  lockAxis,
  MIN_VELOCITY,
  pastThreshold,
  pruneSamples,
  stepMomentum,
  tapActions,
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
 * @returns {boolean} true if not prevented
 */
const firePointer = (target, type, x, y, pressed) => {
  if (typeof PointerEvent !== 'function') return true
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: type !== 'pointercancel',
    composed: true,
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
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
 * @param {number} x
 * @param {number} y
 * @param {boolean} active
 * @returns {boolean} true if not prevented
 */
const fireTouch = (target, type, x, y, active) => {
  if (typeof Touch !== 'function' || typeof TouchEvent !== 'function') return true
  try {
    const touch = new Touch({
      identifier: 1,
      target,
      clientX: x,
      clientY: y,
      pageX: x + window.scrollX,
      pageY: y + window.scrollY,
      screenX: x,
      screenY: y,
    })
    const event = new TouchEvent(type, {
      bubbles: true,
      cancelable: type !== 'touchcancel',
      composed: true,
      touches: active ? [touch] : [],
      targetTouches: active ? [touch] : [],
      changedTouches: [touch],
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

  // Track open popovers and modal dialogs so shield and dot live inside the topmost one.
  // Top-layer popover promotion keeps them immune to transform, overflow and contain clipping,
  // while DOM placement keeps real presses inside the overlay (no premature light-dismiss or inert).
  /** @type {HTMLElement[]} */
  const overlayStack = []
  const isOwnOverlay = (/** @type {EventTarget | null} */ el) => el === shield || el === dot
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
    for (const el of [shield, dot]) {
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
      if (el === shield || el === dot || glowSet.has(el)) continue
      return el
    }
    return doc.body || root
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
   *   mode: 'pending' | 'scroll' | 'board',
   *   axis: 'x' | 'y' | null,
   *   scroller: Element | null,
   *   samples: import('./touch-physics.js').VelocitySample[],
   *   longPressed: boolean,
   *   stoppedMomentum: boolean,
   *   isRange: boolean,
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

    const pOk = firePointer(target, 'pointerdown', event.clientX, event.clientY, true)
    const tOk = fireTouch(target, 'touchstart', event.clientX, event.clientY, true)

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

    const now = performance.now()
    const totalDx = event.clientX - g.startX
    const totalDy = event.clientY - g.startY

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
    fireMouse(g.target, 'click', event.clientX, event.clientY, double ? 2 : 1)
    if (double) {
      fireMouse(g.target, 'dblclick', event.clientX, event.clientY, 2)
      lastTap = null
    } else {
      lastTap = currentTap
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
  window.addEventListener('scroll', updateCutout, true)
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
    shield.remove()
    style.remove()
    dot.remove()
    doc.removeEventListener('pointerdown', onDocPointer, true)
    doc.removeEventListener('pointermove', onDocPointer, true)
    doc.removeEventListener('focusin', onFocusIn, true)
    doc.removeEventListener('focusout', onFocusOut, true)
    window.removeEventListener('scroll', updateCutout, true)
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
