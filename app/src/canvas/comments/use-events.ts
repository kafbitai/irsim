'use client'

import { openEventStream } from '../event-stream'
import { useMountEffect } from '../use-mount-effect'

type Handlers = {
  onBoard: (board: string) => void
  onComments: () => void
  onApprovals?: () => void
  onThumb?: (board: string, ok: boolean) => void
  onCanvas?: () => void
  onShared?: () => void
  onOpen?: () => void
  onError?: () => void
  /** The state of the design folder when the stream (re)opened, to compare with the loaded data. */
  onRevision?: (revision: string) => void
}

/**
 * The app's one `EventSource` on `/api/events`; `openEventStream` reconnects it. `onComments`
 * also runs when the stream (re)opens, to catch up on writes missed while it was down. Both
 * handlers are read once, at mount, so they must be stable.
 */
export function useEvents({ onBoard, onComments, onApprovals, onThumb, onCanvas, onShared, onOpen, onError, onRevision }: Handlers) {
  useMountEffect(() => openEventStream((source) => {
    source.addEventListener('open', onComments)
    if (onOpen) source.addEventListener('open', onOpen)
    if (onError) source.addEventListener('error', onError)
    source.addEventListener('comments', onComments)
    if (onApprovals) {
      source.addEventListener('open', onApprovals)
      source.addEventListener('approvals', onApprovals)
    }
    source.addEventListener('board', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent<string>).data) as { board?: unknown }
        if (typeof data.board === 'string') onBoard(data.board)
      } catch {}
    })
    if (onCanvas) source.addEventListener('canvas', onCanvas)
    if (onShared) source.addEventListener('shared', onShared)
    if (onThumb) {
      source.addEventListener('thumb', (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as {
            board?: unknown
            ok?: unknown
          }
          if (typeof data.board === 'string' && typeof data.ok === 'boolean') {
            onThumb(data.board, data.ok)
          }
        } catch {}
      })
    }
    if (onRevision) {
      source.addEventListener('revision', (event) => {
        const { revision } = JSON.parse((event as MessageEvent<string>).data) as { revision: string }
        onRevision(revision)
      })
    }
  }))
}
