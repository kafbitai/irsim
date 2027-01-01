// @ts-check
/**
 * Frame boot: read the canvas env and the board bundle the server embedded, render the board, then
 * tell the parent. This file is the `./support.js` every board already points at.
 */

import { findAnchor, planReveal } from './anchor.js'
import { installCaptureTracking } from './capture.js'
import { applyEnv, applyTokens } from './env.js'
import { createInputForwarding } from './input.js'
import { installLinks } from './links.js'
import { measureBoard } from './measure.js'
import { parseBoard, prepareSource } from './parse.js'
import { createPicker } from './pick.js'
import { createContext, mountBoard } from './render.js'
import { pickScroller, scrollStateOf, wheelScrolls } from './scroll.js'
import { resetPinchZoom, setPinchMode, setTouch, setTouchPost } from './touch.js'

/** @typedef {import('./env.js').Env} Env */
/** @typedef {import('./parse.js').Board} Board */

/**
 * @returns {Env}
 */
const readEnv = () => {
  const injected = /** @type {Env | undefined} */ (/** @type {any} */ (window).__CANVAS_ENV__)
  if (injected) return injected
  // Opening a board URL directly is the debugging path; the canvas always injects the env.
  const name = decodeURIComponent(location.pathname.replace(/^\/b\//, '')) || 'Leads'
  return { board: name, locale: 'ar', rev: 0, tokens: {}, strings: {}, values: {} }
}

const env = readEnv()
const onCanvas = new URLSearchParams(location.search).get('canvas') === '1'

if (onCanvas) {
  const phone = document.createElement('style')
  phone.setAttribute('data-irsim-phone', '')
  phone.textContent =
    '@media (max-width: 768px){html,body{scrollbar-width:none}*::-webkit-scrollbar{display:none}}'
  document.head.appendChild(phone)
}

/** @type {{ message: string, where: string }[]} */
const problems = []

/**
 * @param {unknown} error
 * @param {string} where
 */
const onError = (error, where) => {
  problems.push({ where, message: String(/** @type {Error} */ (error)?.message ?? error) })
  console.error(`[canvas:${where}]`, error)
}

/**
 * @param {string} type
 * @param {unknown} [details]
 */
const post = (type, details) => {
  parent.postMessage({ type, board: env.board, details }, '*')
}

/** @typedef {{ root: string, boards: Record<string, string>, missing: string[], shared?: string[] }} Bundle */

/**
 * `table-sort.js` becomes `tableSort` and `ui/format.js` becomes `uiFormat`.
 *
 * @param {string} path
 * @returns {string}
 */
const sharedKey = (path) =>
  path
    .replace(/\.[^./]+$/, '')
    .split(/[/\-_.]+/)
    .filter(Boolean)
    .map((part, index) => (index === 0 ? part : part[0].toUpperCase() + part.slice(1)))
    .join('')

/**
 * @param {string[]} paths
 * @returns {Promise<Record<string, unknown>>}
 */
const loadShared = async (paths) => {
  /** @type {Record<string, unknown>} */
  const shared = {}
  for (const path of paths) {
    try {
      shared[sharedKey(path)] = await import(new URL(`./shared/${path}`, location.href).href)
    } catch (error) {
      onError(error, 'shared')
    }
  }
  return shared
}

/**
 * @returns {string}
 */
const readRoot = () => {
  const element = document.getElementById('irsim-root')
  if (!(element instanceof HTMLTemplateElement)) throw new Error('the frame has no #irsim-root')
  return element.content.textContent ?? ''
}

/**
 * @returns {Bundle}
 */
const readBundle = () => {
  const element = document.getElementById('irsim-bundle')
  if (!element) throw new Error('the frame has no #irsim-bundle')
  return /** @type {Bundle} */ (JSON.parse(element.textContent ?? ''))
}

/**
 * @param {string} source
 * @param {string} board
 * @returns {Board}
 */
const parseSource = (source, board) =>
  parseBoard(
    new DOMParser().parseFromString(applyTokens(prepareSource(source, board), env), 'text/html'),
  )

/** @type {((theme: 'light' | 'dark') => void) | undefined} */
let setTheme

const start = async () => {
  try {
    const bundle = readBundle()
    /** @type {Record<string, Board>} */
    const boards = { [env.board]: parseSource(readRoot(), env.board) }
    for (const [name, source] of Object.entries(bundle.boards))
      boards[name] = parseSource(source, name)
    for (const name of bundle.missing) onError(new Error(`import ${name} was not found`), 'import')
    const ctx = createContext(document, boards, { onError, shared: await loadShared(bundle.shared ?? []) })
    const target = document.querySelector('board, x-dc')
    if (!target) throw new Error('board has no <board> template')
    target.replaceChildren()
    let root = mountBoard(target, env.board, ctx, env.props)
    const stats = applyEnv(document, document.body, env)
    // Mounted again, so the board starts from its first state as after a reload.
    setTheme = (theme) => {
      root.destroy()
      root = mountBoard(target, env.board, ctx, { ...env.props, theme })
      applyEnv(document, document.body, env)
    }
    post('strings', stats)
    post('ready', { problems, closure: Object.keys(boards) })
    const initialScroll = Number(new URLSearchParams(location.search).get('scroll'))
    if (Number.isFinite(initialScroll) && initialScroll > 0) {
      requestAnimationFrame(() => applyScrollSet(initialScroll, true))
    }
    if (deviceScrollOn) syncDeviceScroll(true)
  } catch (error) {
    onError(error, 'boot')
    post('error', { problems, message: String(/** @type {Error} */ (error)?.message ?? error) })
  }
}

installCaptureTracking(window)
installLinks(document, post)
setTouchPost(post)
const picker = createPicker(post, () => mainScroll())
const forwardInput = createInputForwarding(post)
let forwarding = false
window.addEventListener('message', (event) => {
  if (event.source !== parent) return
  const data = event.data
  if (data?.type === 'comment-mode') {
    const on = data.on === true
    forwarding = on && data.forward === true
    forwardInput(forwarding)
    picker.setOn(on)
  } else if (data?.type === 'pick-look') picker.setLook(data)
  else if (data?.type === 'touch') setTouch(data.on === true, data.drag === true)
  else if (data?.type === 'pinch-mode') setPinchMode(data.on === true)
  else if (data?.type === 'pinch-reset') resetPinchZoom()
  else if (data?.type === 'measure') post('measured', measureBoard())
  else if (data?.type === 'set-theme' && (data.theme === 'light' || data.theme === 'dark')) {
    try {
      setTheme?.(data.theme)
    } catch (error) {
      onError(error, 'theme')
    }
    post('theme-set', { theme: data.theme })
  }
})
/**
 * @param {unknown} value
 * @returns {value is number}
 */
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)

const findScroller = () => {
  const root = document.scrollingElement
  const styleOf = (/** @type {any} */ node) => getComputedStyle(node)
  return pickScroller(
    root,
    document.querySelectorAll('div, main, section, article, aside, ul, ol'),
    window.innerWidth,
    window.innerHeight,
    styleOf,
  )
}

/** How far the main scroller of the board is scrolled. */
const mainScroll = () => {
  const scroller = findScroller()
  return { x: scroller?.scrollLeft ?? 0, y: scroller?.scrollTop ?? 0 }
}

/**
 * @param {number} top
 * @param {boolean} instant
 */
const applyScrollSet = (top, instant) => {
  const scroller = findScroller()
  if (!scroller) return
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
  const next = Math.max(0, Math.min(max, top))
  const behavior = instant ? 'auto' : 'smooth'
  if (scroller === document.scrollingElement) {
    window.scrollTo({ top: next, behavior })
  } else {
    scroller.scrollTo({ top: next, behavior })
  }
  scheduleScrollReport()
}

/** @type {boolean} */
let deviceScrollOn = false
/** @type {Element | null} */
let observedScroller = null
/** @type {ResizeObserver | null} */
let scrollResizeObserver = null
let scrollReportQueued = false

const measureContentWidth = () => {
  const root = document.getElementById('dc-root') || document.body
  if (!root) return undefined
  let max = 0
  for (const child of root.children) {
    const tag = child.tagName
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'META') continue
    const style = getComputedStyle(child)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    if (style.position === 'fixed' || style.position === 'absolute') continue
    const rect = child.getBoundingClientRect()
    if (rect.width > max && rect.height > 0) max = rect.width
  }
  if (max <= 0) return undefined
  return Math.round(max)
}

