'use client'

import { useCallback, useState } from 'react'
import type { QuestionMode } from '../lib/settings-store'
import { projectUrl } from './project'
import { useMountEffect } from './use-mount-effect'

/** Reads and updates per-project local settings (currently `questionMode`). Defaults to `'auto'`. */
export function useSettings() {
  const [questionMode, setQuestionModeState] = useState<QuestionMode>('auto')
  const [loaded, setLoaded] = useState(false)

  useMountEffect(() => {
    let active = true
    fetch(projectUrl('settings.read'), { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { questionMode?: unknown } | null) => {
        if (!active) return
        if (data?.questionMode === 'auto' || data?.questionMode === 'interview') {
          setQuestionModeState(data.questionMode)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoaded(true)
      })
    return () => {
      active = false
    }
  })

  const setQuestionMode = useCallback(async (next: QuestionMode) => {
    const previous = questionMode
    setQuestionModeState(next)
    try {
      const response = await fetch(projectUrl('settings.update'), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionMode: next }),
      })
      if (!response.ok) {
        setQuestionModeState(previous)
        return
      }
      const saved = (await response.json().catch(() => null)) as { questionMode?: unknown } | null
      if (saved?.questionMode === 'auto' || saved?.questionMode === 'interview') {
        setQuestionModeState(saved.questionMode)
      }
    } catch {
      setQuestionModeState(previous)
    }
  }, [questionMode])

  return { questionMode, setQuestionMode, loaded }
}
