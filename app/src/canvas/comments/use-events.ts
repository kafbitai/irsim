'use client'

import type { ActivitySnapshot } from '../../lib/activity-store'
import type { EditingSnapshot } from '../../lib/editing-store'
import type { CanvasEvent } from '../../lib/events'
import { openEventStream } from '../event-stream'
import { useMountEffect } from '../use-mount-effect'

type DataOf<Name extends CanvasEvent['event']> = Extract<CanvasEvent, { event: Name }>['data']

type Handlers = {
  onBoard: (board: string) => void
  onComments: () => void
  onApprovals?: () => void
  onThumb?: (board: string, ok: boolean) => void
  onEditing?: (boards: EditingSnapshot) => void
  onActivity?: (sessions: ActivitySnapshot) => void
  onCanvas?: () => void
  onShared?: () => void
  /** A council started, moved on or ended. */
  onCouncil?: () => void
  /** The server kept boards against an outside write. */
  onKept?: (data: DataOf<'kept'>) => void
  /** Boards no longer stand where the server kept them. */
  onReleased?: (data: DataOf<'released'>) => void
  onOpen?: () => void
  onError?: () => void
  /** The state of the design folder when the stream (re)opened, to compare with the loaded data. */
  onRevision?: (revision: string) => void
}

/**
 * The app's one `EventSource` on the events of the project; `openEventStream` reconnects it. `onComments`
 * also runs when the stream (re)opens, to catch up on writes missed while it was down. Both
 * handlers are read once, at mount, so they must be stable.
 */
export function useEvents({ onBoard, onComments, onApprovals, onThumb, onEditing, onActivity, onCanvas, onShared, onCouncil, onKept, onReleased, onOpen, onError, onRevision }: Handlers) {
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
    if (onCouncil) {
      source.addEventListener('open', onCouncil)
      source.addEventListener('council', onCouncil)
    }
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
    if (onEditing) {
      source.addEventListener('editing', (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as {
            boards?: EditingSnapshot
          }
          if (data.boards && typeof data.boards === 'object') {
            onEditing(data.boards)
          }
        } catch {}
      })
    }
    if (onActivity) {
      source.addEventListener('activity', (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as {
            sessions?: ActivitySnapshot
          }
          if (data.sessions && typeof data.sessions === 'object') {
            onActivity(data.sessions)
          }
        } catch {}
      })
    }
    if (onKept) source.addEventListener('kept', (event) => onKept(JSON.parse((event as MessageEvent<string>).data)))
    if (onReleased) source.addEventListener('released', (event) => onReleased(JSON.parse((event as MessageEvent<string>).data)))
    if (onRevision) {
      source.addEventListener('revision', (event) => {
        const { revision } = JSON.parse((event as MessageEvent<string>).data) as { revision: string }
        onRevision(revision)
      })
    }
  }))
}