const reportScrollStateNow = () => {
  if (!deviceScrollOn) return
  const scroller = findScroller()
  if (scroller !== observedScroller) {
    observedScroller?.removeEventListener('scroll', scheduleScrollReport)
    observedScroller = scroller
    if (scroller && scroller !== document.scrollingElement) {
      scroller.addEventListener('scroll', scheduleScrollReport, { passive: true })
    }
    if (scrollResizeObserver && scroller && scroller !== document.documentElement) {
      scrollResizeObserver.observe(scroller)
      if (scroller.firstElementChild) scrollResizeObserver.observe(scroller.firstElementChild)
    }
  }
  const contentWidth = measureContentWidth()
  const state = scrollStateOf(scroller, window.innerHeight)
  post('scroll-state', contentWidth !== undefined ? { ...state, contentWidth } : state)
}

const scheduleScrollReport = () => {
  if (!deviceScrollOn || scrollReportQueued) return
  scrollReportQueued = true
  requestAnimationFrame(() => {
    scrollReportQueued = false
    reportScrollStateNow()
  })
}

/** @param {boolean} on */
const syncDeviceScroll = (on) => {
  deviceScrollOn = on
  if (!on) {
    window.removeEventListener('scroll', scheduleScrollReport)
    observedScroller?.removeEventListener('scroll', scheduleScrollReport)
    observedScroller = null
    scrollResizeObserver?.disconnect()
    scrollResizeObserver = null
    return
  }
  window.addEventListener('scroll', scheduleScrollReport, { passive: true })
  if (typeof ResizeObserver === 'function' && !scrollResizeObserver) {
    scrollResizeObserver = new ResizeObserver(scheduleScrollReport)
    scrollResizeObserver.observe(document.documentElement)
    if (document.body) scrollResizeObserver.observe(document.body)
  }
  reportScrollStateNow()
}

