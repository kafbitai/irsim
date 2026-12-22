'use client'

import { useCallback, useRef, useState } from 'react'
import { useMountEffect } from '../use-mount-effect'

export const NO_ANSWER = 'The canvas did not answer. Check that irsim is running, then try again.'

/** Calls the canvas and returns its JSON. The message of the error is the reason the canvas gave. */
export const call = async <T>(url: string, method = 'GET', body?: unknown): Promise<T> => {
  let response: Response
  try {
    response = await fetch(url, {
      method,
      cache: 'no-store',
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch {
    throw new Error(NO_ANSWER)
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: unknown }) | null
  if (response.ok && data !== null) return data
  throw new Error(
    typeof data?.error === 'string' ? data.error : `The canvas answered with an error (${response.status}).`,
  )
}

export const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export type Resource<T> = {
  data: T | null
  error: string | null
  loading: boolean
  /** Shows the loading state, as Try again does. */
  retry: () => void
  /** Reads again and keeps what is shown until the answer. */
  refresh: () => void
  set: (data: T) => void
}

export function useResource<T>(url: string): Resource<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true,
  })
  const latest = useRef(0)
  const refresh = useCallback(() => {
    const turn = ++latest.current
    void call<T>(url).then(
      (data) => turn === latest.current && setState({ data, error: null, loading: false }),
      (error: unknown) =>
        turn === latest.current && setState({ data: null, error: reasonOf(error), loading: false }),
    )
  }, [url])
  const retry = useCallback(() => {
    setState({ data: null, error: null, loading: true })
    refresh()
  }, [refresh])
  const set = useCallback((data: T) => {
    latest.current++
    setState({ data, error: null, loading: false })
  }, [])
  useMountEffect(refresh)
  return { ...state, retry, refresh, set }
}
