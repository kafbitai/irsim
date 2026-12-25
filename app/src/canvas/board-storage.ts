'use client'

import { fromFrame } from './board-frame'
import { useMountEffect } from './use-mount-effect'

type Area = 'local' | 'session'
type Values = Record<string, string>
type Change = { area: Area; op: 'set' | 'remove' | 'clear'; key?: string; value?: string }

const KEY = 'irsim:board-storage'
const MOST_CHARACTERS = 1_000_000
const AREAS: readonly Area[] = ['local', 'session']

const storeOf = (area: Area): Storage => (area === 'local' ? window.localStorage : window.sessionStorage)

const read = (area: Area): Values => {
  try {
    const saved: unknown = JSON.parse(storeOf(area).getItem(KEY) ?? '{}')
    if (typeof saved !== 'object' || saved === null) return {}
    return Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === 'string'))
  } catch {
    return {}
  }
}

export const parseChange = (details: unknown): Change | null => {
  if (typeof details !== 'object' || details === null) return null
  const { area, op, key, value } = details as Record<string, unknown>
  if (area !== 'local' && area !== 'session') return null
  if (op === 'clear') return { area, op }
  if (typeof key !== 'string') return null
  if (op === 'remove') return { area, op, key }
  return op === 'set' && typeof value === 'string' ? { area, op, key, value } : null
}

export const withChange = (values: Values, { op, key = '', value = '' }: Change): Values => {
  if (op === 'clear') return {}
  const rest = Object.entries(values).filter(([name]) => name !== key)
  return Object.fromEntries(op === 'set' ? [...rest, [key, value]] : rest)
}

/** The `name` of a board frame: `public/runtime/prelude.js` reads the saved values from it before the board runs. */
export const storageName = (): string | undefined =>
  typeof window === 'undefined'
    ? undefined
    : JSON.stringify({ irsimStorage: Object.fromEntries(AREAS.map((area) => [area, read(area)])) })

/**
 * Keeps what boards write to `localStorage` and `sessionStorage`. A board has no storage of its own,
 * so its writes come here as messages. All boards share one entry, and cannot reach the others.
 */
export function useBoardStorage() {
  // Syncs with messages from the frames, an external system.
  useMountEffect(() => {
    const onMessage = (event: MessageEvent<{ type?: unknown; details?: unknown }>) => {
      if (event.data?.type !== 'storage' || !fromFrame(event)) return
      const change = parseChange(event.data.details)
      if (!change) return
      const next = JSON.stringify(withChange(read(change.area), change))
      if (next.length > MOST_CHARACTERS) return
      try {
        storeOf(change.area).setItem(KEY, next)
      } catch {
        return
      }
      for (const frame of document.querySelectorAll('iframe')) {
        if (frame.contentWindow !== event.source) frame.contentWindow?.postMessage({ type: 'storage', change }, '*')
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  })
}
