'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { offlineQueue, type OfflineQueueSnapshot } from './offline-queue'
import { ensureProjectRoot, getProjectRoot, subscribeProjectRoot } from './project-identity'
import { serverConnection } from './server-status'

const EMPTY: OfflineQueueSnapshot = { ops: [], storageError: null }

/** Reactive view of the browser's offline outbox. Automatically loads per project and replays on reconnect. */
export function useOfflineQueue(): OfflineQueueSnapshot {
  const snapshot = useSyncExternalStore(
    offlineQueue.subscribe,
    offlineQueue.getSnapshot,
    () => EMPTY,
  )

  useEffect(() => {
    const syncProject = async () => {
      const root = getProjectRoot() ?? (await ensureProjectRoot())
      if (!root) return
      await offlineQueue.setProject(root)
      if (!serverConnection.isDown()) void offlineQueue.replay()
    }
    void syncProject()
    const unsubRoot = subscribeProjectRoot(() => {
      void syncProject()
    })
    const unsubServer = serverConnection.subscribe(() => {
      if (!serverConnection.isDown()) void offlineQueue.replay()
    })
    return () => {
      unsubRoot()
      unsubServer()
    }
  }, [])

  return snapshot
}

export { offlineCounts } from './offline-queue'
