'use client'

import { useCallback, useEffect, useState } from 'react'
import type { ChangedBoard } from '../../lib/changes-types'
import type { HeatMap } from '../../lib/heat-map'
import { projectUrl } from '../project'

/** Gives the heat map of a pair in a theme. The canvas asks its server; an exported site can read a file it holds. */
export type LoadHeat = (board: ChangedBoard, theme: string, signal: AbortSignal) => Promise<HeatMap>

export type HeatResult = { heat: HeatMap } | { error: string }

const keyOf = (board: ChangedBoard, theme: string): string =>
  [board.before?.src, board.after?.src, theme].join('\n')

/** Loads the heat maps of `wanted`, one after the other in that order, and keeps the ones it has. */
export function useHeat(load: LoadHeat | undefined, wanted: ChangedBoard[], theme: string) {
  const [results, setResults] = useState<Record<string, HeatResult>>({})
  const next = load && wanted.find((board) => board.before && board.after && !results[keyOf(board, theme)])

  // Syncs with the loader, an external system.
  useEffect(() => {
    if (!load || !next) return
    const own = new AbortController()
    const keep = (result: HeatResult) => {
      if (!own.signal.aborted) setResults((current) => ({ ...current, [keyOf(next, theme)]: result }))
    }
    load(next, theme, own.signal).then(
      (heat) => keep({ heat }),
      (error: unknown) => keep({ error: error instanceof Error ? error.message : String(error) }),
    )
    return () => own.abort()
  }, [load, next, theme])

  const resultOf = (board: ChangedBoard): HeatResult | undefined => results[keyOf(board, theme)]
  const retry = useCallback(
    (board: ChangedBoard) => setResults(({ [keyOf(board, theme)]: _gone, ...rest }) => rest),
    [theme],
  )
  return { resultOf, retry }
}

export const loadHeat: LoadHeat = async ({ before, after }, theme, signal) => {
  if (!before || !after) throw new Error('A heat map needs two versions.')
  const url = projectUrl('changes.heat', {}, {
    before: before.src,
    after: after.src,
    beforeSize: `${before.width}x${before.height}`,
    afterSize: `${after.width}x${after.height}`,
    theme,
  })
  const response = await fetch(url, { cache: 'no-store', signal })
  const body = (await response.json().catch(() => ({}))) as HeatMap & { error?: string }
  if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`)
  return body
}
