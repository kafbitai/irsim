'use client'

import { useSearchParams } from 'next/navigation'
import { useCallback, useState } from 'react'
import { projectUrl } from '../project'
import { useMountEffect } from '../use-mount-effect'
import { chooseSession } from './model'
import type { Session } from './types'

const KEY = 'canvas:session'
const POLL_MS = 5000
/** Every picker of the tab follows a pick made in any of them. */
const PICK_EVENT = 'canvas:session-pick'
const RELOAD_EVENT = 'canvas:session-reload'

/** Lifts the usage limit of a session, so its agent tries again. Every picker reads the result at once. */
export const retrySession = async (id: string): Promise<void> => {
  const response = await fetch(projectUrl('sessions.retry', { session: id }), { method: 'POST' })
  window.dispatchEvent(new Event(RELOAD_EVENT))
  if (!response.ok) throw new Error('The agent could not be tried again.')
}

const readStored = () => {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

const writeStored = (id: string) => {
  try {
    sessionStorage.setItem(KEY, id)
  } catch {}
}

/**
 * The live Claude sessions, polled every 5 s, and the one a send goes to (see `chooseSession`).
 * The `?session=` id and a pick are remembered in `sessionStorage`, so they last for the tab.
 */
export function useSession() {
  const fromUrl = useSearchParams().get('session')
  const [sessions, setSessions] = useState<Session[]>([])
  const [loaded, setLoaded] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [stored] = useState(() => {
    if (fromUrl) writeStored(fromUrl)
    return fromUrl ?? readStored()
  })

  useMountEffect(() => {
    const controller = new AbortController()
    const load = () =>
      fetch(projectUrl('sessions.list'), { cache: 'no-store', signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) return
          setSessions((await response.json()) as Session[])
          setLoaded(true)
        })
        .catch(() => {})
    void load()
    const timer = window.setInterval(load, POLL_MS)
    const onPick = (event: Event) => setPicked((event as CustomEvent<string>).detail)
    window.addEventListener(PICK_EVENT, onPick)
    window.addEventListener(RELOAD_EVENT, load)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener(PICK_EVENT, onPick)
      window.removeEventListener(RELOAD_EVENT, load)
    }
  })

  const pick = useCallback((id: string) => {
    writeStored(id)
    setPicked(id)
    window.dispatchEvent(new CustomEvent(PICK_EVENT, { detail: id }))
  }, [])

  const sessionId = chooseSession({ sessions, fromUrl, stored, picked })
  return { sessions, loaded, sessionId, pick }
}
