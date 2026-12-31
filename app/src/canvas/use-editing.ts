'use client'

import { useCallback, useEffect, useState } from 'react'
import type { EditingSnapshot } from '../lib/editing-store'
import { localUrl } from './project'
import { useMountEffect } from './use-mount-effect'

const TICK_MS = 1000

/**
 * Tracks active board editing reports from the editing endpoint and SSE `editing` events,
 * plus boards changed by the file watcher since the user last looked.
 */
export function useEditing() {
  const [editing, setEditing] = useState<EditingSnapshot>({})
  const [updatedBoards, setUpdatedBoards] = useState<ReadonlySet<string>>(() => new Set())
  const [now, setNow] = useState(() => Date.now())

  const load = useCallback((signal?: AbortSignal) => {
    fetch(localUrl('/editing'), { cache: 'no-store', ...(signal ? { signal } : {}) })
      .then(async (response) => {
        if (!response.ok) return
        const data = (await response.json()) as { boards?: EditingSnapshot }
        if (data.boards && typeof data.boards === 'object') {
          setEditing(data.boards)
          setNow(Date.now())
        }
      })
      .catch(() => undefined)
  }, [])

  const refetch = useCallback(() => load(), [load])

  useMountEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  })

  const hasActiveEdits = Object.values(editing).some((entries) =>
    entries.some((entry) => entry.expiresAt > now),
  )

  // Tick every second only while at least one board is actively being edited.
  useEffect(() => {
    if (!hasActiveEdits) return
    const timer = window.setInterval(() => {
      const tick = Date.now()
      setNow(tick)
    }, TICK_MS)
    return () => window.clearInterval(timer)
  }, [hasActiveEdits])

  const onEditing = useCallback((boards: EditingSnapshot) => {
    setEditing(boards)
    setNow(Date.now())
  }, [])

  const markUpdated = useCallback((board: string) => {
    setUpdatedBoards((prev) => {
      if (prev.has(board)) return prev
      const next = new Set(prev)
      next.add(board)
      return next
    })
  }, [])

  const clearUpdated = useCallback((board: string) => {
    setUpdatedBoards((prev) => {
      if (!prev.has(board)) return prev
      const next = new Set(prev)
      next.delete(board)
      return next
    })
  }, [])

  return { editing, updatedBoards, now, onEditing, refetch, markUpdated, clearUpdated }
}
