'use client'

import { usePathname } from 'next/navigation'
import { useCallback } from 'react'
import type { Changes } from '../../lib/changes-types'
import { Shell, Status } from '../canvas'
import { useEvents } from '../comments/use-events'
import { useApi } from '../use-api'
import { useTheme } from '../use-theme'
import { canvasHref } from '../variants/variants-model'
import { ChangesView } from './changes-view'
import { changesHref } from './model'
import { loadHeat } from './use-heat'

const noop = () => {}

function ChangesPage({ pageId, first }: { pageId: string; first: string }) {
  const state = useApi<Changes>(`/api/changes?page=${encodeURIComponent(pageId)}`)
  const { refetch, catchUp } = state
  const refresh = useCallback(() => refetch(), [refetch])
  useEvents({ onBoard: refresh, onComments: noop, onShared: refresh, onCanvas: refresh, onRevision: catchUp })
  const { theme } = useTheme()
  // Another board changes only the address, so the list and the loaded comparison stay.
  const path = usePathname()
  const current = path.startsWith(changesHref(pageId, '')) ? decodeURIComponent(path.split('/').at(-1) ?? first) : first
  const missing = `No board named ${current} on ${pageId}.`
  if (state.status !== 'ready') return <Status state={state} missing={`No page named ${pageId}.`} onRetry={refresh} />
  const { boards, unchanged } = state.data
  const known = [...boards, ...unchanged].find(({ name }) => name === current)
  if (!known) return <Status state={{ status: 'missing' }} missing={missing} onRetry={refresh} />
  const removed = boards.some(({ name, status }) => name === current && status === 'removed')
  return (
    <ChangesView
      changes={state.data}
      current={current}
      title={known.title}
      theme={theme}
      loadHeat={loadHeat}
      back={{ href: removed ? `/p/${encodeURIComponent(pageId)}` : canvasHref(pageId, current), label: 'Back to canvas' }}
      onPick={(name) => window.history.pushState(null, '', changesHref(pageId, name))}
    />
  )
}

/** `/p/<page>/changes/<Board>`: what changed in a board since the branch left the main branch. */
export function ChangesRoute({ pageId, board }: { pageId: string; board: string }) {
  return (
    <Shell>
      <ChangesPage key={pageId} pageId={pageId} first={board} />
    </Shell>
  )
}