window.addEventListener('message', (event) => {
  if (event.source !== parent) return
  const data = event.data
  if (data?.type === 'device-scroll') {
    syncDeviceScroll(data.on === true)
  } else if (data?.type === 'measure-scroll') {
    const scroller = findScroller()
    post('scroll-measured', { ...scrollStateOf(scroller, window.innerHeight), step: data.step })
  } else if (data?.type === 'scroll-set' && isNumber(data.top)) {
    applyScrollSet(data.top, data.instant !== false)
  } else if (data?.type === 'scroll-by') {
    const scroller = findScroller()
    if (!scroller) return
    const unit = data.deltaMode === 1 ? 16 : data.deltaMode === 2 ? window.innerHeight : 1
    const dx = (isNumber(data.deltaX) ? data.deltaX : 0) * unit
    const dy = (isNumber(data.deltaY) ? data.deltaY : 0) * unit
    if (scroller === document.scrollingElement) {
      window.scrollBy({ left: dx, top: dy, behavior: 'auto' })
    } else {
      scroller.scrollBy({ left: dx, top: dy, behavior: 'auto' })
    }
    scheduleScrollReport()
  }
})

window.addEventListener('message', (event) => {
  if (event.source !== parent || event.data?.type !== 'scroll-to') return
  const { rect, scroll } = event.data
  const scroller = findScroller()
  const isDoc = !scroller || scroller === document.scrollingElement
  if (rect && [rect.x, rect.y, rect.width, rect.height].every(isNumber)) {
    const centerX = rect.x + rect.width / 2
    const centerY = rect.y + rect.height / 2
    const curX = isDoc ? window.scrollX : scroller.scrollLeft
    const curY = isDoc ? window.scrollY : scroller.scrollTop
    const viewW = isDoc ? window.innerWidth : scroller.clientWidth
    const viewH = isDoc ? window.innerHeight : scroller.clientHeight
    const visible =
      centerX >= curX && centerX <= curX + viewW && centerY >= curY && centerY <= curY + viewH
    if (visible) return
    const targetLeft = Math.max(0, centerX - viewW / 2)
    const targetTop = Math.max(0, centerY - viewH / 2)
    if (isDoc) {
      window.scrollTo({ left: targetLeft, top: targetTop, behavior: 'smooth' })
    } else {
      scroller.scrollTo({ left: targetLeft, top: targetTop, behavior: 'smooth' })
    }
    scheduleScrollReport()
    return
  }
  if (scroll && isNumber(scroll.x) && isNumber(scroll.y)) {
    if (isDoc) {
      window.scrollTo({ left: scroll.x, top: scroll.y, behavior: 'smooth' })
    } else {
      scroller.scrollTo({ left: scroll.x, top: scroll.y, behavior: 'smooth' })
    }
    scheduleScrollReport()
  }
})
/**
 * Scrolls to the element of a comment, or to its stored place when the board no longer draws it, and
 * answers with where that is in the frame once the scrolls end. `offset` is the scroll of the main
 * scroller by then.
 */
