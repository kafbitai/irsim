export const DEVICE_IDS = [
  'phone-small',
  'phone',
  'phone-large',
  'android',
  'fold-closed',
  'fold-open',
  'tablet',
  'laptop',
  'none',
]

export const DEVICE_SPECS = {
  'phone-small': {
    id: 'phone-small',
    label: 'Small phone',
    width: 375,
    height: 667,
    side: 12,
    strip: 38,
    r: 38,
    cam: 'hole',
    keys: 'both',
    spine: 0,
    hinge: false,
    deck: false,
  },
  phone: {
    id: 'phone',
    label: 'Phone',
    width: 390,
    height: 844,
    side: 11,
    strip: 46,
    r: 54,
    cam: 'pill',
    keys: 'both',
    spine: 0,
    hinge: false,
    deck: false,
  },
  'phone-large': {
    id: 'phone-large',
    label: 'Large phone',
    width: 430,
    height: 932,
    side: 11,
    strip: 48,
    r: 58,
    cam: 'pill',
    keys: 'both',
    spine: 0,
    hinge: false,
    deck: false,
  },
  android: {
    id: 'android',
    label: 'Android phone',
    width: 412,
    height: 915,
    side: 9,
    strip: 42,
    r: 36,
    cam: 'hole',
    keys: 'right',
    spine: 0,
    hinge: false,
    deck: false,
  },
  'fold-closed': {
    id: 'fold-closed',
    label: 'Fold, closed',
    width: 344,
    height: 882,
    side: 9,
    strip: 40,
    r: 22,
    cam: 'hole',
    keys: 'right',
    spine: 8,
    hinge: false,
    deck: false,
  },
  'fold-open': {
    id: 'fold-open',
    label: 'Fold, open',
    width: 690,
    height: 829,
    side: 10,
    strip: 38,
    r: 24,
    cam: 'side',
    keys: 'right',
    spine: 0,
    hinge: true,
    deck: false,
  },
  tablet: {
    id: 'tablet',
    label: 'Tablet',
    width: 820,
    height: 1180,
    side: 28,
    strip: 32,
    r: 20,
    cam: 'bezel',
    keys: 'none',
    spine: 0,
    hinge: false,
    deck: false,
  },
  laptop: {
    id: 'laptop',
    label: 'Laptop',
    width: 1440,
    height: 900,
    side: 18,
    strip: 0,
    r: 10,
    cam: 'bezel',
    keys: 'none',
    spine: 0,
    hinge: false,
    deck: true,
  },
}

export const DEVICE_LIST = DEVICE_IDS.map((id) =>
  id === 'none' ? { id: 'none', label: 'No device' } : DEVICE_SPECS[id],
)

export const isDevice = (value) => typeof value === 'string' && DEVICE_IDS.includes(value)

export const isTurn = (value) => value === 'landscape'

export const DEVICE_ERROR = `must be one of ${DEVICE_IDS.join(', ')} or null`

const PHONE_PRESETS = [
  [390, 844],
  [430, 932],
]

const PHONE_WIDTHS = [360, 375, 390, 393, 402, 412, 414, 428, 430, 440]

const TABLET_PRESETS = [
  [768, 1024],
  [820, 1180],
  [834, 1194],
  [1024, 1366],
]

const matchesPreset = (presets, width, height) =>
  presets.some(([w, h]) => (width === w && height === h) || (width === h && height === w))

/**
 * Resolves the device class for a board. An explicit valid flag always wins.
 * Without a flag, keeps the existing phone/tablet heuristics and never returns laptop.
 */
export function deviceOf(flag, width, height) {
  if (isDevice(flag)) return flag
  if (
    matchesPreset(PHONE_PRESETS, width, height) ||
    (PHONE_WIDTHS.includes(width) && height >= 1.6 * width)
  ) {
    return 'phone'
  }
  if (matchesPreset(TABLET_PRESETS, width, height)) {
    return 'tablet'
  }
  return 'none'
}

