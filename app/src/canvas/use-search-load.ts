'use client'

import { useEffect, useState } from 'react'
import { knownSearch } from './known-search'
import { projectUrl } from './project'
import type { SearchData } from './search-dialog'

const SLOW_MS = 3000
const RETRY_MS = 5000

/**
 * `loading`: nothing to show yet. `slow`: the answer takes long. `failed`: the server answered with an
 * error. `offline`: the server does not answer. All but `loading` search what the browser has loaded.
 */
export type SearchStatus = 'loading' | 'slow' | 'ready' | 'failed' | 'offline'

/** Loads the search answer into `knownSearch`, and again after a failure and when the server is back. */
export function useSearchLoad(offline: boolean): { status: SearchStatus; retry: () => void } {
  const [status, setStatus] = useState<SearchStatus>(() => (knownSearch.answered() ? 'ready' : 'loading'))
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (offline) {
      setStatus((current) => (current === 'loading' ? 'slow' : current))
      return
    }
    const controller = new AbortController()
    let again: ReturnType<typeof setTimeout> | undefined
    const slow = setTimeout(() => setStatus('slow'), SLOW_MS)
    const load = () => {
      fetch(projectUrl('search'), { signal: controller.signal, cache: 'no-store' })
        .then((response) => (response.ok ? (response.json() as Promise<SearchData>) : Promise.reject(new Error('search'))))
        .then((data) => {
          if (controller.signal.aborted) return
          clearTimeout(slow)
          knownSearch.answer(data)
          setStatus('ready')
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          clearTimeout(slow)
          setStatus(error instanceof TypeError ? 'offline' : 'failed')
          again = setTimeout(load, RETRY_MS)
        })
    }
    load()
    return () => {
      controller.abort()
      clearTimeout(again)
      clearTimeout(slow)
    }
  }, [offline, attempt])

  const retry = () => {
    setStatus('slow')
    setAttempt((count) => count + 1)
  }
  return { status: offline ? 'offline' : status, retry }
}
