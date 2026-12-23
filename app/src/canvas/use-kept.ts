'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { closedState, type KeptEvent, type KeptState, keptState, releasedState, titlesNow } from './kept-message'
import { isGesturing, onGesturesEnd } from './pointer-gesture'
import { UNDO_NOTICE_MS } from './toast'
import { useStableCallback } from './use-stable-callback'

/** Outlives the page, so a page opened again stays quiet about the boards whose message has closed. */
let quiet: KeptState['quiet'] = new Map()

/**
 * The message for boards the server kept against an outside write of `page`. During a drag nothing changes:
 * the events wait for `settled`, which resolves when the edit of the drag is saved. The message closes after
 * eight seconds of being on screen in a visible tab; `hidden` says that another message has its place.
 */
export function useKept({
  page,
  titleOf,
  settled,
  hidden,
}: {
  page: string
  titleOf: (name: string) => string
  settled: () => Promise<unknown>
  hidden: boolean
}) {
  const [state, setState] = useState<KeptState>(() => ({ open: null, quiet }))
  const waiting = useRef<((current: KeptState) => KeptState)[]>([])
  /** How many ended gestures have an edit that may not be saved yet. */
  const settling = useRef(0)

  const drain = useStableCallback(() => {
    if (isGesturing() || settling.current > 0) return
    const steps = waiting.current
    waiting.current = []
    if (steps.length > 0) setState((current) => steps.reduce((next, step) => step(next), current))
  })
  const push = useStableCallback((step: (current: KeptState) => KeptState) => {
    waiting.current.push(step)
    drain()
  })
  // The end of a gesture comes from outside React.
  useEffect(
    () =>
      onGesturesEnd(() => {
        settling.current += 1
        void settled().then(() => {
          settling.current -= 1
          drain()
        })
      }),
    [settled, drain],
  )

  const onKept = useStableCallback((event: KeptEvent) => {
    if (event.page !== page) return
    const heldTitle = titlesNow(
      event.boards.map((board) => board.name),
      titleOf,
    )
    push((current) => keptState(current, event, heldTitle))
  })
  const onReleased = useStableCallback((event: { page: string; boards: string[] }) => {
    if (event.page === page) push((current) => releasedState(current, event.boards))
  })
  const release = useCallback((names: string[]) => setState((current) => releasedState(current, names)), [])
  /** Starts the time of the message again. */
  const restart = useCallback(
    () => setState((current) => (current.open ? { ...current, open: { ...current.open, turn: current.open.turn + 1 } } : current)),
    [],
  )

  const { open } = state
  const isShown = open !== null && !hidden
  // Set when the message first shows, so a repeat or a message that had its place does not read it out again.
  const [spoken, setSpoken] = useState('')
  const next = open === null ? '' : isShown ? open.spoken : spoken
  if (next !== spoken) setSpoken(next)
  const turn = open?.turn
  // Closes the message on a timer that runs only while the tab is visible.
  useEffect(() => {
    if (!isShown) return
    let timer = 0
    const start = () => {
      window.clearTimeout(timer)
      if (document.visibilityState === 'hidden') return
      timer = window.setTimeout(() => setState((current) => closedState(current, page)), UNDO_NOTICE_MS)
    }
    start()
    document.addEventListener('visibilitychange', start)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', start)
    }
  }, [isShown, turn, page])
  useEffect(() => {
    quiet = state.quiet
  }, [state.quiet])

  return { open: isShown ? open : null, spoken, onKept, onReleased, release, restart }
}
