'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Arranged } from '../lib/arrange-canvas'
import type { CanvasEdit, ClearedBoard } from '../lib/canvas-layout'
import type { TakenBack } from '../lib/person-edits'
import { type Device, type DeviceTurn, deviceOf } from '../lib/device-frame'
import { arrangeEdits } from './arrange-result'
import { takenEdits } from './kept-edits'
import { editsOf, type Move, moveRect, type Place, placeAfter, placeOf } from './frame-edit'
import type { PlacedBoard, Rect } from './geometry'
import { type ApplyResult, createHistory, type Entry, type Outcome } from './history'
import { projectUrl } from './project'
import { createSaveQueue } from './save-queue'
import { serverConnection } from './server-status'
import { applyPlaces, dropServed, type LocalRect, markSaved, sectionsKey, withCovers } from './layout-sync'
import {
  applySectionEdit,
  assignEdits,
  initialSectionState,
  type SectionState,
  withMembership,
} from './sections'
import { clearLayoutEdits } from './tidy-section'
import type { CanvasSection } from './types'
import { useMountEffect } from './use-mount-effect'

const NUDGE_QUIET_MS = 400
const ERROR_MS = 6000

type Pending = {
  key: string
  targets: string[]
  items: Map<string, { rect: Rect; before: Place }>
}

const rectOf = ({ x, y, width, height }: Rect): Rect => ({ x, y, width, height })

type Answer<T> = { ok: true; data: T } | Extract<ApplyResult, { ok: false }>

