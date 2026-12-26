'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useCallback } from 'react'
import type { ApprovalChanges, Changes } from '../../lib/changes-types'
import { Shell, Status } from '../canvas'
import { useEvents } from '../comments/use-events'
import { projectUrl } from '../project'
import { useApi } from '../use-api'
import type { PageManifest } from '../types'
import { useTheme } from '../use-theme'
import { canvasHref } from '../variants/variants-model'
import { ChangesView } from './changes-view'
import { CompareMenu } from './compare-menu'
import { baseText, changesHref } from './model'
import { approvalHref, pairChanges, pairHref, type Source, sourceIn } from './pairs'
import { RoundChanges } from './round-changes'
import { loadHeat } from './use-heat'

const noop = () => {}
const DAY = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })

function ChangesPage({ pageId, first, source }: { pageId: string; first: string; source: Exclude<Source, { kind: 'round' }> }) {
  const branch = useApi<Changes>(projectUrl('changes', {}, { page: pageId }))
  const approval = useApi<ApprovalChanges>(projectUrl('changes', {}, { page: pageId, with: 'approval' }))
  const manifest = useApi<PageManifest>(projectUrl('pages.read', { page: pageId }))
  const { refetch: refetchBranch, catchUp: catchUpBranch } = branch
  const { refetch: refetchApproval, catchUp: catchUpApproval } = approval
  const { refetch: refetchManifest, catchUp: catchUpManifest } = manifest
  const refresh = useCallback(() => {
    refetchBranch()
    refetchApproval()
    refetchManifest()
  }, [refetchBranch, refetchApproval, refetchManifest])
  const onRevision = useCallback(
    (revision: string) => {
      const caughtUp = [catchUpBranch(revision), catchUpApproval(revision), catchUpManifest(revision)]
      return caughtUp.includes(true)
    },
    [catchUpBranch, catchUpApproval, catchUpManifest],
  )
  useEvents({ onBoard: refresh, onComments: noop, onApprovals: refetchApproval, onShared: refresh, onCanvas: refresh, onRevision })
  const { theme } = useTheme()
  // Another board or source changes only the address, so the loaded comparisons stay.
  const path = usePathname()
  const chosen = source.kind === 'board' ? source.board : null
  const current = path.startsWith(changesHref(pageId, '')) ? decodeURIComponent(path.split('/').at(-1) ?? first) : first
  // Each source loads on its own: two boards do not wait for the history, and the reverse.
  const state = { branch, approval, board: manifest }[source.kind]
  if (state.status !== 'ready') return <Status state={state} missing={`No page named ${pageId}.`} onRetry={refresh} />
  const boards = manifest.status === 'ready' ? manifest.data.boards : []
  const version = source.kind === 'approval' ? approval : branch
  const changes = chosen !== null ? pairChanges(boards, chosen, current) : version.status === 'ready' ? version.data : null
  if (changes === null) {
    return <Status state={{ status: 'missing' }} missing={`${chosen} and ${current} are not two boards of ${pageId}.`} onRetry={refresh} />
  }
  const known = [...changes.boards, ...changes.unchanged, ...(changes.without ?? [])].find(({ name }) => name === current)
  if (!known) return <Status state={{ status: 'missing' }} missing={`No board named ${current} on ${pageId}.`} onRetry={refresh} />
  const removed = changes.boards.some(({ name, status }) => name === current && status === 'removed')
  const go = (href: string) => window.history.pushState(null, '', href)
  const base = branch.status === 'ready' ? branch.data.base : undefined
  const approvedAt = approval.status === 'ready' ? approval.data.approvedAt[current] : undefined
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
          versions={[
            {
              id: 'branch',
              label: base ? baseText(base) : base === null ? 'No version yet' : 'The start of this branch',
              note: base === null ? 'No commit holds boards' : base?.label === 'last commit' ? 'The boards as you committed them' : 'Where this branch started',
              on: source.kind === 'branch' && base !== null,
              disabled: base === null,
              onPick: () => go(changesHref(pageId, current)),
            },
            {
              id: 'approval',
              label: 'Last approval',
              note: approvedAt ? `Approved on ${DAY.format(new Date(approvedAt))}` : 'No approved version',
              on: source.kind === 'approval',
              disabled: !approvedAt && source.kind !== 'approval',
              onPick: () => go(approvalHref(pageId, current)),
            },
          ]}
          boards={boards}
          current={current}
          chosen={chosen}
          onBoard={(board) => openBoard && go(pairHref(pageId, board, openBoard))}
        />
      }
      onPick={(name) => go(`${changesHref(pageId, name)}${window.location.search}`)}
    />
  )
}

function ChangesSource({ pageId, board }: { pageId: string; board: string }) {
  const source = sourceIn(useSearchParams())
  return source.kind === 'round' ? <RoundChanges key={source.council} council={source.council} round={source.round} /> : <ChangesPage pageId={pageId} first={board} source={source} />
}

/**
 * `/p/<page>/changes/<Board>`: what changed in a board since the branch left the main branch, or with
 * `?with=approval` since the user approved it, or with `?with=board:<Name>` how it differs from
 * another board of the page, or with `?with=council:<id>:<round>` what a round of a climb changed.
 */
export function ChangesRoute({ pageId, board }: { pageId: string; board: string }) {
  return (
    <Shell>
      <ChangesSource key={pageId} pageId={pageId} board={board} />
    </Shell>
  )
}