window.addEventListener('message', (event) => {
  if (event.source !== parent || event.data?.type !== 'reveal') return
  const { id, anchor, rect } = event.data
  if (!anchor || !rect || ![rect.x, rect.y, rect.width, rect.height].every(isNumber)) return
  const scroller = /** @type {Element | null} */ (/** @type {unknown} */ (findScroller()))
  const now = { x: scroller?.scrollLeft ?? 0, y: scroller?.scrollTop ?? 0 }
  const stored = { x: rect.x - now.x, y: rect.y - now.y, width: rect.width, height: rect.height }
  const element = findAnchor(document.querySelectorAll('[data-irsim-at]'), anchor, stored)
  const { box, scrolls } = planReveal(element ? element.getBoundingClientRect() : stored, element, scroller)
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  for (const { node, left, top } of scrolls) {
    node.scrollTo({ left, top, behavior: calm ? 'instant' : 'smooth' })
  }
  const end = scrolls.find(({ node }) => node === scroller)
  post('revealed', {
    id,
    found: element !== null,
    rtl: getComputedStyle(element ?? document.body).direction === 'rtl',
    rect: box,
    offset: end ? { x: end.left, y: end.top } : now,
    screen: { width: window.innerWidth, height: window.innerHeight },
  })
  scheduleScrollReport()
})
window.addEventListener('keydown', (event) => event.key === 'Escape' && post('escape'))
if (!onCanvas) {
  let scrollQueued = false
  let posted = { x: 0, y: 0 }
  // Captured, because the scroll of an element in the board does not bubble.
  document.addEventListener(
    'scroll',
    () => {
      if (scrollQueued) return
      scrollQueued = true
      requestAnimationFrame(() => {
        scrollQueued = false
        const next = mainScroll()
        if (next.x === posted.x && next.y === posted.y) return
        posted = next
        post('scroll', next)
      })
    },
    { passive: true, capture: true },
  )
}
window.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() !== 'c' || event.ctrlKey || event.metaKey || event.altKey) return
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('input, textarea, select, [contenteditable]')) return
  post('comment-key')
})
window.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return
  const command = '+='.includes(event.key)
    ? 'zoom-in'
    : '-_'.includes(event.key)
      ? 'zoom-out'
      : null
  if (!command || event.key.length !== 1) return
  event.preventDefault()
  post('zoom-chord', { command })
})
window.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
  if (event.key.toLowerCase() !== 'k') return
  event.preventDefault()
  post('search-chord')
})
window.addEventListener(
  'wheel',
  (event) => {
    const zooms = event.ctrlKey || event.metaKey
    // The frame document already sent a zoom, see `ZOOM_GUARD` in frame-document.ts.
    if (event.defaultPrevented && (zooms || !forwarding)) return
    if (!zooms && !forwarding) {
      if (!onCanvas) return
      const root = document.scrollingElement
      const target = event.target instanceof Element ? event.target : null
      const styleOf = (/** @type {any} */ node) => getComputedStyle(node)
      if (!root || wheelScrolls(target, root, event.deltaX, event.deltaY, styleOf)) return
    }
    event.preventDefault()
    const { deltaX, deltaY, deltaMode, ctrlKey, metaKey, clientX, clientY } = event
    post('wheel', { deltaX, deltaY, deltaMode, ctrlKey, metaKey, clientX, clientY })
  },
  { passive: false },
)
window.addEventListener('error', (event) => onError(event.error ?? event.message, 'window'))

void start()
