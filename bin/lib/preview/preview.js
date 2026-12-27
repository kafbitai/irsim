;(() => {
  'use strict'

  const DATA = window.__IRSIM_PREVIEW__ || {}
  const PAGES = Array.isArray(DATA.pages) ? DATA.pages : []

  const sidebar = document.getElementById('pv-sidebar')
  const main = document.getElementById('pv-main')
  const backdrop = document.getElementById('pv-backdrop')

  /**
   * @param {string} tag
   * @param {Record<string, unknown>} [props]
   * @param {...(Node | string | number | null | undefined | false)} children
   */
  const el = (tag, props, ...children) => {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(props || {})) {
      if (value === undefined || value === null || value === false) continue
      if (key === 'text') node.textContent = String(value)
      else if (key === 'class') node.className = String(value)
      else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value)
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value)
      } else node.setAttribute(key, value === true ? '' : String(value))
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue
      node.append(child instanceof Node ? child : document.createTextNode(String(child)))
    }
    return node
  }

  /** The page that renders a board. `version` is `after`, or `before` for what the site is compared with. */
  const frameUrl = (name, version = 'after') => `${DATA.frames[version]}?board=${encodeURIComponent(name)}`
  const boardHash = (name, pageId) =>
    pageId
      ? `#/board/${encodeURIComponent(pageId)}/${encodeURIComponent(name)}`
      : `#/board/${encodeURIComponent(name)}`
  const pageHash = (id) => `#/page/${encodeURIComponent(id)}`
  const number = (value, fallback) => (Number.isFinite(value) ? value : fallback)
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

  const NOT_LOADED = 'This board did not load. This preview may have a newer version.'
  const live = new Map()
  let activeQueue = null

  /**
   * Maps an iframe's window to its card, so a message is read only from a frame we mounted. A new deployment at
   * the same address removes the frame page of this one, and a browser may keep that 404 for as long as the page
   * itself. So a frame that shows something else is loaded once more, past what the browser keeps.
   */
  const track = (frame, entry) => {
    let again = false
    const register = () => {
      if (frame.contentWindow) live.set(frame.contentWindow, entry)
    }
    frame.addEventListener('load', () => {
      register()
      const page = frame.contentDocument
      // A frame starts as an empty page, which can load after it got its address.
      if (page?.URL === 'about:blank' || page?.querySelector('#irsim-frames, #irsim-root')) return
      if (again) {
        if (entry.gone) entry.gone()
        else entry.error(`${NOT_LOADED} Reload the page.`)
        return
      }
      again = true
      // A page of another origin, such as a login or a network error, cannot be reloaded from here.
      if (page) frame.contentWindow.location.reload()
      else frame.src = frame.getAttribute('src')
    })
    register()
  }

  /**
   * Starts at most `limit` board frames at once, and only frames in view: a browser does not load a
   * frame out of view, so it would hold its place until the timeout.
   */
  const createMountQueue = (limit) => {
    const starts = new Map()
    const waiting = new Set()
    let active = 0
    let watcher = null
    const next = () => {
      for (const card of waiting) {
        if (active >= limit) return
        const start = starts.get(card)
        waiting.delete(card)
        starts.delete(card)
        watcher?.unobserve(card)
        if (!start) continue
        active += 1
        start(() => {
          active -= 1
          next()
        })
      }
    }
    return {
      add(card, start) {
        starts.set(card, start)
        watcher?.observe(card)
      },
      move(card, queue) {
        const start = starts.get(card)
        if (!start) return
        starts.delete(card)
        waiting.delete(card)
        watcher?.unobserve(card)
        queue.add(card, start)
      },
      start(root) {
        watcher = new IntersectionObserver((seen) => {
          for (const { target, isIntersecting } of seen) {
            if (isIntersecting) waiting.add(target)
            else waiting.delete(target)
          }
          next()
        }, { root, rootMargin: '200px' })
        for (const card of starts.keys()) watcher.observe(card)
      },
      stop() {
        watcher?.disconnect()
        watcher = null
        waiting.clear()
      },
      cancel() {
        watcher?.disconnect()
        waiting.clear()
        starts.clear()
      },
    }
  }

  const menuButton = () =>
    el('button', {
      class: 'pv-menu',
      type: 'button',
      'aria-label': 'Show boards',
      onclick: () => document.body.classList.toggle('pv-menu-open'),
    }, '☰')

  const closeMenu = () => document.body.classList.remove('pv-menu-open')

  const chip = (text) => el('span', { class: 'pv-chip', text })

  const report = (() => {
    const node = el('div', { class: 'pv-toast', role: 'status', hidden: true })
    document.body.append(node)
    let timer
    return (message) => {
      node.textContent = message
      node.hidden = false
      clearTimeout(timer)
      timer = setTimeout(() => { node.hidden = true }, 3000)
    }
  })()

  const zoomBar = (onStep, onFit, onActual, onFitMarked) => {
    const label = el('span', { text: '100%' })
    const node = el(
      'div',
      { class: 'pv-zoom' },
      el('button', { type: 'button', 'aria-label': 'Zoom out', text: '−', onclick: () => onStep(1 / 1.2) }),
      label,
      el('button', { type: 'button', 'aria-label': 'Zoom in', text: '+', onclick: () => onStep(1.2) }),
      el('button', { type: 'button', text: 'Fit', onclick: onFit }),
      onFitMarked
        ? el('button', { type: 'button', text: 'Fit changed', onclick: onFitMarked })
        : el('button', { type: 'button', text: '100%', onclick: onActual }),
    )
    return { node, set: (scale) => { label.textContent = `${Math.round(scale * 100)}%` } }
  }

  const boundsOf = (boards) => {
    if (boards.length === 0) return { x: 0, y: 0, width: 960, height: 640 }
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const board of boards) {
      minX = Math.min(minX, number(board.x, 0))
      minY = Math.min(minY, number(board.y, 0) - 28)
      maxX = Math.max(maxX, number(board.x, 0) + number(board.width, 1440))
      maxY = Math.max(maxY, number(board.y, 0) + number(board.height, 900))
    }
    const pad = 32
    return {
      x: minX - pad,
      y: minY - pad,
      width: maxX - minX + pad * 2,
      height: maxY - minY + pad * 2,
    }
  }

  /** From this zoom on, a board in view is live. Below it, its picture is enough, when it has one. */
  const LIVE_SCALE = 0.5

  /** The width and height that a thumbnail has at most, as in `SIZES` of `draw-picture.mjs`. */
  const THUMB = { width: 240, height: 800 }

  /**
   * Loads the images of the boards in view: the thumbnail first, and the sharp picture when the zoom
   * needs it and the view has been still for a moment, so moving over a page loads only thumbnails.
   */
  const createPictures = (scaleOf) => {
    const images = new Map()
    const seen = new Set()
    let timer = 0
    const load = (image, path) => {
      if (image.getAttribute('src') !== path) image.setAttribute('src', path)
    }
    const sharpen = () => {
      const scale = scaleOf() * (window.devicePixelRatio || 1)
      for (const image of seen) {
        const { picture, width, height } = images.get(image)
        // A little over its size a thumbnail still looks right.
        if (scale > 1.25 * Math.min(1, THUMB.width / width, THUMB.height / height)) load(image, picture)
      }
    }
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(sharpen, 200)
    }
    let watcher = null
    return {
      later,
      add: (image, board) => images.set(image, board),
      start(root) {
        watcher = new IntersectionObserver((changes) => {
          for (const { target, isIntersecting } of changes) {
            if (!isIntersecting) seen.delete(target)
            else {
              seen.add(target)
              if (!target.hasAttribute('src')) load(target, images.get(target).thumb)
            }
          }
          later()
        }, { root, rootMargin: '200px' })
        for (const image of images.keys()) watcher.observe(image)
      },
      cancel() {
        watcher?.disconnect()
        clearTimeout(timer)
      },
    }
  }

  const boardCard = (board, bounds, page, queue, pictured, pictures, mark) => {
    const width = number(board.width, 1440)
    const height = number(board.height, 900)
    const title = board.title || board.name
    const frame = el('iframe', { title })
    const veil = el('div', { class: 'pv-veil', text: 'Loading board…' })
    const openBoard = () => { location.hash = boardHash(board.name, page.id) }
    const usePicture = typeof board.picture === 'string'
    const picture = usePicture && el('img', {
      class: 'pv-picture',
      alt: `Open ${title}`,
      decoding: 'async',
      onclick: openBoard,
    })
    const body = el('div', { class: 'pv-body' }, frame, veil, picture)
    const open = el(
      'button',
      {
        type: 'button',
        title: `Open ${board.name}`,
        onclick: openBoard,
      },
      el('span', { class: 'pv-cap-title', text: title }),
      el('span', { class: 'pv-cap-name', text: board.name }),
    )
    const card = el(
      'figure',
      { class: usePicture ? 'pv-frame has-picture' : 'pv-frame' },
      el('figcaption', { class: 'pv-cap' }, el('span', { class: 'pv-cap-state' }), open, mark && el('span', { class: 'hr-tag', 'data-tone': mark.tone, text: mark.label })),
      body,
    )
    if (mark) card.dataset.tone = mark.tone
    card.style.left = `${number(board.x, 0) - bounds.x}px`
    card.style.top = `${number(board.y, 0) - 28 - bounds.y}px`
    card.style.width = `${width}px`
    card.style.height = `${height + 28}px`

    let release = () => {}
    const entry = {
      board,
      frame,
      ready() {
        card.classList.add('is-ready')
        card.classList.remove('is-error')
        release()
      },
      error(message) {
        card.classList.add('is-error')
        card.classList.remove('is-ready')
        veil.textContent = message || 'This board failed to render'
        release()
      },
    }
    track(frame, entry)
    const target = usePicture ? pictured : queue
    if (picture) {
      pictures.add(picture, { ...board, width, height })
      picture.addEventListener('error', () => {
        picture.remove()
        card.classList.remove('has-picture')
        pictured.move(card, queue)
      })
    }
    target.add(card, (done) => {
      let settled = false
      let timer = 0
      release = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        done()
      }
      timer = setTimeout(release, 8000)
      frame.src = frameUrl(board.name)
    })
    return card
  }

  const empty = (message) => el('div', { class: 'pv-empty', text: message })

  /** How much free space is above each board of a page, up to the board over it. */
  const roomsAbove = (boards) => {
    const boxes = boards.map((board) => {
      const x = number(board.x, 0)
      const y = number(board.y, 0)
      return { x, y, right: x + number(board.width, 1440), bottom: y + number(board.height, 900) }
    })
    return boxes.map((box) =>
      boxes.reduce((room, other) => (other.y < box.y && other.x < box.right && other.right > box.x ? Math.min(room, box.y - other.bottom) : room), Infinity),
    )
  }

  /**
   * The canvas of a page. With `marks`, the review of a pull request shows it in `host`: `marks` gives the
   * tone and label of each changed board by name, and the names keep their size at every zoom.
   */
  const renderPage = (page, { host = main, marks } = {}) => {
    const boards = Array.isArray(page.boards) ? page.boards : []
    const bounds = boundsOf(boards)
    const stage = el('div', { class: 'pv-stage' })
    const sizer = el('div', { class: 'pv-sizer' })
    const world = el('div', { class: 'pv-world' })
    world.style.width = `${bounds.width}px`
    world.style.height = `${bounds.height}px`
    const queue = createMountQueue(6)
    // The boards with a picture. This queue runs only while the page is zoomed in.
    const pictured = createMountQueue(6)
    const pictures = createPictures(() => scale)
    const cards = boards.map((board) => boardCard(board, bounds, page, queue, pictured, pictures, marks?.get(board.name)))
    world.append(...cards)
    const rooms = marks && roomsAbove(boards)
    sizer.append(world)
    stage.append(sizer)

    let scale = 1
    let fitted = true
    let live = false

    const apply = () => {
      world.style.transform = `scale(${scale})`
      sizer.style.width = `${bounds.width * scale}px`
      sizer.style.height = `${bounds.height * scale}px`
      zoom.set(scale)
      pictures.later()
      if (rooms) {
        world.style.setProperty('--inverse', String(1 / scale))
        cards.forEach((card, index) => card.classList.toggle('is-unnamed', rooms[index] * scale < 18 || number(boards[index].width, 1440) * scale < 60))
      }
      const next = scale >= LIVE_SCALE
      if (next === live) return
      live = next
      if (live) pictured.start(stage)
      else pictured.stop()
    }

    const fit = () => {
      fitted = true
      const available = stage.clientWidth - 64
      scale = clamp(Math.min(1, available / bounds.width), 0.02, 2)
      apply()
    }

    const step = (factor) => {
      fitted = false
      scale = clamp(scale * factor, 0.02, 2)
      apply()
    }

    const actual = () => {
      fitted = false
      scale = 1
      apply()
    }

    const fitMarked = () => {
      const marked = boundsOf(boards.filter(({ name }) => marks.has(name)))
      fitted = false
      scale = clamp(Math.min(1, stage.clientWidth / marked.width, stage.clientHeight / marked.height), 0.02, 2)
      apply()
      stage.scrollLeft = sizer.offsetLeft + (marked.x - bounds.x + marked.width / 2) * scale - stage.clientWidth / 2
      stage.scrollTop = sizer.offsetTop + (marked.y - bounds.y + marked.height / 2) * scale - stage.clientHeight / 2
    }

    const zoom = zoomBar(step, fit, actual, marks && fitMarked)
    if (marks) zoom.node.lastElementChild.disabled = !boards.some(({ name }) => marks.has(name))

    const bar = marks ? zoom.node : el(
      'div',
      { class: 'pv-bar' },
      menuButton(),
      el('h1', {}, el('span', { text: page.title })),
      chip(`${boards.length} ${boards.length === 1 ? 'board' : 'boards'}`),
      el('span', { class: 'pv-spacer' }),
      zoom.node,
    )

    host.append(bar, stage)
    zoomBy = zoomAt(stage, sizer, step)
    activeQueue = {
      cancel() {
        queue.cancel()
        pictured.cancel()
        pictures.cancel()
      },
    }
    requestAnimationFrame(() => {
      zoom.set(1)
      fit()
      queue.start(stage)
      pictures.start(stage)
    })
    resizeHandlers.push(() => fitted && fit())
  }

  const renderBoard = (entry) => {
    const { board, page } = entry
    const width = number(board.width, 1440)
    const height = number(board.height, 900)
    const title = board.title || board.name
    const stage = el('div', { class: 'pv-board-stage' })
    const sizer = el('div', { class: 'pv-sizer' })
    const world = el('div', { class: 'pv-board-world' })
    world.style.width = `${width}px`
    world.style.height = `${height}px`
    const frame = el('iframe', { src: frameUrl(board.name), title, width: '100%', height: '100%' })
    track(frame, { board, frame, ready() {}, error() {} })
    world.append(frame)
    sizer.append(world)
    stage.append(sizer)

    let scale = 1
    let fitted = true

    const apply = () => {
      world.style.transform = `scale(${scale})`
      sizer.style.width = `${width * scale}px`
      sizer.style.height = `${height * scale}px`
      zoom.set(scale)
    }

    const fit = () => {
      fitted = true
      const availableWidth = stage.clientWidth - 48
      const availableHeight = stage.clientHeight - 48
      scale = clamp(Math.min(1, availableWidth / width, availableHeight / height), 0.02, 2)
      apply()
    }

    const step = (factor) => {
      fitted = false
      scale = clamp(scale * factor, 0.02, 2)
      apply()
    }

    const actual = () => {
      fitted = false
      scale = 1
      apply()
    }

    const zoom = zoomBar(step, fit, actual)

    const bar = el(
      'div',
      { class: 'pv-bar' },
      menuButton(),
      el('a', { class: 'pv-back', href: pageHash(page.id) }, '← ', page.title),
      el('h1', { text: title }),
      chip(board.name),
      chip(`${width} × ${height}`),
      el('span', { class: 'pv-spacer' }),
      el('a', {
        class: 'pv-frame-link',
        href: frameUrl(board.name),
        target: '_blank',
        rel: 'noopener',
        text: 'Open frame',
      }),
      zoom.node,
    )

    main.append(bar, stage)
    zoomBy = zoomAt(stage, sizer, step)
    requestAnimationFrame(() => {
      zoom.set(1)
      fit()
    })
    resizeHandlers.push(() => fitted && fit())
  }

  let resizeHandlers = []
  /** Zooms the view on screen, from Ctrl and the wheel over the page or inside a frame of it. */
  let zoomBy = null
  const onZoomWheel = (event, x, y) => {
    const lines = event.deltaMode === 1 ? 16 : 1
    zoomBy?.(Math.exp(-clamp(event.deltaY * lines, -60, 60) * 0.005), x, y)
  }
  const zoomOnWheel = (node) => node.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    onZoomWheel(event, event.clientX, event.clientY)
  }, { passive: false })
  zoomOnWheel(main)

  /** Changes the scale and keeps the point of the content under (x, y) in its place. */
  const zoomAt = (stage, sizer, step) => (factor, x, y) => {
    const before = sizer.getBoundingClientRect()
    step(factor)
    const after = sizer.getBoundingClientRect()
    stage.scrollLeft += after.left + ((x - before.left) * after.width) / before.width - x
    stage.scrollTop += after.top + ((y - before.top) * after.height) / before.height - y
  }

  const route = () => {
    const raw = location.hash.replace(/^#\/?/, '')
    const slash = raw.indexOf('/')
    const kind = slash === -1 ? raw : raw.slice(0, slash)
    const parts = (slash === -1 ? '' : raw.slice(slash + 1)).split('/').map(decodeURIComponent)
    if (kind === 'board') {
      const item =
        parts.length >= 2
          ? boardByPage.get(`${parts[0]}\0${parts[1]}`)
          : boardIndex.get(parts[0])
      if (item) return { view: 'board', name: item.board.name, entry: item }
    }
    if (kind === 'page') {
      const page = PAGES.find((candidate) => candidate.id === parts[0])
      if (page) return { view: 'page', page }
    }
    return { view: 'page', page: PAGES[0] }
  }

  const activePageId = (next) =>
    next.view === 'board' ? next.entry.page.id : next.page ? next.page.id : null

  const setActive = (next) => {
    const pageId = activePageId(next)
    for (const [id, row] of pageRows) row.classList.toggle('is-active', id === pageId)
    for (const item of entries) {
      item.row.classList.toggle('is-active', next.view === 'board' && item === next.entry)
    }
  }

  /** Ends what the view on screen has running, before another one takes its place. */
  const leaveView = () => {
    if (activeQueue) {
      activeQueue.cancel()
      activeQueue = null
    }
    live.clear()
    resizeHandlers = []
    zoomBy = null
  }

  const render = () => {
    leaveView()
    closeMenu()
    const next = route()
    setActive(next)
    main.replaceChildren()
    if (!PAGES.length) {
      main.append(empty('No pages: add boards to the design folder and run irsim build first.'))
      return
    }
    if (next.view === 'board') renderBoard(next.entry)
    else if (next.page) renderPage(next.page)
    else main.append(empty('No page found.'))
  }

  const nav = el('nav', { class: 'pv-nav' })
  const search = el('input', {
    class: 'pv-search',
    type: 'search',
    placeholder: 'Filter boards',
    'aria-label': 'Filter boards',
  })
  const boardCount = PAGES.reduce((sum, page) => sum + (page.boards || []).length, 0)
  const brand = el(
    'div',
    { class: 'pv-brand' },
    el('div', { class: 'pv-title', text: DATA.title || 'irsim preview' }),
    el('div', {
      class: 'pv-meta',
      text: `${PAGES.length} ${PAGES.length === 1 ? 'page' : 'pages'} · ${boardCount} ${boardCount === 1 ? 'board' : 'boards'}`,
    }),
  )
  sidebar.append(brand, search, nav)

  const pageRows = new Map()
  const entries = []
  const boardIndex = new Map()
  const boardByPage = new Map()

  for (const page of PAGES) {
    const row = el(
      'button',
      { class: 'pv-page-row', type: 'button', onclick: () => { location.hash = pageHash(page.id) } },
      el('span', { text: page.title }),
      el('span', { class: 'pv-count', text: String((page.boards || []).length) }),
    )
    nav.append(row)
    pageRows.set(page.id, row)
    for (const board of page.boards || []) {
      const boardRow = el(
        'button',
        {
          class: 'pv-board-row',
          type: 'button',
          onclick: () => { location.hash = boardHash(board.name, page.id) },
        },
        el('span', { class: 'pv-board-label', text: board.title || board.name }),
        el('span', { class: 'pv-board-name', text: board.name }),
      )
      nav.append(boardRow)
      const item = { page, board, row: boardRow }
      entries.push(item)
      if (!boardIndex.has(board.name)) boardIndex.set(board.name, item)
      boardByPage.set(`${page.id}\0${board.name}`, item)
    }
  }

  search.addEventListener('input', () => {
    const query = search.value.trim().toLowerCase()
    const visible = new Set()
    for (const item of entries) {
      const matches =
        !query ||
        String(item.board.title || '').toLowerCase().includes(query) ||
        item.board.name.toLowerCase().includes(query)
      item.row.style.display = matches ? '' : 'none'
      if (matches) visible.add(item.page.id)
    }
    for (const [id, row] of pageRows) row.style.display = visible.has(id) ? '' : 'none'
  })

  backdrop.addEventListener('click', closeMenu)

  let review = null
  window.addEventListener('hashchange', () => (review ? review.render() : render()))
  window.addEventListener('resize', () => {
    for (const handler of resizeHandlers) handler()
  })

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return
    const data = event.data
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return
    const item = live.get(event.source)
    if (!item) return
    if (data.type === 'navigate') {
      const target = data.details && data.details.target
      const destination = typeof target === 'string' ? boardIndex.get(target) : undefined
      if (!destination && review?.openRemoved(target)) return
      if (typeof target === 'string' && destination) {
        location.hash = boardHash(destination.board.name, destination.page.id)
      } else if (typeof target === 'string') {
        report(`No board named ${target}`)
      }
      return
    }
    if (data.type === 'open-url') {
      const href = data.details && data.details.href
      if (typeof href === 'string' && /^(?:https?:|mailto:|tel:)/i.test(href)) {
        window.open(href, '_blank', 'noopener')
      }
      return
    }
    if (data.type === 'wheel') {
      const { frame } = item
      const box = frame.getBoundingClientRect()
      const scale = box.width / (frame.offsetWidth || 1)
      const { clientX, clientY } = data.details
      onZoomWheel(data.details, box.left + clientX * scale, box.top + clientY * scale)
      return
    }
    if (data.type === 'search-chord') review?.search()
    else if (data.type === 'ready') item.ready(data.details)
    else if (data.type === 'error') item.error(data.details && data.details.message)
  })

  /** The site of a pull request opens on what changed. Without `changes.json` it is the plain viewer. */
  const start = async () => {
    if (!DATA.review || !window.irsimReview) return render()
    try {
      const response = await fetch(DATA.changes)
      if (!response.ok) throw new Error(String(response.status))
      review = window.irsimReview({
        changes: await response.json(),
        title: DATA.title || 'irsim preview',
        pages: PAGES,
        el,
        number,
        track,
        createMountQueue,
        renderPage,
        zoomOnWheel,
        leaveView,
        boardHash,
        pageHash,
        frameUrl,
        notLoaded: NOT_LOADED,
        oldPictures: DATA.old ?? {},
        entryOf: (pageId, name) => (pageId === undefined ? boardIndex.get(name) : boardByPage.get(`${pageId}\0${name}`)),
        onResize: (handler) => resizeHandlers.push(handler),
        onLeave: (cancel) => { activeQueue = { cancel } },
      })
      review.render()
    } catch (error) {
      review = null
      render()
      report(`The changes did not load: ${error.message}`)
    }
  }
  void start()

  if (location.protocol === 'file:') {
    report('Serve this folder over HTTP: browsers block the board modules on file://')
  }
})()
