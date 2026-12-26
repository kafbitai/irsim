'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback } from 'react'
import type { Council } from '../../lib/council/council-types'
import type { FoundAgent } from '../../lib/council/find-agents'
import { Shell, Status } from '../canvas'
import { useEvents } from '../comments/use-events'
import { localUrl, projectUrl } from '../project'
import type { PageManifest } from '../types'
import { useApi } from '../use-api'
import { useTheme } from '../use-theme'
import { canvasHref } from '../variants/variants-model'
import { CouncilSetup } from './council-setup'
import { CouncilView } from './council-view'
import { councilHref } from './model'

const noop = () => {}

function CouncilPage({ pageId, board }: { pageId: string; board: string }) {
  const latest = useApi<{ council: Council | null }>(localUrl('/council', { page: pageId, board }))
  const found = useApi<{ agents: FoundAgent[] }>(localUrl('/council/agents'))
  const manifest = useApi<PageManifest>(projectUrl('pages.read', { page: pageId }))
  const { refetch } = latest
  const { refetch: refetchManifest, catchUp } = manifest
  const { refetch: refetchAgents } = found
  const retry = useCallback(() => {
    refetch()
    refetchManifest()
    refetchAgents()
  }, [refetch, refetchManifest, refetchAgents])
  const onRevision = useCallback((revision: string) => catchUp(revision), [catchUp])
  useEvents({ onBoard: noop, onComments: noop, onCanvas: refetchManifest, onCouncil: refetch, onRevision })
  const { theme } = useTheme()
  const router = useRouter()
  const search = useSearchParams()
  const wanted = search.get('new')
  const wantsNew = wanted !== null
  for (const state of [manifest, latest, found]) {
    if (state.status !== 'ready') return <Status state={state} missing={`No page named ${pageId}.`} onRetry={retry} />
  }
  if (manifest.status !== 'ready' || latest.status !== 'ready' || found.status !== 'ready') return null
  const placed = manifest.data.boards.find(({ name }) => name === board)
  if (!placed) return <Status state={{ status: 'missing' }} missing={`No board named ${board} on ${pageId}.`} onRetry={retry} />
  const { council } = latest.data
  const here = councilHref(pageId, board)
  const backHref = canvasHref(pageId, board)
  if (council && !wantsNew) {
    return <CouncilView key={council.id} council={council} agents={found.data.agents} theme={theme} backHref={backHref} newHref={`${here}?new`} tab={search.get('view') === 'climb' ? 'climb' : 'table'} onTab={(tab) => window.history.replaceState(null, '', tab === 'climb' ? `${here}?view=climb` : here)} />
  }
  return (
    <CouncilSetup
      page={pageId}
      board={board}
      title={placed.title ?? board}
      width={placed.width}
      agents={found.data.agents}
      mode={wanted === 'climb' || (council?.climb && wanted !== 'review') ? 'climb' : 'review'}
      last={council}
      backHref={council ? here : backHref}
      onStarted={() => {
        refetch()
        router.replace(here)
      }}
    />
  )
}

/** `/p/<page>/council/<Board>`: the newest council of a board, or its setup when there is none or with `?new`. */
export function CouncilRoute({ pageId, board }: { pageId: string; board: string }) {
  return (
    <Shell>
      <CouncilPage key={`${pageId}/${board}`} pageId={pageId} board={board} />
    </Shell>
  )
}
