import type { ActivitySnapshot } from './activity-store'
import { designDir } from './design-dir'
import type { EditingSnapshot } from './editing-store'
import { watchDesign } from './watch-design.mjs'

export type CanvasEvent =
  | { event: 'board'; data: { board: string } }
  | { event: 'comments'; data: { ids: string[] } }
  | { event: 'approvals'; data: { ids: string[] } }
  | { event: 'thumb'; data: { board: string; ok: boolean } }
  | { event: 'council'; data: { id: string } }
  | { event: 'editing'; data: { boards: EditingSnapshot } }
  | { event: 'activity'; data: { sessions: ActivitySnapshot } }
  | { event: 'canvas'; data: Record<string, never> }
  | { event: 'shared'; data: Record<string, never> }
  | { event: 'kept'; data: { page: string; boards: KeptBoard[] } }
  | { event: 'released'; data: { page: string; boards: string[] } }

/**
 * A board whose place, size or section the server kept against an outside write. `edit` names the last edit a
 * person made to it, and `arranged` says that this edit was an arrange. A `released` event follows when another
 * edit or an accepted write changes what was kept.
 */
export type KeptBoard = { name: string; edit: number; place: boolean; size: boolean; arranged: boolean }

type Listener = (event: CanvasEvent) => void

type State = {
  listeners: Set<Listener>
  timers: Map<string, ReturnType<typeof setTimeout>>
  watching: boolean
  streams?: Set<() => void>
  stopping?: boolean
}

const DEBOUNCE_MS = 100
const CANVAS_FILE = 'canvas.json'
const BOARD_FILE = /^([A-Za-z][A-Za-z0-9]*)(?:\.dc)?\.html$/

/** Whether a change of this file in the design folder sends an event. */
export const isWatched = (file: string): boolean => file === CANVAS_FILE || BOARD_FILE.test(file)

const holder = globalThis as typeof globalThis & { __canvasEvents?: State }
const state = (holder.__canvasEvents ??= { listeners: new Set(), timers: new Map(), watching: false })

/**
 * Runs `close` when the server is told to stop. Next waits for open responses then, and an events
 * response never ends by itself, so the process stayed alive and the canvas did not see it stop.
 */
export const closeOnStop = (close: () => void): (() => void) => {
  if (!state.streams) {
    state.streams = new Set()
    const stop = () => {
      state.stopping = true
      for (const end of state.streams ?? []) end()
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  }
  const { streams } = state
  streams.add(close)
  return () => void streams.delete(close)
}

/** A browser sends its next requests on a connection it still has, and each answer would keep the server alive. */
export const stoppingResponse = (): Response | null =>
  state.stopping ? new Response(null, { status: 503, headers: { Connection: 'close' } }) : null

export const emit = (event: CanvasEvent): void => {
  for (const listener of state.listeners) listener(event)
}

const debounced = (file: string, send: () => void): void => {
  clearTimeout(state.timers.get(file))
  state.timers.set(
    file,
    setTimeout(() => {
      state.timers.delete(file)
      send()
    }, DEBOUNCE_MS),
  )
}

const SHARED_PREFIX = 'shared/'

const onFile = (raw: string): void => {
  const file = raw.replace(/\\/g, '/')
  if (`${file}/`.startsWith(SHARED_PREFIX)) {
    return debounced(SHARED_PREFIX, () => emit({ event: 'shared', data: {} }))
  }
  if (file === CANVAS_FILE) return debounced(file, () => emit({ event: 'canvas', data: {} }))
  const board = BOARD_FILE.exec(file)?.[1]
  if (!board) return
  debounced(file, () => emit({ event: 'board', data: { board } }))
}

const onReplaced = (): void => {
  debounced(CANVAS_FILE, () => emit({ event: 'canvas', data: {} }))
  debounced(SHARED_PREFIX, () => emit({ event: 'shared', data: {} }))
}

const ensureWatcher = (): void => {
  if (state.watching) return
  try {
    watchDesign(designDir(), onFile, onReplaced)
    state.watching = true
  } catch {
    state.watching = false
  }
}

export const subscribe = (listener: Listener): (() => void) => {
  ensureWatcher()
  state.listeners.add(listener)
  return () => {
    state.listeners.delete(listener)
  }
}

const viewerHolder = globalThis as typeof globalThis & { __canvasViewers?: Set<symbol> }
const viewers = (viewerHolder.__canvasViewers ??= new Set())

/** Counts one open canvas tab until the returned function runs. The canvas sync also listens, and is no tab. */
export const addViewer = (): (() => void) => {
  const viewer = Symbol('viewer')
  viewers.add(viewer)
  return () => {
    viewers.delete(viewer)
  }
}

export const viewerCount = (): number => viewers.size
