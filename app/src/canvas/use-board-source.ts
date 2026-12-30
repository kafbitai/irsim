'use client'

import { useEffect, useState } from 'react'
import { projectUrl } from './project'

export const fetchBoard = (
  name: string,
  kind: 'image' | 'source',
  signal?: AbortSignal,
  query?: Record<string, string>,
): Promise<Response> => {
  const base = projectUrl(kind === 'source' ? 'boards.source' : 'boards.image', { board: name })
  const qs = query ? new URLSearchParams(query).toString() : ''
  const url = qs ? `${base}${base.includes('?') ? '&' : '?'}${qs}` : base
  return fetch(url, signal ? { signal } : {}).then((response) => {
    if (response.ok) return response
    return response.text().then((reason) => {
      throw new Error(reason || `the ${kind} of ${name} failed`)
    })
  })
}

export type BoardSource = { text: string } | { reason: string }

// WebKit allows the `copy` command only inside the click, so the source is fetched before the click.
export function useBoardSource(
  menu: object | null,
  name: string | null,
  onFail: (reason: string) => void,
): BoardSource | null {
  const [loaded, setLoaded] = useState<{ menu: object; source: BoardSource } | null>(null)
  useEffect(() => {
    if (!menu || !name) return
    const abort = new AbortController()
    fetchBoard(name, 'source', abort.signal)
      .then((response) => response.text())
      .then((text) => setLoaded({ menu, source: { text } }))
      .catch((failure: unknown) => {
        if (abort.signal.aborted) return
        const reason = String((failure as Error)?.message ?? failure)
        setLoaded({ menu, source: { reason } })
        onFail(reason)
      })
    return () => abort.abort()
  }, [menu, name, onFail])
  return loaded !== null && loaded.menu === menu ? loaded.source : null
}
