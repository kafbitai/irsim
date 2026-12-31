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
import { ensureProjectRoot, getProjectRoot, subscribeProjectRoot } from './project-identity'
import { useMountEffect } from './use-mount-effect'

const STORAGE_PREFIX = 'irsim:drafts:'
const storageKey = (root: string) => `${STORAGE_PREFIX}${root}`

const isPersistableKey = (name: string): boolean =>
  name === 'prompt' || name === 'prompt:variants' || name.endsWith(':text') || name.startsWith('reply:')

const isNonEmptyValue = (value: unknown): boolean => {
  if (typeof value === 'string') return value.trim() !== ''
  if (typeof value === 'object' && value !== null && 'on' in value) {
    const { on, chosen } = value as { on?: unknown; chosen?: unknown[] }
    return Boolean(on) || (Array.isArray(chosen) && chosen.length > 0)
  }
  return false
}

const readStoredDrafts = (root: string): Record<string, unknown> => {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(storageKey(root))
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return parsed as Record<string, unknown>
  } catch {
    return {}
  }
}

const writeStoredDrafts = (root: string, entries: Record<string, unknown>): boolean => {
  if (typeof window === 'undefined') return true
  try {
    if (Object.keys(entries).length === 0) window.localStorage.removeItem(storageKey(root))
    else window.localStorage.setItem(storageKey(root), JSON.stringify(entries))
    return true
  } catch {
    return false
  }
}

/** What was typed but not sent, by name. It outlives the box it was typed in and reloads per project. */
export const createDrafts = () => {
  const values = new Map<string, unknown>()
  const restored = new Set<string>()
  const listeners = new Set<() => void>()
  let projectRoot: string | null = null
  let persistFailed = false

  const emit = () => {
    for (const listener of listeners) listener()
  }

  const persist = () => {
    if (!projectRoot) return
    const next: Record<string, unknown> = {}
    for (const [key, value] of values) {
      if (isPersistableKey(key) && isNonEmptyValue(value)) next[key] = value
    }
    const ok = writeStoredDrafts(projectRoot, next)
    if (!ok !== persistFailed) {
      persistFailed = !ok
      emit()
    }
  }

  const hydrate = (root: string) => {
    if (projectRoot === root) return
    projectRoot = root
    const saved = readStoredDrafts(root)
    let changed = false
    for (const [key, value] of Object.entries(saved)) {
      if (!isPersistableKey(key) || !isNonEmptyValue(value)) continue
      const current = values.get(key)
      if (current === undefined || !isNonEmptyValue(current)) {
        values.set(key, value)
        restored.add(key)
        changed = true
      }
    }
    if (changed) emit()
    persist()
  }

  return {
    /** The first reader of a name sets its value, so every box with that name shares one. */
    get: <T,>(name: string, initial: T): T => {
      if (!values.has(name)) values.set(name, initial)
      return values.get(name) as T
    },
    set: (name: string, value: unknown) => {
      values.set(name, value)
      if (typeof value === 'string' && value.trim() === '') restored.delete(name)
      else if (restored.has(name) && !isNonEmptyValue(value)) restored.delete(name)
      if (isPersistableKey(name)) persist()
      emit()
    },
    isRestored: (name: string) => restored.has(name),
    clearRestored: (name: string) => {
      if (!restored.delete(name)) return
      emit()
    },
    hydrate,
    storageFailed: () => persistFailed,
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

/** Keeps the drafts of the boxes below it while they come and go, such as when the tab changes or reloads. */
export function KeepDrafts({ children }: { children: ReactNode }) {
  const [drafts] = useState(createDrafts)
  useMountEffect(() => {
    mounted.add(drafts)
    const syncRoot = () => {
      const root = getProjectRoot()
      if (root) drafts.hydrate(root)
    }
    syncRoot()
    const unsubscribe = subscribeProjectRoot(syncRoot)
    void ensureProjectRoot()
    return () => {
      unsubscribe()
      mounted.delete(drafts)
    }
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

/** True when the draft stored under `name` was restored from browser storage after a reload. */
export function useKeptRestored(name: string | undefined): [boolean, () => void] {
  const shared = useContext(DraftsContext)
  const read = () => (shared && name ? shared.isRestored(name) : false)
  const restored = useSyncExternalStore(
    shared ? shared.subscribe : () => () => {},
    read,
    () => false,
  )
  const clear = useCallback(() => {
    if (shared && name) shared.clearRestored(name)
  }, [shared, name])
  return [restored, clear]
}
