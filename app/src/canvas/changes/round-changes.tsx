'use client'

import { useCallback } from 'react'
import type { Changes } from '../../lib/changes-types'
import { Status } from '../canvas'
import { useEvents } from '../comments/use-events'
import { councilHref } from '../council/model'
import { localUrl } from '../project'
import { useApi } from '../use-api'
import { useTheme } from '../use-theme'
import { ChangesView } from './changes-view'
import { roundHref } from './pairs'
import { loadHeat } from './use-heat'

const noop = () => {}

/** The rounds of a climb in the change views, each against the version it was judged against. */
export function RoundChanges({ council, round }: { council: string; round: number }) {
  const state = useApi<{ page: string; board: string; title: string; changes: Changes }>(localUrl(`/council/${encodeURIComponent(council)}/changes`))
  const { refetch } = state
  const onRevision = useCallback(() => false, [])
  useEvents({ onBoard: noop, onComments: noop, onCouncil: refetch, onRevision })
  const { theme } = useTheme()
  if (state.status !== 'ready') return <Status state={state} missing="This climb does not exist any more." onRetry={refetch} />
  const { page, board, title, changes } = state.data
  const current = changes.boards.find(({ name }) => name === `round-${round}`)
  if (!current) return <Status state={{ status: 'missing' }} missing={`Round ${round} has no pictures to compare.`} onRetry={refetch} />
  return (
    <ChangesView
      changes={{ ...changes, base: { label: current.labels?.before ?? '' } }}
      current={current.name}
      title={title}
      theme={theme}
      loadHeat={loadHeat}
      back={{ href: `${councilHref(page, board)}?view=climb`, label: 'Back to council' }}
      onPick={(name) => window.history.pushState(null, '', roundHref(page, board, council, Number(name.slice('round-'.length))))}
    />
  )
}
