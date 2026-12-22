'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { nextServerStatus, probeServerHealth, type ServerStatus } from './server-status'

const RETRY_PROBE_MS = 5000

export function useServerStatus() {
  const [status, setStatus] = useState<ServerStatus>('online')
  const probing = useRef(false)
  const serverDown = status === 'down'

  const onOpen = useCallback(() => {
    setStatus((current) => nextServerStatus(current, { type: 'open' }))
  }, [])

  const probe = useCallback(() => {
    if (probing.current) return
    probing.current = true
    void probeServerHealth()
      .then((ok) => {
        setStatus((current) => nextServerStatus(current, { type: 'probe', ok }))
      })
      .finally(() => {
        probing.current = false
      })
  }, [])

  useEffect(() => {
    if (!serverDown) return
    const timer = window.setInterval(probe, RETRY_PROBE_MS)
    return () => window.clearInterval(timer)
  }, [serverDown, probe])

  return { serverDown, onOpen, onError: probe }
}
