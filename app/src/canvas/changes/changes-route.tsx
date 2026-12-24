'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useCallback } from 'react'
import type { Changes } from '../../lib/changes-types'
import { Shell, Status } from '../canvas'
import { useEvents } from '../comments/use-events'
import { useApi } from '../use-api'
import type { PageManifest } from '../types'
import { useTheme } from '../use-theme'
import { canvasHref } from '../variants/variants-model'
import { ChangesView } from './changes-view'
import { CompareMenu } from './compare-menu'
import { changesHref } from './model'
import { pairChanges, pairHref, withBoard } from './pairs'
import { loadHeat } from './use-heat'

const noop = () => {}

function ChangesPage({ pageId, first }: { pageId: string; first: string }) {
  const branch = useApi<Changes>(`/api/changes?page=${encodeURIComponent(pageId)}`)
  const manifest = useApi<PageManifest>(`/api/pages/${encodeURIComponent(pageId)}`)
  const { refetch: refetchBranch, catchUp: catchUpBranch } = branch
  const { refetch: refetchManifest, catchUp: catchUpManifest } = manifest
  const refresh = useCallback(() => {
    refetchBranch()
    refetchManifest()
  }, [refetchBranch, refetchManifest])
  const onRevision = useCallback(
    (revision: string) => {
      const caughtUp = [catchUpBranch(revision), catchUpManifest(revision)]
      return caughtUp.includes(true)
    },
    [catchUpBranch, catchUpManifest],
  )
  useEvents({ onBoard: refresh, onComments: noop, onShared: refresh, onCanvas: refresh, onRevision })
  const { theme } = useTheme()
  // Another board or source changes only the address, so the loaded comparisons stay.
  const path = usePathname()
  const chosen = withBoard(useSearchParams())
  const current = path.startsWith(changesHref(pageId, '')) ? decodeURIComponent(path.split('/').at(-1) ?? first) : first
  // The two sources load on their own: two boards do not wait for the history, and the reverse.
  const source = chosen === null ? branch : manifest
  if (source.status !== 'ready') return <Status state={source} missing={`No page named ${pageId}.`} onRetry={refresh} />
  const boards = manifest.status === 'ready' ? manifest.data.boards : []
  const changes = chosen === null ? (branch.status === 'ready' ? branch.data : null) : pairChanges(boards, chosen, current)
  if (changes === null) {
    return <Status state={{ status: 'missing' }} missing={`${chosen} and ${current} are not two boards of ${pageId}.`} onRetry={refresh} />
  }
  const known = [...changes.boards, ...changes.unchanged].find(({ name }) => name === current)
  if (!known) return <Status state={{ status: 'missing' }} missing={`No board named ${current} on ${pageId}.`} onRetry={refresh} />
  const removed = changes.boards.some(({ name, status }) => name === current && status === 'removed')
  const go = (href: string) => window.history.pushState(null, '', href)
  const openBoard = boards.find(({ name }) => name === current)
  return (
    <ChangesView
      changes={changes}
      current={current}
      title={known.title}
      theme={theme}
      loadHeat={loadHeat}
      back={{ href: removed ? `/p/${encodeURIComponent(pageId)}` : canvasHref(pageId, current), label: 'Back to canvas' }}
      sourceMenu={
        <CompareMenu
          shown={changes.base}
          branch={branch.status === 'ready' ? branch.data.base : undefined}
          boards={boards}
          current={current}
          chosen={chosen}
          onBranch={() => go(changesHref(pageId, current))}
          onBoard={(board) => openBoard && go(pairHref(pageId, board, openBoard))}
        />
      }
      onPick={(name) => go(`${changesHref(pageId, name)}${chosen === null ? '' : window.location.search}`)}
    />
  )
}

/**
 * `/p/<page>/changes/<Board>`: what changed in a board since the branch left the main branch, or with
 * `?with=board:<Name>` how it differs from another board of the page.
 */
export function ChangesRoute({ pageId, board }: { pageId: string; board: string }) {
  return (
    <Shell>
      <ChangesPage key={pageId} pageId={pageId} first={board} />
    </Shell>
  )
}