/** Returns the body spec for a device id, or null for 'none' or unknown values. */
export function deviceSpec(device) {
  if (typeof device !== 'string' || device === 'none') return null
  return Object.hasOwn(DEVICE_SPECS, device) ? DEVICE_SPECS[device] : null
}

/** The portrait or landscape pixel size for a device id. Laptop does not rotate. */
export function deviceSize(device, turn) {
  const spec = deviceSpec(device)
  if (!spec) return null
  const turned = turn === 'landscape' && !spec.deck
  return turned ? { width: spec.height, height: spec.width } : { width: spec.width, height: spec.height }
}

/** The turn to store on a board entry: 'landscape' when rotatable and turned, otherwise undefined. */
export function effectiveTurn(device, turn) {
  const spec = deviceSpec(device)
  if (!spec || spec.deck) return undefined
  return turn === 'landscape' ? 'landscape' : undefined
}

const DEFAULT_FALLBACK = { width: 1440, height: 900 }
const isPositive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0

/**
 * Shared size rule for a board during `irsim build`.
 * When the entry has a valid device flag other than 'none' and a positive size,
 * the entry's width and height win over the board file. Without a device, the file wins.
 */
export function buildBoardSize(entry, meta, fallback = DEFAULT_FALLBACK) {
  const hasEntry = isPositive(entry?.width) && isPositive(entry?.height)
  const hasMeta = isPositive(meta?.width) && isPositive(meta?.height)
  const hasDevice = isDevice(entry?.device) && entry.device !== 'none'
  if (hasDevice && hasEntry) return { width: entry.width, height: entry.height }
  if (hasMeta) return { width: meta.width, height: meta.height }
  if (hasEntry) return { width: entry.width, height: entry.height }
  return { width: fallback.width, height: fallback.height }
}

/**
 * Computes the body geometry outside the board rectangle (width x height at 0,0).
 * Returns null when the device has no body ('none' or unknown).
 */
export function deviceBodyOf(device, width, height, turn) {
  const spec = deviceSpec(device)
  if (!spec) return null
  const turned = turn === 'landscape' && !spec.deck
  const slim = turned && (spec.cam === 'pill' || spec.cam === 'hole')
  const top = slim ? 0 : spec.strip
  const left = slim ? spec.strip : 0
  const ring = 3
  const side = spec.side
  const spine = turned ? 0 : spec.spine || 0
  const glass = { x: -left, y: -top, width: width + left, height: height + top }
  const pad = side + ring
  const shell = {
    x: glass.x - pad - spine,
    y: glass.y - pad,
    width: glass.width + 2 * pad + spine,
    height: glass.height + 2 * pad,
  }
  const deckRoom = spec.deck ? width * 0.075 : 0
  const deckHeight = 26
  const deck = spec.deck
    ? {
        x: shell.x - deckRoom,
        y: shell.y + shell.height - 3,
        width: shell.width + deckRoom * 2,
        height: deckHeight,
      }
    : null
  const shellRadius = spec.deck ? '26px 26px 0 0' : spine > 0 ? `10px ${spec.r + pad}px ${spec.r + pad}px 10px` : `${spec.r + pad}px`
  const glassRadius = spec.deck ? '10px' : spine > 0 ? `6px ${spec.r}px ${spec.r}px 6px` : `${spec.r}px`
  const outer = {
    x: shell.x - deckRoom,
    y: shell.y,
    width: shell.width + deckRoom * 2,
    height: shell.height + (spec.deck ? deckHeight - 3 : 0),
    radius: spec.deck ? 26 : spec.r + pad,
  }
  const long = 3
  const keys = []
  if (spec.keys !== 'none') {
    const at = (edge, from, size) =>
      turned
        ? { x: shell.x + from, y: edge === 'right' ? shell.y - long : shell.y + shell.height, width: size, height: long }
        : { x: edge === 'right' ? shell.x + shell.width : shell.x - long, y: shell.y + from, width: long, height: size }
    keys.push(at('right', spec.height * 0.27, 84))
    if (spec.keys === 'both') {
      keys.push(at('left', spec.height * 0.17, 30), at('left', spec.height * 0.235, 56), at('left', spec.height * 0.315, 56))
    }
    if (spec.keys === 'right') {
      keys.push(at('right', spec.height * 0.16, 104))
    }
  }
  const camSpot = { pill: [96, 28], hole: [22, 22], side: [20, 20] }[spec.cam] || [0, 0]
  const cam =
    camSpot[0] > 0
      ? slim
        ? { x: left / 2 + 2, y: height / 2, width: camSpot[1], height: camSpot[0] }
        : {
            x: spec.cam === 'side' ? glass.width * 0.75 : glass.width / 2,
            y: top / 2 + 2,
            width: camSpot[0],
            height: camSpot[1],
          }
      : null
  const eye =
    spec.cam === 'bezel'
      ? {
          x: turned ? shell.x + pad / 2 + 1 : width / 2,
          y: turned ? height / 2 : shell.y + pad / 2 + 1,
        }
      : null
  return {
    spec,
    turned,
    slim,
    ring,
    side,
    spine,
    top,
    left,
    pad,
    glass,
    glassRadius,
    shell,
    shellRadius,
    deck,
    outer,
    keys,
    cam,
    eye,
    strip: !slim && spec.strip > 0 ? { height: spec.strip, pad: Math.max(22, spec.r * 0.62) } : null,
    hinge: Boolean(spec.hinge) && !turned,
    titleOffset: -shell.y,
  }
}

