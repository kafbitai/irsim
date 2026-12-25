// @ts-check
/**
 * What a board loses with an origin of its own, given back to it: its storage, and `fetch` for the files
 * of `shared/`. This is a classic script in the head: a board script must never run before it.
 */

// The browser sends no referrer with a `fetch` from here, so the server cannot see that a board asks for
// the file. The key, which only the frame document holds, tells it.
;(() => {
  const key = document.currentScript?.dataset.key
  if (!key || window.origin !== 'null') return
  /** @param {string | URL} address */
  const withKey = (address) => {
    /** @type {URL} */
    let url
    try {
      url = new URL(address, document.baseURI)
    } catch {
      return address
    }
    if (url.host !== location.host || !/^\/b\/(?:at\/[^/]+\/)?shared\//.test(url.pathname)) return address
    url.searchParams.set('key', key)
    return url.href
  }
  const ownFetch = window.fetch
  window.fetch = (input, init) =>
    input instanceof Request
      ? ownFetch(input.method === 'GET' ? new Request(withKey(input.url), input) : input, init)
      : ownFetch(withKey(input), init)
  const open = XMLHttpRequest.prototype.open
  /** @param {any[]} rest */
  XMLHttpRequest.prototype.open = function (method, /** @type {string | URL} */ address, ...rest) {
    return Reflect.apply(open, this, [method, withKey(address), ...rest])
  }
})()

/**
 * `localStorage`, `sessionStorage` and `document.cookie` for a board. A board frame has an origin of its
 * own, and the browser refuses storage to it, so a board that reads `localStorage` would stop with an
 * error. The canvas passes the saved values in the name of the frame and saves each change it is told
 * about. A board opened without the canvas keeps its values until it is closed.
 */
;(() => {
  try {
    if (window.localStorage) return
  } catch {
    // No storage here, which is what this file is for.
  }

  /** @typedef {'local' | 'session'} Area */

  /** @type {Record<Area, Record<string, string>>} */
  const saved = { local: {}, session: {} }
  try {
    const { irsimStorage } = JSON.parse(window.name)
    Object.assign(saved.local, irsimStorage.local)
    Object.assign(saved.session, irsimStorage.session)
  } catch {
    // The frame has no saved values.
  }

  /** @type {Record<Area, Map<string, string>>} */
  const values = {
    local: new Map(Object.entries(saved.local)),
    session: new Map(Object.entries(saved.session)),
  }

  // The name stays when the frame goes to another board.
  const keepName = () => {
    window.name = JSON.stringify({
      irsimStorage: {
        local: Object.fromEntries(values.local),
        session: Object.fromEntries(values.session),
      },
    })
  }

  /**
   * @param {Area} area
   * @param {{ op: string, key?: string, value?: string }} change
   */
  const apply = (area, { op, key = '', value = '' }) => {
    if (op === 'clear') values[area].clear()
    else if (op === 'remove') values[area].delete(key)
    else if (op === 'set') values[area].set(key, value)
    keepName()
  }

  /** @param {Area} area */
  const storageOf = (area) => {
    const map = values[area]
    /** @param {{ op: string, key?: string, value?: string }} change */
    const change = (change) => {
      apply(area, change)
      if (parent !== window) parent.postMessage({ type: 'storage', details: { area, ...change } }, '*')
    }
    const methods = {
      get length() {
        return map.size
      },
      /** @param {number} index */
      key: (index) => [...map.keys()][index] ?? null,
      /** @param {unknown} key */
      getItem: (key) => map.get(String(key)) ?? null,
      /**
       * @param {unknown} key
       * @param {unknown} value
       */
      setItem: (key, value) => change({ op: 'set', key: String(key), value: String(value) }),
      /** @param {unknown} key */
      removeItem: (key) => change({ op: 'remove', key: String(key) }),
      clear: () => change({ op: 'clear' }),
    }
    return new Proxy(methods, {
      get: (target, key) =>
        typeof key === 'symbol' || key in target ? Reflect.get(target, key) : map.get(key),
      set: (target, key, value) => {
        if (typeof key === 'symbol' || key in target) return false
        methods.setItem(key, value)
        return true
      },
      deleteProperty: (_target, key) => {
        if (typeof key === 'string') methods.removeItem(key)
        return true
      },
      has: (target, key) => key in target || (typeof key === 'string' && map.has(key)),
      ownKeys: () => [...map.keys()],
      getOwnPropertyDescriptor: (_target, key) =>
        typeof key === 'string' && map.has(key)
          ? { value: map.get(key), writable: true, enumerable: true, configurable: true }
          : undefined,
    })
  }

  Object.defineProperty(window, 'localStorage', { value: storageOf('local'), configurable: true })
  Object.defineProperty(window, 'sessionStorage', { value: storageOf('session'), configurable: true })

  /** @type {Map<string, string>} */
  const cookies = new Map()
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    get: () => [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
    set: (text) => {
      const [pair = ''] = String(text).split(';')
      const cut = pair.indexOf('=')
      if (cut > 0) cookies.set(pair.slice(0, cut).trim(), pair.slice(cut + 1).trim())
    },
  })

  window.addEventListener('message', (event) => {
    if (event.source !== parent || parent === window || event.data?.type !== 'storage') return
    const { area, ...change } = event.data.change ?? {}
    if (area === 'local' || area === 'session') apply(area, change)
  })
})()