async function request<T>(url: string, method: 'PATCH' | 'POST', body: unknown): Promise<Answer<T>> {
  try {
    const response = await fetch(url, {
      method,
      cache: 'no-store',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (response.ok) return { ok: true, data: (await response.json()) as T }
    const detail = (await response.json().catch(() => null)) as { error?: unknown } | null
    return {
      ok: false,
      status: response.status,
      error: typeof detail?.error === 'string' ? detail.error : `HTTP ${response.status}`,
    }
  } catch (failure) {
    return { ok: false, status: 0, error: String((failure as Error)?.message ?? failure) }
  }
}

async function send(page: string, edit: CanvasEdit): Promise<ApplyResult> {
  const answer = await request<{ cleared?: ClearedBoard[]; skipped?: string[] }>(projectUrl('layout.edit'), 'PATCH', { page, ...edit })
  return answer.ok ? { ok: true, cleared: answer.data.cleared, skipped: answer.data.skipped } : answer
}

/**
 * The page's boards with the user's moves and resizes applied: committed overrides, the rects being
 * dragged (`preview`) and the ones nudged by key. A board nobody touched keeps its object, so its
 * memoized frame does not render. `commit` is optimistic: the PATCH follows, and a failure restores
 * the previous rects and sets `error`. Nudges are saved after 400 ms without another one. Every
 * saved edit is recorded in the page's history, which `undo` and `redo` walk. When `base` changes
 * or `sentAt` changes (the server's manifest was fetched again), the committed rects the server now
 * reports are dropped, with the saved ones that a later write replaced, and the sections are rebuilt from the server when its sections or memberships differ.
 */
export function useBoardLayout(
  pageId: string,
  base: PlacedBoard[],
  baseSections: CanvasSection[] = [],
  sentAt = 0,
) {
  const [placed, setPlaced] = useState<Record<string, LocalRect>>({})
  const [devices, setDevices] = useState<Record<string, Device | null>>({})
  const [turns, setTurns] = useState<Record<string, DeviceTurn | null>>({})
  const [scrolls, setScrolls] = useState<Record<string, number | null>>({})
  const [live, setLive] = useState<Record<string, Rect> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sectionState, setSectionState] = useState<SectionState>(() =>
    initialSectionState(baseSections, base),
  )
  const [servedBase, setServedBase] = useState(base)
  const [servedAt, setServedAt] = useState(sentAt)
  const [servedKey, setServedKey] = useState(() => sectionsKey(baseSections, base))
  if (servedBase !== base || servedAt !== sentAt) {
    setServedBase(base)
    setServedAt(sentAt)
    setPlaced((current) => dropServed(current, base, sentAt))
    setDevices((current) => {
      const served = new Map(base.map((board) => [board.name, board]))
      const kept = Object.entries(current).filter(([name, flag]) => {
        const board = served.get(name)
        return !(board && (board.deviceFlag ?? null) === flag)
      })
      return kept.length === Object.keys(current).length ? current : Object.fromEntries(kept)
    })
    setTurns((current) => {
      const served = new Map(base.map((board) => [board.name, board]))
      const kept = Object.entries(current).filter(([name, turn]) => {
        const board = served.get(name)
        return !(board && (board.turn ?? null) === turn)
      })
      return kept.length === Object.keys(current).length ? current : Object.fromEntries(kept)
    })
    setScrolls((current) => {
      const served = new Map(base.map((board) => [board.name, board]))
      const kept = Object.entries(current).filter(([name, scroll]) => {
        const board = served.get(name)
        return !(board && (board.scroll ?? null) === (scroll === 0 ? null : scroll))
      })
      return kept.length === Object.keys(current).length ? current : Object.fromEntries(kept)
    })
    const key = sectionsKey(baseSections, base)
    if (key !== servedKey) {
      setServedKey(key)
      setSectionState(initialSectionState(baseSections, base))
    }
  }
  const pending = useRef<Pending | null>(null)
  const [saves] = useState(createSaveQueue)
  const nudgeTimer = useRef(0)
  const errorTimer = useRef(0)
  const baseRef = useRef(base)
  const stateRef = useRef(sectionState)
  const boardsRef = useRef(base)

  /** Sections with a stored layout that these moves break: a frame moved or resized by hand, not the whole section. */
  const layoutClears = useCallback((moves: Move[]) => {
    const { sections, sectionOf } = stateRef.current
    const moved = new Set(moves.map((move) => move.name))
    const translated = moves.every(
      ({ rect, before }) => rect.width === before.width && rect.height === before.height,
    )
    const hit = sections.filter((section) => {
      if (!section.layout) return false
      const direct = Object.entries(sectionOf).filter(([, id]) => id === section.id)
      if (!direct.some(([name]) => moved.has(name))) return false
      return !(translated && direct.every(([name]) => moved.has(name)))
    })
    return clearLayoutEdits(hit)
  }, [])

  const boards = useMemo(
    () =>
      withMembership(
        base.map((board) => {
          const local = live?.[board.name] ?? placed[board.name]
          const rect = local && rectOf(local)
          const hasDevice = board.name in devices
          const hasTurn = board.name in turns
          const hasScroll = board.name in scrolls
          if (!rect && !hasDevice && !hasTurn && !hasScroll) return board
          const width = rect?.width ?? board.width
          const height = rect?.height ?? board.height
          const flag = hasDevice ? (devices[board.name] ?? undefined) : board.deviceFlag
          const turn = hasTurn ? (turns[board.name] ?? undefined) : board.turn
          const rawScroll = hasScroll ? (scrolls[board.name] ?? undefined) : board.scroll
          const scroll = rawScroll && rawScroll > 0 ? Math.round(rawScroll) : undefined
          const {
            deviceFlag: _dropped,
            turn: _droppedTurn,
            scroll: _droppedScroll,
            placed: served,
            ...rest
          } = board
          const mark = (placed[board.name] ?? { placed: served }).placed
          return {
            ...rest,
            ...rect,
            ...(mark ? { placed: mark } : {}),
            ...(flag === undefined ? {} : { deviceFlag: flag }),
            ...(turn === undefined ? {} : { turn }),
            ...(scroll === undefined ? {} : { scroll }),
            device: deviceOf(flag, width, height),
          }
        }),
        sectionState.sectionOf,
      ),
    [base, placed, live, devices, turns, scrolls, sectionState.sectionOf],
  )
  useEffect(() => {
    baseRef.current = base
    stateRef.current = sectionState
    boardsRef.current = boards
  })

  const applyLocal = useCallback((edit: CanvasEdit) => {
    setPlaced((current) => applyPlaces(current, edit.boards, baseRef.current))
    setDevices((current) => {
      let changed = false
      const next = { ...current }
      for (const item of edit.boards ?? []) {
        if (item.device === undefined) continue
        next[item.name] = item.device
        changed = true
      }
      return changed ? next : current
    })
    setTurns((current) => {
      let changed = false
      const next = { ...current }
      for (const item of edit.boards ?? []) {
        if (item.turn === undefined) continue
        next[item.name] = item.turn
        changed = true
      }
      return changed ? next : current
    })
    setScrolls((current) => {
      let changed = false
      const next = { ...current }
      for (const item of edit.boards ?? []) {
        if (item.scroll === undefined) continue
        next[item.name] = item.scroll === 0 ? null : item.scroll
        changed = true
      }
      return changed ? next : current
    })
    setSectionState((current) => applySectionEdit(current, edit))
  }, [])

  const confirm = useCallback((saved: CanvasEdit['boards']) => {
    const at = performance.now()
    setPlaced((current) => markSaved(current, saved, at))
  }, [])

  const history = useMemo(
    () =>
      createHistory(async (edit) => {
        const result = await send(pageId, edit)
        if (result.ok) {
          applyLocal(edit)
          confirm(edit.boards)
          const cleared = result.cleared?.map(({ name, x, y }) => ({ name, x, y }))
          if (cleared) applyLocal({ boards: cleared })
          confirm(cleared)
        }
        return result
      }),
    [pageId, applyLocal, confirm],
  )

  const describe = useCallback((verb: string, names: string[]) => {
    const [only] = names
    if (names.length === 1 && only !== undefined) {
      const title = baseRef.current.find((board) => board.name === only)?.title
      return `${verb} of ${title || only}`
    }
    return `${verb} of ${names.length} boards`
  }, [])

  const fail = useCallback((message: string) => {
    setError(message)
    window.clearTimeout(errorTimer.current)
    errorTimer.current = window.setTimeout(() => setError(null), ERROR_MS)
  }, [])

  const persist = useCallback(
    (moves: Move[], label: string, merge?: string) => {
      const geometry = editsOf(moves)
      const cleared = layoutClears(moves)
      const before: CanvasEdit = { ...geometry.before, ...cleared?.before }
      const after: CanvasEdit = { ...geometry.after, ...cleared?.after }
      if (cleared) applyLocal(cleared.after)
      const recorded = withCovers({ before, after }, boardsRef.current)
      const saved = send(pageId, after).then((result) => {
        if (result.ok) {
          confirm(moves.map(({ name, rect }) => ({ name, ...rect })))
          return history.record(label, recorded.before, recorded.after, merge)
        }
        if (cleared) applyLocal(cleared.before)
        setPlaced((current) => ({
          ...current,
          ...Object.fromEntries(moves.map(({ name, before: rect }) => [name, rect])),
        }))
        const names = moves.map((move) => move.name).join(', ')
        fail(`Could not save ${names}: ${result.error}`)
      })
      void saves.add(() => saved)
    },
    [applyLocal, confirm, fail, history, layoutClears, pageId, saves],
  )

  const flush = useCallback(() => {
    window.clearTimeout(nudgeTimer.current)
    const waiting = pending.current
    pending.current = null
    if (!waiting) return
    const moves = [...waiting.items].map(([name, { rect, before }]) => ({ name, rect, before }))
    persist(moves, describe('nudge', waiting.targets), `nudge:${waiting.key}`)
  }, [describe, persist])

  /**
   * A section edit (create, rename, delete, membership) shows at once, then is saved. A failure
   * applies `before` again and sets `error`. A saved edit is recorded as one history entry.
   */
  const editSections = useCallback(
    (label: string, before: CanvasEdit, after: CanvasEdit) => {
      if (serverConnection.isDown()) return
      flush()
      const recorded = withCovers({ before, after }, boardsRef.current)
      applyLocal(after)
      const saved = send(pageId, after).then((result) => {
        if (result.ok) {
          confirm(after.boards)
          return history.record(label, recorded.before, recorded.after)
        }
        applyLocal(before)
        fail(`Could not save ${label}: ${result.error}`)
      })
      void saves.add(() => saved)
    },
    [applyLocal, confirm, fail, flush, history, pageId, saves],
  )

  /**
   * Arranges the page, or one section, on the server and records one history entry. `null` while
   * an arrange of the same page or section runs, and after a failure, which sets `error`.
   */
  const arrange = useCallback(
    async (section: string | null): Promise<{ arranged: Arranged; entry: Entry | null } | null> => {
      if (serverConnection.isDown()) return null
      flush()
      return saves.addOnce(section, async () => {
        const answer = await request<Arranged>(projectUrl('layout.arrange'), 'POST', { page: pageId, section })
        if (!answer.ok) {
          fail(`Could not arrange the ${section === null ? 'page' : 'section'}: ${answer.error}`)
          return null
        }
        const arranged = answer.data
        setError(null)
        if (arranged.moves.length === 0) return { arranged, entry: null }
        const { before, after } = arrangeEdits(arranged, boardsRef.current)
        applyLocal(after)
        confirm(after.boards)
        const names = arranged.moves.map((move) => move.name)
        history.record((gone) => describe('arrange', names.filter((name) => !gone.includes(name))), before, after)
        return { arranged, entry: history.latest() }
      })
    },
    [applyLocal, confirm, describe, fail, flush, history, pageId, saves],
  )

  /**
   * Applies what a refused outside write asked for on `names`, and records one history entry. `null` while
   * an earlier one runs, and after a failure, which sets `error`.
   */
  const takeBack = useCallback(
    async (names: string[], verb: string): Promise<{ taken: TakenBack; entry: Entry | null } | null> => {
      if (serverConnection.isDown()) return null
      flush()
      return saves.addOnce('kept', async () => {
        const answer = await request<TakenBack>(projectUrl('layout.takeKept'), 'POST', { page: pageId, boards: names })
        if (!answer.ok) {
          fail(`Could not ${verb}: ${answer.error}`)
          return null
        }
        const taken = answer.data
        setError(null)
        if (taken.after.boards.length === 0) return { taken, entry: null }
        const { before, after } = takenEdits(taken, boardsRef.current)
        applyLocal(after)
        confirm(after.boards)
        const changed = taken.after.boards.map((board) => board.name)
        history.record((gone) => describe(verb, changed.filter((name) => !gone.includes(name))), before, after)
        return { taken, entry: history.latest() }
      })
    },
    [applyLocal, confirm, describe, fail, flush, history, pageId, saves],
  )
  /** Resolves when the saves that were waiting are done. */
  const settled = useCallback(() => saves.add(() => Promise.resolve()), [saves])

  /** While the server does not answer a dragged frame stays where it is. */
  const preview = useCallback(
    (rects: Record<string, Rect> | null) => setLive(serverConnection.isDown() ? null : rects),
    [],
  )

  const commit = useCallback(
    (
      dragged: Move[],
      kind: 'move' | 'resize',
      label?: string | { section: string | null },
      drop?: { section: string | null },
    ) => {
      if (serverConnection.isDown()) return setLive(null)
      const target = typeof label === 'object' ? label : drop
      // A drag moves the frames in it, and only them: the canvas does not lay out the rest.
      const moves = dragged
      const name = typeof label === 'string' ? label : undefined
      const names = dragged.map((move) => move.name)
      const text = name ?? describe(kind, names)
      // A frame dropped into or out of a section: the move and the new section are one edit, so
      // one undo puts both back.
      if (
        target &&
        names.some((item) => (sectionState.sectionOf[item] ?? null) !== target.section)
      ) {
        const { before, after } = editsOf(moves)
        const cleared = layoutClears(moves)
        const assigned = assignEdits(names, boards, target.section)
        const join = (geometry: CanvasEdit, section: CanvasEdit): CanvasEdit => ({
          boards: (geometry.boards ?? []).map((item) => ({
            ...item,
            ...(section.boards ?? []).find((entry) => entry.name === item.name),
          })),
        })
        setLive(null)
        editSections(
          text,
          { ...join(before, assigned.before), ...cleared?.before },
          { ...join(after, assigned.after), ...cleared?.after },
        )
        return
      }
      flush()
      setPlaced((current) => ({
        ...current,
        ...Object.fromEntries(moves.map((move) => [move.name, placeAfter(move)])),
      }))
      setLive(null)
      persist(moves, text)
    },
    [boards, describe, editSections, flush, layoutClears, persist, sectionState.sectionOf],
  )

  const nudge = useCallback(
    (targets: PlacedBoard[], dx: number, dy: number) => {
      if (serverConnection.isDown()) return
      const key = targets
        .map((target) => target.name)
        .sort()
        .join('\0')
      if (pending.current && pending.current.key !== key) flush()
      const waiting = pending.current
      const moves: Move[] = targets.map((target) => {
        const earlier = waiting?.items.get(target.name)
        return {
          name: target.name,
          rect: moveRect(earlier?.rect ?? target, dx, dy),
          before: earlier?.before ?? placeOf(target),
        }
      })
      const items = new Map<string, { rect: Rect; before: Place }>()
      for (const { name, rect, before } of moves) {
        items.set(name, { rect, before: waiting?.items.get(name)?.before ?? before })
      }
      for (const [name, earlier] of waiting?.items ?? []) {
        if (!items.has(name)) items.set(name, earlier)
      }
      pending.current = { key, targets: targets.map((target) => target.name), items }
      setPlaced((current) => ({
        ...current,
        ...Object.fromEntries([...items].map(([name, item]) => [name, placeAfter({ name, ...item })])),
      }))
      window.clearTimeout(nudgeTimer.current)
      nudgeTimer.current = window.setTimeout(flush, NUDGE_QUIET_MS)
    },
    [flush],
  )

  const walk = useCallback(
    async (direction: 'undo' | 'redo', only?: Entry): Promise<Outcome> => {
      if (serverConnection.isDown()) return { kind: 'empty', direction }
      flush()
      return saves.add(() => (direction === 'undo' ? history.undo(only) : history.redo()))
    },
    [flush, history, saves],
  )
  /** With `only`, does nothing when a later edit is on top of that entry. */
  const undo = useCallback((only?: Entry) => walk('undo', only), [walk])
  const redo = useCallback(() => walk('redo'), [walk])

  useMountEffect(() => flush)

  return {
    boards,
    sections: sectionState.sections,
    sectionOf: sectionState.sectionOf,
    error,
    preview,
    commit,
    nudge,
    editSections,
    arrange,
    takeBack,
    settled,
    undo,
    redo,
    record: history.record,
    history,
  }
}
