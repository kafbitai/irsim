'use client'

import { useSyncExternalStore } from 'react'
import { serverConnection } from './server-status'

/** True while the irsim server does not answer: nothing can be saved, and a page link would leave irsim. */
export const useServerDown = (): boolean =>
  useSyncExternalStore(serverConnection.subscribe, serverConnection.isDown, () => false)
