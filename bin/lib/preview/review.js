/**
 * The review of a pull request: the site opens on what changed, old next to new. `preview.js` starts
 * it when the site was exported with a base, and gives it the helpers and the page canvas.
 * The boards `HostedReview*` in `design/` draw it.
 */
window.irsimReview = (kit) => {
  'use strict'

  const { changes, title, pages, el, number, track, createMountQueue, renderPage, zoomOnWheel, leaveView, boardHash, pageHash, frameUrl, notLoaded, oldPictures, entryOf, onResize, onLeave } = kit

  const SVG = 'http://www.w3.org/2000/svg'
  const BLINK_MS = 800
  const SETTLE_MS = 15_000
  const POINT_MS = 150
  const compared = changes.status === 'compared'
  const list = (value) => (compared && Array.isArray(value) ? value : [])
  const STATUS = {
    changed: { label: 'Changed', tone: 'changed' },
    renamed: { label: 'Renamed', tone: 'changed' },
    new: { label: 'New', tone: 'new' },
    removed: { label: 'Removed', tone: 'removed' },
    reached: { label: 'Uses an edited part', tone: 'reached' },
  }
  const GROUPS = ['changed', 'renamed', 'new', 'removed']

  const icon = (...paths) => {
    const node = document.createElementNS(SVG, 'svg')
    for (const [key, value] of Object.entries({ width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) node.setAttribute(key, value)
    for (const d of paths) {
      const path = document.createElementNS(SVG, 'path')
      path.setAttribute('d', d)
      node.append(path)
    }
    return node
  }
  const searchIcon = () => icon('M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z', 'm21 21-4.3-4.3')
  const button = (props, ...children) => el('button', { type: 'button', ...props }, ...children)
  const counted = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
  const titleOf = (board) => board.title || board.name

  // What changed. A board that inherited its change has the size it had before, or it would count as edited.
  const items = new Map()
  const versionOf = (side, version) => side && {
    ...side,
    frame: frameUrl(side.name, version),
    pictures: version === 'before' ? oldPictures[side.name] : entryOf(undefined, side.name)?.board,
  }
  const add = (status, old, current, why = []) => {
    const before = versionOf(old, 'before')
    const after = versionOf(current, 'after')
    const { name, page } = after ?? before
    items.set(name, { name, title: titleOf(after ?? before), page, status, before, after, changes: why })
  }
  for (const { before, after, changes: why } of list(changes.changed)) add('changed', before, after, why)
  for (const { before, after, changes: why } of list(changes.renamed)) add('renamed', before, after, why)
  for (const after of list(changes.added)) add('new', undefined, after)
  for (const before of list(changes.removed)) if (!items.has(before.name)) add('removed', before)
  const files = list(changes.reached?.files)
  for (const { causes, boards } of files) {
    for (const name of boards) {
      const known = items.get(name)
      if (known?.status === 'reached') known.changes.push(...causes)
      const entry = known ? undefined : entryOf(undefined, name)
      if (!entry) continue
      const { width, height } = entry.board
      const side = { name, title: entry.board.title, page: entry.page.id, width: number(width, 1440), height: number(height, 900) }
      add('reached', side, side, [...causes])
    }
  }

  const order = new Map()
  for (const page of pages) for (const board of page.boards ?? []) if (!order.has(board.name)) order.set(board.name, order.size)
  const sorted = [...items.values()].sort((a, b) => (order.get(a.name) ?? Infinity) - (order.get(b.name) ?? Infinity))
  const edited = GROUPS.map((status) => ({ status, ...STATUS[status], items: sorted.filter((item) => item.status === status) })).filter((group) => group.items.length > 0)
  const editedCount = edited.reduce((sum, group) => sum + group.items.length, 0)
  const reachedItems = sorted.filter(({ status }) => status === 'reached')
  const unchanged = number(changes.unchanged, 0)
  const pageTitle = (id) => pages.find((page) => page.id === id)?.title ?? ''

  const base = changes.base ?? {}
  const commit = String(base.commit ?? '').slice(0, 7)
  const branch = /^[0-9a-f]{40}$/.test(base.ref ?? '') ? '' : String(base.ref ?? '').replace(/^(?:refs\/(?:heads|remotes)\/)?(?:origin\/)?/, '')
  const against = [branch, commit].filter(Boolean).join(', ')
  const baseName = branch || commit

  const causeName = (cause) => cause.name ?? cause.path
  const NAMED = 4
  const named = (one, many, names) => {
    if (names.length === 0) return []
    if (names.length === 1) return [`${one} ${names[0]}`]
    const rest = names.length - NAMED
    return rest > 0 ? [`${many} ${names.slice(0, NAMED).join(', ')} and ${rest} more`] : [`${many} ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`]
  }
  /** Why a board is in the list, in the words of the change view of the canvas. */
  const whyOf = ({ status, before, after, changes: why }) => {
    if (status === 'new') return baseName ? `Not on ${baseName}` : 'It is new'
    if (status === 'removed') return baseName ? `Only on ${baseName}` : 'It was removed'
    const has = (kind) => why.some((change) => change.kind === kind)
    const size = (side) => `${side.width} x ${side.height}`
    const parts = [
      ...(status === 'renamed' ? [`was ${before.name}`] : []),
      ...(has('source') ? ['its own file'] : []),
      ...(has('board') ? ['the board file it shows'] : []),
      ...(has('title') ? ['its title'] : []),
      ...(has('props') ? ['its props'] : []),
      ...(has('frame') ? [size(before) === size(after) ? 'its device' : `its size, from ${size(before)} to ${size(after)}`] : []),
      ...(has('variant') ? ['its variant label'] : []),
      ...named('the imported board', 'the imported boards', why.filter(({ kind }) => kind === 'import').map(causeName)),
      ...named('the shared file', 'the shared files', why.filter(({ kind }) => kind === 'shared').map(causeName)),
    ]
    const text = parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
  }

  const changesHash = (name) => (name === undefined ? '#/changes' : `#/changes/${encodeURIComponent(name)}`)
  const compareHash = (name) => `#/compare/${encodeURIComponent(name)}`
  const removedHash = (name) => `#/removed/${encodeURIComponent(name)}`
  /** `all`: also the boards that nobody edited. */
  let include = 'edited'
  let feedTop = 0
  const opened = new Set()
  const isMarked = (item) => item !== undefined && (item.status !== 'reached' || include === 'all')

  const tag = (item) => el('span', { class: 'hr-tag', 'data-tone': item ? STATUS[item.status].tone : 'none', text: item ? STATUS[item.status].label : 'Not changed' })
  const segments = (label, options, value, onPick) => {
    const buttons = options.map(([id, text]) => button({ onclick: () => onPick(id), text }))
    const set = (next) => options.forEach(([id], index) => buttons[index].setAttribute('aria-pressed', String(id === next)))
    set(value)
    return { node: el('div', { class: 'hr-seg', role: 'group', 'aria-label': label }, buttons), set }
  }

  // The parts that stay while the view changes.
  const searchLabel = `Search all ${counted(order.size, 'board')}`
  const views = segments('Show', [['changes', 'Changes'], ['all', 'All boards']], 'changes', (id) => {
    location.hash = id === 'all' ? '#/all' : changesHash()
  })
  const note = () => el('span', { class: 'hr-note', text: compared ? `Compared with ${against}` : 'Nothing to compare with' })
  const head = el(
    'header',
    { class: 'hr-head' },
    el('h1', { class: 'hr-title', dir: 'auto', text: title }),
    el('span', { class: 'hr-phone-only hr-against' }, note()),
    el('span', { class: 'hr-grow' }),
    views.node,
    button({ class: 'hr-find', 'aria-keyshortcuts': 'Control+K Meta+K', onclick: () => openSearch() }, searchIcon(), el('span', { class: 'hr-cut', text: searchLabel }), el('span', { class: 'hr-key hr-wide-only', text: 'Ctrl K' })),
    el('span', { class: 'hr-grow' }),
    el('span', { class: 'hr-wide-only' }, note()),
  )
  const nav = el('nav', { class: 'hr-list', 'aria-label': 'Changed boards' })
  const body = el('div', { class: 'hr-body' })
  const root = el('div', { class: 'hr', lang: 'en', dir: 'ltr' })
  document.getElementById('pv-app').replaceWith(root)
  document.getElementById('pv-backdrop')?.remove()
  zoomOnWheel(root)
  const isPhone = () => window.matchMedia('(max-width: 860px)').matches

  const includeSwitch = () =>
    segments('Which boards', [['edited', `Edited ${editedCount}`], ['all', `All affected ${editedCount + reachedItems.length}`]], include, (id) => {
      if (include === id) return
      include = id
      // The feed stays where it is, also when the address names a board.
      render(true)
    }).node

  const heading = (label, count) => el('h2', { class: 'hr-h' }, el('span', { text: label }), count !== undefined && el('span', { text: String(count) }))
  const causeLabel = ({ causes }) => (causes.length === 1 ? causeName(causes[0]) : `${causeName(causes[0])} and ${causes.length - 1} more`)
  const rows = new Map()
  const drawList = () => {
    rows.clear()
    nav.replaceChildren(includeSwitch())
    for (const group of edited) {
      nav.append(heading(group.label, group.items.length))
      for (const item of group.items) {
        const row = button({ class: 'hr-item', title: item.name, onclick: () => goTo(changesHash(item.name)) }, el('span', { class: 'hr-dot', 'data-tone': group.tone }), el('span', { class: 'hr-cut', dir: 'auto', text: item.title }))
        rows.set(item.name, row)
        nav.append(row)
      }
    }
    if (include === 'all' && files.length > 0) {
      nav.append(heading('Changed through another file', reachedItems.length))
      files.forEach((file, index) => {
        nav.append(button({ class: 'hr-item', title: file.causes.map(causeName).join('\n'), onclick: () => {
          opened.add(index)
          goTo(changesHash(`file:${index}`))
        } }, el('span', { class: 'hr-dot', 'data-tone': 'reached' }), el('span', { class: 'hr-cut', text: causeLabel(file) }), el('span', { class: 'hr-small', text: counted(file.boards.length, 'board') })))
      })
    }
    if (unchanged > 0) nav.append(el('p', { class: 'hr-hint', text: `${counted(unchanged, 'board')} did not change. Find ${unchanged === 1 ? 'it' : 'them'} with search or in All boards.` }))
    if (include === 'edited' && reachedItems.length > 0) {
      const one = reachedItems.length === 1
      nav.append(el('p', { class: 'hr-hint', text: `${one ? '1 more board was' : `${reachedItems.length} more boards were`} not edited, but ${one ? 'shows' : 'show'} a part or a style that was.` }))
    }
  }
  const setCurrent = (name) => {
    for (const [key, row] of rows) {
      const on = key === name
      if (on && row.getAttribute('aria-current') !== 'true') row.scrollIntoView({ block: 'nearest' })
      if (on) row.setAttribute('aria-current', 'true')
      else row.removeAttribute('aria-current')
    }
  }
  /** Goes to an address, also when it is the one on screen: the feed can be scrolled away from it. */
  const goTo = (hash) => {
    if (location.hash === hash) render()
    else location.hash = hash
  }

  const message = (heading, text, action) =>
    el('main', { class: 'hr-msg' }, el('span', { class: 'hr-msg-title', text: heading }), el('span', { class: 'hr-msg-text', text }), action && button({ class: 'hr-btn', text: action.label, onclick: action.run }))

  /** How many pixels wide a picture is. `width` and `height` are the most it has, as in `sizesOf` of `draw-picture.mjs`. */
  const pictureWidth = (side, width, height) => Math.round(side.width * Math.min(1, width / side.width, height / side.height))

  /**
   * One version of a board in a box of the size `resize` gives. The frame exists only while it is mounted, and
   * until it is ready the box shows the picture of the board, when the site has one. `onNoPicture` runs when that
   * picture does not load. With `usable`, the frame starts when somebody points at the picture or chooses it.
   */
  const liveFrame = (side, label, { usable = false, onNoPicture = () => {} } = {}) => {
    const { picture, large } = side.pictures ?? {}
    const veil = el('div', { class: 'hr-veil' })
    const box = el('div', { class: 'hr-frame' }, veil)
    const image = picture && el('img', { class: 'hr-picture', alt: '', decoding: 'sync', loading: 'lazy', src: picture, srcset: large && `${picture} ${pictureWidth(side, 720, 2400)}w, ${large} ${pictureWidth(side, 1440, 4800)}w` })
    const use = image && usable && button({ class: 'hr-use', 'aria-label': `Use ${titleOf(side)}, ${label}` })
    let frame = null
    let scale = 1
    let wait
    let hasPicture = Boolean(image)
    const cover = (text = '', tone = '', ...more) => {
      veil.hidden = false
      veil.className = `hr-veil ${tone}`
      veil.replaceChildren(text, ...more)
    }
    const place = () => {
      if (frame) Object.assign(frame.style, { width: `${side.width}px`, height: `${side.height}px`, transform: `scale(${scale})` })
    }
    const unmount = () => {
      clearTimeout(wait)
      frame?.remove()
      frame = null
      cover()
      veil.hidden = hasPicture
      // Moving a button that is there already would take the keyboard focus from it.
      if (hasPicture && image.parentNode !== box) veil.before(image, ...(use ? [use] : []))
    }
    const mount = (done = () => {}) => {
      unmount()
      const timer = setTimeout(() => {
        if (frame === mounted && !veil.hidden) cover('Still loading')
        done()
      }, 8000)
      const settle = () => {
        clearTimeout(timer)
        done()
      }
      const mounted = el('iframe', { title: `${titleOf(side)}, ${label}` })
      frame = mounted
      place()
      const stop = (...content) => {
        if (frame === mounted) {
          // What is under the message would show at its round corners.
          mounted.style.visibility = 'hidden'
          image?.remove()
          use?.remove()
          cover(...content)
        }
        settle()
      }
      track(frame, {
        frame,
        ready() {
          if (frame === mounted) {
            veil.hidden = true
            const chosen = use && document.activeElement === use
            image?.remove()
            use?.remove()
            if (chosen) mounted.focus()
          }
          settle()
        },
        error: (text) => stop(text || 'This board failed to render', 'is-error'),
        gone: () => stop(el('span', { text: notLoaded }), '', button({ class: 'hr-btn', text: 'Reload', onclick: () => location.reload() })),
      })
      frame.src = side.frame
      box.prepend(frame)
    }
    image?.addEventListener('error', () => {
      if (!hasPicture) return
      hasPicture = false
      image.remove()
      use?.remove()
      if (frame) return
      cover()
      onNoPicture()
    })
    if (use) {
      const start = () => frame ?? mount()
      use.addEventListener('click', start)
      // Passing over a card while the page scrolls does not start it.
      use.addEventListener('pointerenter', ({ pointerType }) => {
        if (pointerType === 'mouse') wait = setTimeout(start, POINT_MS)
      })
      use.addEventListener('pointerleave', () => clearTimeout(wait))
    }
    unmount()
    return {
      node: box,
      hasPicture: () => hasPicture,
      resize(next) {
        scale = next
        box.style.width = `${side.width * scale}px`
        box.style.height = `${side.height * scale}px`
        image?.setAttribute('sizes', `${Math.round(side.width * scale)}px`)
        place()
      },
      mount,
      unmount,
    }
  }

  const compareLink = (item) => el('a', { class: 'hr-btn', href: compareHash(item.name), 'aria-label': `Compare ${item.title}`, text: 'Compare' })
  const openLink = (item) => el('a', { class: 'hr-btn', href: item.after ? boardHash(item.name, item.after.page ?? undefined) : removedHash(item.name), 'aria-label': `Open ${item.title}`, text: 'Open' })
  const nameOf = (item) => el('h2', { class: 'hr-name', dir: 'auto', title: item.name, text: item.title })

  /** The feed on screen, so a click in the list scrolls it and does not load its frames again. */
  let feed = null
  const drawFeed = (target) => {
    const node = el('main', { class: 'hr-feed', 'aria-label': 'Changes' })
    const queue = createMountQueue(4)
    const anchors = new Map()
    const pairs = []
    const starts = new Map()
    node.append(el('div', { class: 'hr-phone-only hr-switch' }, includeSwitch()))
    for (const item of edited.flatMap((group) => group.items)) {
      const sides = [item.before && { side: item.before, label: 'Before' }, item.after && { side: item.after, label: 'After' }].filter(Boolean)
      const frames = sides.map(({ side, label }) => {
        const frame = liveFrame(side, label, { usable: true, onNoPicture: () => queue.add(frame.node, frame.mount) })
        return { ...frame, label }
      })
      const pair = el('div', { class: 'hr-pair' }, frames.map((frame) => el('div', { class: 'hr-side' }, el('span', { class: 'hr-small', text: frame.label }), frame.node)))
      const card = el(
        'article',
        { class: 'hr-card', 'aria-label': item.title },
        el('div', { class: 'hr-top' }, nameOf(item), tag(item), el('span', { class: 'hr-note hr-cut hr-wide-only', title: whyOf(item), text: whyOf(item) }), el('span', { class: 'hr-grow hr-phone-only' }), item.before && item.after ? compareLink(item) : openLink(item)),
        pair,
      )
      node.append(card)
      anchors.set(item.name, card)
      pairs.push({ widest: Math.max(...sides.map(({ side }) => side.width)), frames })
      for (const frame of frames) {
        starts.set(frame.node, frame)
        if (!frame.hasPicture()) queue.add(frame.node, frame.mount)
      }
    }
    if (include === 'all' && files.length > 0) {
      const section = el('section', { class: 'hr-card', 'aria-label': 'Changed through another file' }, el('div', { class: 'hr-intro' }, el('h2', { class: 'hr-name', text: 'Changed through another file' }), el('span', { class: 'hr-intro-text', text: 'Nobody edited these boards. They show a part or a style that changed.' })))
      files.forEach((file, index) => {
        const boards = el('div', {})
        const toggle = button({ class: 'hr-btn' })
        const show = () => {
          const open = opened.has(index)
          toggle.textContent = open ? 'Hide' : 'Show'
          toggle.setAttribute('aria-expanded', String(open))
          toggle.setAttribute('aria-label', `${open ? 'Hide' : 'Show'} the boards of ${causeLabel(file)}`)
          boards.replaceChildren(...(open ? file.boards.flatMap((name) => {
            const item = items.get(name)
            return item ? [el('div', { class: 'hr-row is-child' }, el('span', { class: 'hr-cut', dir: 'auto', title: name, text: item.title }), compareLink(item))] : []
          }) : []))
        }
        toggle.addEventListener('click', () => {
          if (!opened.delete(index)) opened.add(index)
          show()
        })
        show()
        const row = el('div', { class: 'hr-row' }, el('span', { class: 'hr-cut hr-strong', title: file.causes.map(causeName).join('\n'), text: causeLabel(file) }), el('span', { class: 'hr-note', text: counted(file.boards.length, 'board') }), toggle)
        section.append(row, boards)
        anchors.set(`file:${index}`, { scrollIntoView: (options) => row.scrollIntoView(options), show, offsetTop: 0 })
      })
      node.append(section)
    }
    body.append(node)

    const layout = () => {
      const pair = node.querySelector('.hr-pair')
      if (!pair) return
      const style = getComputedStyle(pair)
      const width = pair.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const space = style.flexDirection === 'column' ? width : (width - parseFloat(style.columnGap)) / 2
      for (const { widest, frames } of pairs) for (const frame of frames) frame.resize(Math.min(1, space / widest))
    }
    layout()
    onResize(layout)
    // A frame that is far away gives its memory back, and loads again when it comes near.
    const far = new IntersectionObserver((seen) => {
      for (const { target: box, isIntersecting } of seen) {
        const frame = starts.get(box)
        if (isIntersecting || !box.querySelector('iframe')) continue
        frame.unmount()
        if (!frame.hasPicture()) queue.add(box, frame.mount)
      }
    }, { root: node, rootMargin: '4000px' })
    for (const box of starts.keys()) far.observe(box)
    let queued = false
    const follow = () => {
      queued = false
      feedTop = node.scrollTop
      const top = node.getBoundingClientRect().top + 80
      let current = null
      for (const [name, card] of anchors) if (card instanceof Element && (current === null || card.getBoundingClientRect().top <= top)) current = name
      setCurrent(current)
    }
    node.addEventListener('scroll', () => {
      if (queued) return
      queued = true
      requestAnimationFrame(() => node.isConnected && follow())
    })
    const show = (name) => {
      const anchor = anchors.get(name)
      anchor?.show?.()
      if (anchor) anchor.scrollIntoView({ block: 'start' })
      follow()
      if (anchor && rows.has(name)) setCurrent(name)
    }
    if (target === undefined) {
      node.scrollTop = feedTop
      follow()
    } else show(target)
    queue.start(node)
    onLeave(() => {
      queue.cancel()
      far.disconnect()
    })
    feed = { include, show }
  }

  let lastPage
  const drawCanvas = (wanted) => {
    const marks = new Map([...items].filter(([, item]) => item.after && isMarked(item)).map(([name, { status }]) => [name, STATUS[status]]))
    const markedOn = (page) => (page.boards ?? []).filter(({ name }) => marks.has(name)).length
    const most = pages.reduce((best, page) => (markedOn(page) > markedOn(best) ? page : best), pages[0])
    const page = pages.find(({ id }) => id === wanted) ?? pages.find(({ id }) => id === lastPage) ?? most
    lastPage = page.id
    const select = el('select', { class: 'hr-btn hr-select', 'aria-label': 'Page', onchange: () => { location.hash = pageHash(select.value) } }, pages.map((item) => {
      const count = markedOn(item)
      return el('option', { value: item.id, text: count > 0 ? `${item.title} · ${count} changed` : item.title })
    }))
    select.value = page.id
    const host = el('div', { class: 'hr-canvas' })
    body.append(el('main', { class: 'hr-one', 'aria-label': 'All boards' }, el('div', { class: 'hr-bar' }, el('span', { class: 'hr-select-box' }, select, icon('m6 9 6 6 6-6')), el('span', { class: 'hr-note', text: counted((page.boards ?? []).length, 'board') })), host))
    renderPage(page, { host, marks })
  }

  /** One board, live: a board from the search or the canvas, or a removed one. */
  const drawOne = (side, item) => {
    const frame = liveFrame(side, item?.after ? 'After' : 'Before')
    const stage = el('div', { class: 'hr-stage' }, frame.node)
    const where = pageTitle(side.page)
    body.append(el(
      'main',
      { class: 'hr-one' },
      el('div', { class: 'hr-bar' }, el('a', { class: 'hr-btn', href: changesHash(), text: 'Back to changes' }), el('h2', { class: 'hr-name', dir: 'auto', title: side.name, text: titleOf(side) }), tag(item), where && el('span', { class: 'hr-note hr-cut hr-wide-only', text: `Page ${where}` }), item?.before && item.after && el('span', { class: 'hr-grow' }), item?.before && item.after && compareLink(item)),
      stage,
    ))
    const layout = () => frame.resize(Math.max(0.02, Math.min(1, (stage.clientWidth - 32) / side.width, (stage.clientHeight - 32) / side.height)))
    layout()
    onResize(layout)
    frame.mount()
  }

  let compareView = 'toggle'
  /** Both versions in the same place. The state boards `HostedReviewCompare*` draw it. */
  const drawCompare = (item) => {
    let side = 'after'
    let fade = 50
    let blinking = 0
    const { before, after } = item
    const width = Math.max(before.width, after.width)
    const height = Math.max(before.height, after.height)
    const reports = new Map()
    const box = el('div', { class: 'hr-frame ch-frame' })
    const stage = el('div', { class: 'ch-space' }, box)
    const corner = el('span', { class: 'ch-corner' })
    const status = el('div', { class: 'hr-veil', role: 'status', text: 'Rendering both versions' })
    const layers = {}
    let timer

    const versions = segments('Version', [['before', 'Before'], ['after', 'After']], side, (id) => { side = id; show() })
    const slider = el('input', { type: 'range', min: 0, max: 100, 'aria-label': 'Fade from before to after', oninput: () => { stopBlink(); fade = Number(slider.value); show() } })
    const percent = el('span', { class: 'ch-percent' })
    const blink = button({ class: 'hr-btn', onclick: () => {
      if (blinking) {
        stopBlink()
        fade = 100
      } else {
        fade = 0
        blinking = setInterval(() => { fade = fade < 50 ? 100 : 0; show() }, BLINK_MS)
      }
      show()
    } })
    const stopBlink = () => {
      clearInterval(blinking)
      blinking = 0
    }
    const toggleTools = el('div', { class: 'ch-tools' }, versions.node, el('span', { class: 'hr-small hr-wide-only', text: 'Press B to switch' }))
    const fadeTools = el('div', { class: 'ch-tools' }, el('span', { text: 'Before' }), slider, el('span', { text: 'After' }), percent, blink)
    const pickView = (id) => {
      stopBlink()
      compareView = id
      show()
    }
    const VIEWS = [['toggle', 'Before / After'], ['fade', 'Fade']]
    const viewSwitches = [segments('View', VIEWS, compareView, pickView), segments('View', VIEWS, compareView, pickView)]
    const settled = () => reports.size === 2
    const show = () => {
      const fading = compareView === 'fade'
      for (const view of viewSwitches) view.set(compareView)
      versions.set(side)
      const opacity = fading ? { before: fade === 100 ? 0 : 1, after: fade / 100 } : { before: side === 'before' ? 1 : 0, after: side === 'after' ? 1 : 0 }
      for (const key of ['before', 'after']) {
        layers[key].style.opacity = opacity[key]
        layers[key].setAttribute('aria-hidden', String(opacity[key] === 0))
      }
      corner.textContent = side === 'after' ? 'After' : 'Before'
      corner.hidden = fading || !settled()
      toggleTools.hidden = fading || !settled()
      fadeTools.hidden = !fading || !settled()
      slider.value = String(fade)
      slider.setAttribute('aria-valuetext', `${fade}% after`)
      percent.textContent = `${fade}%`
      blink.textContent = blinking ? 'Stop' : 'Blink'
      blink.setAttribute('aria-pressed', String(blinking !== 0))
    }

    const failureOf = (old, current) => {
      if (old.error) return ['The old version did not render', `${old.error}${current.error ? '' : ' The new version renders.'}`]
      if (current.error) return ['The new version did not render', `${current.error} The old version renders.`]
      const lost = old.missing.filter((name) => !current.missing.includes(name))
      return lost.length === 0 ? null : ['The old version did not render', `${lost.join(', ')}, which it imports, ${lost.length === 1 ? 'is' : 'are'} missing in the version you compare with. The new version renders.`]
    }
    const settle = (key, result) => {
      if (reports.has(key)) return
      reports.set(key, result)
      if (!settled()) return
      clearTimeout(timer)
      status.hidden = true
      const failure = failureOf(reports.get('before'), reports.get('after'))
      if (failure) {
        const again = button({ class: 'hr-btn', text: 'Try again', onclick: start })
        stage.replaceChildren(el('div', { class: 'hr-msg', role: 'status' }, el('span', { class: 'hr-msg-title', text: failure[0] }), el('span', { class: 'hr-msg-text', text: failure[1] }), again))
        reports.clear()
      }
      show()
    }
    const strips = [
      after.width !== before.width && { edge: 'right', size: Math.abs(after.width - before.width), grew: after.width > before.width },
      after.height !== before.height && { edge: 'bottom', size: Math.abs(after.height - before.height), grew: after.height > before.height },
    ].filter(Boolean).map((strip) => {
      const text = `Only in the ${strip.grew ? 'new' : 'old'} version: ${strip.size} px ${strip.edge === 'right' ? 'on the right' : 'at the bottom'}`
      return { ...strip, text, node: el('div', { class: 'ch-strip', 'data-edge': strip.edge, title: text }) }
    })
    const layout = () => {
      const phone = isPhone()
      const room = { width: stage.clientWidth, height: phone ? window.innerHeight * 0.5 : stage.clientHeight }
      const scale = Math.max(0.02, Math.min(1, room.width / width, room.height / height))
      box.style.width = `${width * scale}px`
      box.style.height = `${height * scale}px`
      for (const [key, size] of [['before', before], ['after', after]]) {
        if (layers[key]) Object.assign(layers[key].style, { width: `${size.width}px`, height: `${size.height}px`, transform: `scale(${scale})` })
      }
      for (const { node, edge, size, text } of strips) {
        const px = size * scale
        node.style[edge === 'right' ? 'width' : 'height'] = `${px}px`
        node.textContent = px >= (edge === 'right' ? 120 : 20) ? text : ''
      }
    }
    const start = () => {
      reports.clear()
      clearTimeout(timer)
      status.hidden = false
      for (const [key, version] of [['before', before], ['after', after]]) {
        const frame = el('iframe', { src: version.frame, title: `${titleOf(version)}, ${key === 'after' ? 'After' : 'Before'}`, tabindex: -1 })
        layers[key] = frame
        const missingOf = (details) => (Array.isArray(details?.problems) ? details.problems : []).flatMap(({ message: text }) => /^import (\S+) was not found$/.exec(String(text))?.[1] ?? [])
        track(frame, {
          frame,
          ready: (details) => layers[key] === frame && settle(key, { error: null, missing: missingOf(details) }),
          error: (text) => layers[key] === frame && settle(key, { error: text || 'The board has an error.', missing: [] }),
        })
      }
      box.replaceChildren(...strips.map(({ node }) => node), layers.before, layers.after, corner, status)
      stage.replaceChildren(box)
      timer = setTimeout(() => {
        for (const key of ['before', 'after']) settle(key, { error: 'It did not answer in 15 seconds.', missing: [] })
      }, SETTLE_MS)
      layout()
      show()
    }

    const groups = () => {
      const all = include === 'all' || item.status === 'reached'
      return [...edited, ...(all && reachedItems.length > 0 ? [{ label: 'Changed through another file', items: reachedItems }] : [])].flatMap((group) => [
        heading(group.label),
        ...group.items.map((other) => el('a', {
          class: 'hr-item',
          href: other.before && other.after ? compareHash(other.name) : other.after ? boardHash(other.name, other.after.page ?? undefined) : removedHash(other.name),
          'aria-current': other === item ? 'true' : null,
          title: other.name,
        }, el('span', { class: 'hr-cut', dir: 'auto', text: other.title }))),
      ])
    }
    const hint = () => unchanged > 0 && el('p', { class: 'hr-hint', text: unchanged === 1 ? '1 unchanged board is hidden.' : `${unchanged} unchanged boards are hidden.` })
    const others = el('div', { class: 'ch-popover', role: 'dialog', 'aria-label': 'Changed boards', hidden: true }, groups(), hint())
    const setOthers = (open) => {
      others.hidden = !open
      pick.setAttribute('aria-expanded', String(open))
      if (open) others.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
    }
    const pick = button({ class: 'hr-btn ch-pick', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': `${item.title}, show the changed boards`, onclick: () => setOthers(others.hidden) }, el('span', { class: 'hr-cut', dir: 'auto', text: item.title }), icon('m6 9 6 6 6-6'))
    const wideList = el('nav', { class: 'hr-list', 'aria-label': 'Changed boards' }, groups(), hint())
    const why = whyOf(item)
    root.replaceChildren(
      el(
        'header',
        { class: 'hr-head ch-head' },
        el('a', { class: 'hr-btn ch-back', href: changesHash(), 'aria-label': 'Back to changes' }, icon('m15 18-6-6 6-6'), el('span', { class: 'hr-wide-only', text: 'Back to changes' })),
        el('h1', { class: 'hr-title hr-wide-only', dir: 'auto', title: item.name, text: item.title }),
        el('h1', { class: 'ch-picker hr-phone-only' }, pick, others),
        tag(item),
        el('span', { class: 'hr-grow' }),
        el('div', { class: 'hr-wide-only' }, viewSwitches[0].node),
        el('span', { class: 'hr-grow hr-wide-only' }),
        el('span', { class: 'ch-base' }, el('span', { class: 'hr-note hr-wide-only', text: 'Compared with ' }), el('span', { class: 'hr-wide-only', text: against }), el('span', { class: 'hr-phone-only', text: baseName })),
      ),
      el(
        'div',
        { class: 'hr-body ch-body' },
        wideList,
        el('main', { class: 'ch-stage' }, el('div', { class: 'hr-phone-only ch-views' }, viewSwitches[1].node), stage, toggleTools, fadeTools),
        el('aside', { class: 'ch-side', 'aria-label': 'What changed' }, el('h2', { class: 'hr-h', text: 'Why it changed' }), el('p', { text: `${why}.` })),
      ),
    )
    wideList.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
    start()
    onResize(layout)
    const onKey = (event) => {
      if (event.key === 'Escape') setOthers(false)
      if (event.key.toLowerCase() !== 'b' || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (compareView !== 'toggle' || !settled() || dialog.open) return
      side = side === 'before' ? 'after' : 'before'
      show()
    }
    const onPress = (event) => {
      if (!others.hidden && !event.target.closest('.ch-picker')) setOthers(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPress)
    onLeave(() => {
      stopBlink()
      clearTimeout(timer)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPress)
    })
  }

  // Search over all boards, the changed ones first.
  const input = el('input', { type: 'text', role: 'combobox', 'aria-expanded': 'false', 'aria-label': searchLabel, placeholder: searchLabel, autocomplete: 'off', spellcheck: 'false' })
  const hits = el('div', { class: 'hr-hits', id: 'hr-hits' })
  const dialog = el(
    'dialog',
    { class: 'hr-dialog', 'aria-label': searchLabel, onclick: (event) => event.target === dialog && dialog.close() },
    el('div', { class: 'hr-query' }, searchIcon(), input, el('span', { class: 'hr-key hr-wide-only', text: 'Esc' }), button({ class: 'hr-btn hr-phone-only', text: 'Close', onclick: () => dialog.close() })),
    hits,
  )
  const known = [
    ...pages.flatMap((page) => (page.boards ?? []).filter((board, index, all) => all.findIndex(({ name }) => name === board.name) === index).map((board) => ({ name: board.name, title: titleOf(board), page: page.title, hash: boardHash(board.name, page.id) }))),
    ...sorted.filter(({ status }) => status === 'removed').map((item) => ({ name: item.name, title: item.title, page: pageTitle(item.page), hash: removedHash(item.name) })),
  ]
  let options = []
  let chosen = 0
  const choose = (index) => {
    options[chosen]?.row.setAttribute('aria-selected', 'false')
    chosen = index
    const row = options[chosen]?.row
    row?.setAttribute('aria-selected', 'true')
    row?.scrollIntoView({ block: 'nearest' })
    if (row) input.setAttribute('aria-activedescendant', row.id)
    else input.removeAttribute('aria-activedescendant')
  }
  const openHit = ({ name, hash }) => {
    dialog.close()
    const item = items.get(name)
    goTo(item && item.status !== 'reached' ? changesHash(name) : hash)
  }
  const find = () => {
    const query = input.value.trim().toLowerCase()
    const found = known.filter((board) => query === '' || board.title.toLowerCase().includes(query) || board.name.toLowerCase().includes(query))
    const first = found.filter(({ name }) => isMarked(items.get(name)))
    const rest = found.filter(({ name }) => !isMarked(items.get(name)))
    options = []
    hits.replaceChildren()
    const listbox = found.length > 0 ? el('div', { id: 'hr-hits-list', role: 'listbox', 'aria-label': 'Boards', style: 'display:flex;flex-direction:column' }) : null
    for (const [label, boards] of [['Changed in this pull request', first], ['Other boards', rest]]) {
      if (boards.length === 0) continue
      const group = el('div', { role: 'group', 'aria-label': label, style: 'display:flex;flex-direction:column' })
      const groupHeading = heading(label)
      groupHeading.setAttribute('aria-hidden', 'true')
      group.append(groupHeading)
      for (const board of boards) {
        const item = items.get(board.name)
        const marked = isMarked(item)
        const row = button({ class: 'hr-hit', role: 'option', id: `hr-hit-${options.length}`, 'aria-selected': 'false', tabindex: -1, title: board.name, onclick: () => openHit(board) }, el('span', { class: 'hr-dot', 'data-tone': marked ? STATUS[item.status].tone : 'none' }), el('span', { class: 'hr-hit-name', dir: 'auto', text: board.title }), el('span', { class: 'hr-small hr-cut', dir: 'auto', text: board.page }), marked && tag(item))
        options.push({ ...board, row })
        group.append(row)
      }
      listbox.append(group)
    }
    if (listbox) {
      hits.append(listbox)
      input.setAttribute('aria-controls', 'hr-hits-list')
      input.setAttribute('aria-expanded', 'true')
    } else {
      input.removeAttribute('aria-controls')
      input.setAttribute('aria-expanded', 'false')
    }
    if (options.length === 0) hits.append(el('div', { class: 'hr-none', role: 'status' }, el('span', { text: `No board named “${input.value.trim()}”` }), el('span', { class: 'hr-small', text: 'Try a part of the title or of the file name.' })))
    choose(0)
    hits.scrollTop = 0
  }
  input.addEventListener('input', find)
  input.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step && options.length > 0) {
      event.preventDefault()
      choose((chosen + step + options.length) % options.length)
    } else if (event.key === 'Enter' && !event.isComposing && options[chosen]) {
      event.preventDefault()
      openHit(options[chosen])
    }
  })
  const openSearch = () => {
    if (dialog.open) return
    input.value = ''
    dialog.showModal()
    find()
    input.focus()
  }
  document.body.append(dialog)
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'k') return
    event.preventDefault()
    openSearch()
  })

  const route = () => {
    const [kind, ...rest] = location.hash.replace(/^#\/?/, '').split('/')
    let parts
    try {
      parts = rest.map(decodeURIComponent)
    } catch {
      return { view: 'changes' }
    }
    const item = items.get(parts[0])
    if (kind === 'all') return { view: 'all' }
    if (kind === 'page') return { view: 'all', page: parts[0] }
    if (kind === 'compare' && item?.before && item.after) return { view: 'compare', item }
    if (kind === 'removed' && item?.before) return { view: 'board', side: item.before, item }
    if (kind === 'board') {
      const entry = parts.length > 1 ? entryOf(parts[0], parts[1]) : entryOf(undefined, parts[0])
      if (entry) {
        const { board, page } = entry
        return { view: 'board', item: items.get(board.name), side: { name: board.name, title: board.title, page: page.id, width: number(board.width, 1440), height: number(board.height, 900), frame: frameUrl(board.name) } }
      }
    }
    return { view: 'changes', target: kind === 'changes' ? parts[0] : undefined }
  }

  const render = (stay = false) => {
    const next = route()
    if (stay) next.target = undefined
    if (next.view === 'changes' && feed?.include === include && next.target !== undefined) {
      feed.show(next.target)
      return
    }
    leaveView()
    feed = null
    if (next.view === 'compare') {
      drawCompare(next.item)
      return
    }
    views.set(next.view)
    drawList()
    root.replaceChildren(head, body)
    body.replaceChildren()
    if (next.view !== 'changes' && pages.length > 0) {
      if (compared) body.append(nav)
      if (next.view === 'all') drawCanvas(next.page)
      else drawOne(next.side, next.item)
      return
    }
    const showAll = { label: 'Show all boards', run: () => { location.hash = '#/all' } }
    if (!compared) {
      body.append(message('Nothing to compare with yet', `${branch ? `The branch ${branch}` : 'The old version'} has no boards. The next pull request can compare with the boards of this one.`, pages.length > 0 && showAll))
    } else if (items.size === 0) {
      body.append(message('No board changed', `The boards in this pull request are the same as on ${baseName}.`, showAll))
    } else if (editedCount === 0 && include === 'edited') {
      const one = reachedItems.length === 1
      body.append(nav, message('No board was edited', `${one ? '1 board shows' : `${reachedItems.length} boards show`} a part or a style that changed.`, { label: 'Show all affected', run: () => {
        include = 'all'
        render()
      } }))
    } else {
      body.append(nav)
      drawFeed(next.target)
    }
  }

  return {
    render: () => render(),
    search: openSearch,
    /** Opens a board that only the old version has. A link in an old frame can point to one. */
    openRemoved: (name) => {
      if (items.get(name)?.status !== 'removed') return false
      location.hash = removedHash(name)
      return true
    },
  }
}
