'use client'

import { useCallback, useRef, useState } from 'react'
import type { FileProblem } from '../lib/json-problem'
import { createCatchUp } from './catch-up'
import { serverConnection } from './server-status'
import { useMountEffect } from './use-mount-effect'

export type ApiState<T> =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'failed'; message: string; url: string; problem?: FileProblem | undefined }
  | { status: 'ready'; data: T; /** `performance.now()` when the latest answered request was sent. */ sentAt: number }

/** An answer with an error status. `problem` says where `canvas.json` is not valid JSON. */
class RequestError extends Error {
  constructor(
    message: string,
    readonly problem?: FileProblem,
  ) {
    super(message)
  }
}

const requestError = async (response: Response): Promise<RequestError> => {
  const body = (await response.json().catch(() => null)) as { problem?: FileProblem } | null
  return new RequestError(`HTTP ${response.status}`, body?.problem)
}

/**
 * Fetches `url` on mount. A 404 is reported as `missing`; remount with a `key` to fetch another URL.
 * `refetch` is stable and fetches again: the `ready` data stays until the new data arrives, a later
 * request overtakes an earlier one, and a failed refetch keeps the data it has. `catchUp` takes the
 * revision a new events connection sends, fetches again when the data is of another one, and returns
 * whether it did.
 */
export function useApi<T>(url: string): ApiState<T> & { refetch: () => void; catchUp: (revision: string) => boolean } {
  const [state, setState] = useState<ApiState<T>>({ status: 'loading' })
  const controller = useRef<AbortController | null>(null)
  const loaded = useRef<string | null>(null)
  const refetchRef = useRef<() => void>(() => {})
  const [gate] = useState(() => createCatchUp(() => refetchRef.current()))

  const refetch = useCallback(() => {
    controller.current?.abort()
    const own = new AbortController()
    controller.current = own
    const sentAt = performance.now()
    const load = fetch(url, { cache: 'no-store', signal: own.signal })
      .then(async (response) => {
        const revision = response.headers.get('x-irsim-revision')
        if (response.status === 404) {
          gate.loaded(null)
          loaded.current = null
          return setState({ status: 'missing' })
        }
        if (!response.ok) throw await requestError(response)
        const text = await response.text()
        if (own.signal.aborted) return
        gate.loaded(revision)
        if (text === loaded.current) {
          return setState((current) => (current.status === 'ready' ? { ...current, sentAt } : current))
        }
        loaded.current = text
        setState({ status: 'ready', data: JSON.parse(text) as T, sentAt })
      })
      .catch((error: unknown) => {
        if (own.signal.aborted) return
        gate.loaded(null)
        const message = String((error as Error)?.message ?? error)
        const problem = error instanceof RequestError ? error.problem : undefined
        setState((current) => (current.status === 'ready' ? current : { status: 'failed', message, url, problem }))
      })
    serverConnection.load(load)
  }, [url, gate])

  useMountEffect(() => {
    refetchRef.current = refetch
    refetch()
    return () => controller.current?.abort()
  })

  return { ...state, refetch, catchUp: gate.connected }
}
