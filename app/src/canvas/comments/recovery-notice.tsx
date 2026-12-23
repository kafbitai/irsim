'use client'

import { useEffect, useRef, useState } from 'react'
import type { ShownLimits } from './recovery'
import { endedLimits, recoveryText } from './recovery'
import { useSession } from './use-session'

/**
 * Calls `onRecovered` once with a message when a usage limit that this tab showed ends. It waits
 * while `isBusy`, so it never takes the place of another toast. It is a component of its own, so
 * a poll of the sessions does not render the page again.
 */
export function RecoveryNotice({
  isBusy,
  onRecovered,
}: {
  isBusy: boolean
  onRecovered: (message: string) => void
}) {
  const { sessions } = useSession()
  const shown = useRef<ShownLimits>(new Map())
  const [message, setMessage] = useState<string | null>(null)
  // `sessions` is a new array on every poll of the server, an external system.
  useEffect(() => {
    const next = endedLimits(shown.current, sessions)
    shown.current = next.shown
    const text = recoveryText(next.ended)
    if (text) setMessage(text)
  }, [sessions])
  // Hands the message to the toast, whose timer is an external system, once the toast is free.
  useEffect(() => {
    if (message === null || isBusy) return
    onRecovered(message)
    setMessage(null)
  }, [message, isBusy, onRecovered])
  return null
}
