import type { ApprovalState } from './use-approvals'

export type PendingBoards = { changed: string[]; added: string[] }

export type PendingEntry = { name: string; state: 'changed' | 'new' }

export const pendingOf = (
  names: string[],
  stateOf: (name: string) => ApprovalState | undefined,
): PendingBoards => {
  const changed: string[] = []
  const added: string[] = []
  for (const name of names) {
    const state = stateOf(name)
    if (state === 'changed') changed.push(name)
    else if (state === 'new') added.push(name)
  }
  return { changed, added }
}

/** The New and Changed boards in send order, each with its badge state. */
export const pendingList = (pending: PendingBoards): PendingEntry[] => [
  ...pending.changed.map((name) => ({ name, state: 'changed' as const })),
  ...pending.added.map((name) => ({ name, state: 'new' as const })),
]

/** The names sent by Approve N boards and build: only New and Changed boards. */
export const pendingNames = (pending: PendingBoards): string[] => [
  ...pending.changed,
  ...pending.added,
]

export const approveLabel = (count: number, narrow = false): string => {
  if (narrow) return `Approve all (${count})`
  return `Approve ${count} ${count === 1 ? 'board' : 'boards'} and build`
}

/** Short label for the top bar button; the full sentence stays on aria-label and tooltip. */
export const shortApproveLabel = (count: number): string => `Approve ${count}`

export const wholePageApproveLabel = (count: number): string =>
  `Approve the whole page (${count})`
