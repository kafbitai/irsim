'use client'

import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useId,
  useState,
  useSyncExternalStore,
} from 'react'
import { useMountEffect } from './use-mount-effect'

/** What was typed but not sent, by name. It outlives the box it was typed in. */
export const createDrafts = () => {
  const values = new Map<string, unknown>()
  const listeners = new Set<() => void>()
  return {
    /** The first reader of a name sets its value, so every box with that name shares one. */
    get: <T,>(name: string, initial: T): T => {
      if (!values.has(name)) values.set(name, initial)
      return values.get(name) as T
    },
    set: (name: string, value: unknown) => {
      values.set(name, value)
      for (const listener of listeners) listener()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    hasUnsent: () => [...values.values()].some(isUnsent),
  }
}

type Drafts = ReturnType<typeof createDrafts>

/** Typed text, or images that are added or on their way. */
const isUnsent = (value: unknown): boolean => {
  if (typeof value === 'string') return value.trim() !== ''
  const { images, uploading } = (value ?? {}) as { images?: unknown[]; uploading?: number }
  return (images?.length ?? 0) > 0 || (uploading ?? 0) > 0
}

const DraftsContext = createContext<Drafts | null>(null)
const mounted = new Set<Drafts>()

/** True while a box that may be out of view holds a draft, so a reload would lose it. */
export const hasKeptDrafts = (): boolean => [...mounted].some((drafts) => drafts.hasUnsent())

/** Keeps the drafts of the boxes below it while they come and go, such as when the tab changes. */
export function KeepDrafts({ children }: { children: ReactNode }) {
  const [drafts] = useState(createDrafts)
  useMountEffect(() => {
    mounted.add(drafts)
    return () => void mounted.delete(drafts)
  })
  return <DraftsContext value={drafts}>{children}</DraftsContext>
}

/** `useState` whose value `KeepDrafts` keeps under `name`. Without a name or a `KeepDrafts` it is local. */
export function useKept<T>(name: string | undefined, initial: T) {
  const shared = useContext(DraftsContext)
  const [own] = useState(createDrafts)
  const [first] = useState(initial)
  const id = useId()
  const drafts = shared && name ? shared : own
  const key = name ?? id
  const read = () => drafts.get(key, first)
  const value = useSyncExternalStore(drafts.subscribe, read, read)
  const set = useCallback(
    (next: T | ((now: T) => T)) =>
      drafts.set(key, typeof next === 'function' ? (next as (now: T) => T)(drafts.get(key, first)) : next),
    [drafts, key, first],
  )
  return [value, set] as const
}