const HALF_GAP = 40
const HALF_V_ROOM = 16 // (GAP 80 - TITLE_BAR 48) / 2

/**
 * Extra layout room a device body needs beyond half of GAP horizontally and half of
 * (GAP - TITLE_BAR) vertically, so bodies and frame titles never touch neighbours.
 * Returns all zeros when no explicit device flag is set or the device is 'none'.
 */
export function bodyRoom(entry) {
  if (!entry || !isDevice(entry.device) || entry.device === 'none') {
    return { left: 0, right: 0, top: 0, bottom: 0 }
  }
  const body = deviceBodyOf(entry.device, entry.width, entry.height, entry.turn)
  if (!body) return { left: 0, right: 0, top: 0, bottom: 0 }
  const overLeft = Math.max(0, -body.outer.x)
  const overRight = Math.max(0, body.outer.x + body.outer.width - entry.width)
  const overTop = Math.max(0, -body.outer.y)
  const overBottom = Math.max(0, body.outer.y + body.outer.height - entry.height)
  return {
    left: Math.max(0, overLeft - HALF_GAP),
    right: Math.max(0, overRight - HALF_GAP),
    top: Math.max(0, overTop - HALF_V_ROOM),
    bottom: Math.max(0, overBottom - HALF_V_ROOM),
  }
}

/**
 * The rectangle a board visually occupies including its explicit device body (when
 * set and not 'none') and the title bar above it. Without an explicit device flag
 * (or 'none'), returns { x, y: y - titleBar, width, height: height + titleBar }.
 */
export function drawnBoardRect(board, titleBar = 48) {
  const { x, y, width, height } = board
  if (!isDevice(board.device) || board.device === 'none') {
    return { x, y: y - titleBar, width, height: height + titleBar }
  }
  const body = deviceBodyOf(board.device, width, height, board.turn)
  if (!body) {
    return { x, y: y - titleBar, width, height: height + titleBar }
  }
  const left = Math.min(x, x + body.outer.x)
  const right = Math.max(x + width, x + body.outer.x + body.outer.width)
  const top = Math.min(y - titleBar, y - body.titleOffset - titleBar)
  const bottom = Math.max(y + height, y + body.outer.y + body.outer.height)
  return { x: left, y: top, width: right - left, height: bottom - top }
}
