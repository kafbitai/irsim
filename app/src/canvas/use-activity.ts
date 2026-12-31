'use client'

import { useCallback, useState } from 'react'
import type { ActivitySnapshot } from '../lib/activity-store'
import { localUrl } from './project'
import { useMountEffect } from './use-mount-effect'

/**
 * Tracks sanitized per-session turn activity reported by Claude Code plugin hooks
 * via the activity endpoint and SSE `activity` events.
 */
export function useActivity() {
  const [activity, setActivity] = useState<ActivitySnapshot>({})

  const load = useCallback((signal?: AbortSignal) => {
    fetch(localUrl('/activity'), { cache: 'no-store', ...(signal ? { signal } : {}) })
      .then(async (response) => {
        if (!response.ok) return
        const data = (await response.json()) as { sessions?: ActivitySnapshot }
        if (data.sessions && typeof data.sessions === 'object') {
          setActivity(data.sessions)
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

  const onActivity = useCallback((sessions: ActivitySnapshot) => {
    setActivity(sessions)
  }, [])

  return { activity, onActivity, refetch }
}
