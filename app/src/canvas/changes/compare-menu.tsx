'use client'

import { useState } from 'react'
import type { Changes } from '../../lib/changes-types'
import { cn } from '../../ui'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/components/ui/popover'
import { Check, ChevronDown } from '../../ui/icons'
import { baseText } from './model'
import { familyLabel, familyOf, type PairBoard } from './pairs'
import { ACTION } from './stage'

const HEADING = 'm-0 px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground'

function Choice({
  label,
  note,
  on,
  disabled = false,
  onPick,
}: {
  label: string
  note?: string
  on: boolean
  disabled?: boolean
  onPick: () => void
}) {
  return (
    <button
      type="button"
      aria-current={on ? 'true' : undefined}
      disabled={disabled}
      onClick={onPick}
      className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2 py-1 text-start text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50 aria-[current=true]:bg-accent aria-[current=true]:font-semibold lg:min-h-8"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className="truncate">
          {label}
        </span>
        {note ? <span className="text-xs font-normal text-muted-foreground">{note}</span> : null}
      </span>
      {on ? <Check className="size-4 shrink-0" aria-hidden="true" /> : null}
    </button>
  )
}

/** Picks what the open board is compared with: a version, a variant, or another board of the page. */
export function CompareMenu({
  shown,
  branch,
  boards,
  current,
  chosen,
  onBranch,
  onBoard,
}: {
  /** What the views show now. */
  shown: Changes['base']
  /** The start of the branch: null without a commit, undefined while it is not known. */
  branch: Changes['base'] | undefined
  boards: PairBoard[]
  current: string
  /** The board it is compared with, or null for the branch. */
  chosen: string | null
  onBranch: () => void
  onBoard: (board: PairBoard) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const board = boards.find(({ name }) => name === current)
  const family = board ? familyOf(boards, board) : []
  const variants = family.filter(({ name }) => name !== current)
  const wanted = query.trim().toLowerCase()
  const others = board
    ? boards.filter(
        (item) =>
          item !== board && !family.includes(item) && `${item.title} ${item.name}`.toLowerCase().includes(wanted),
      )
    : []
  const short = shown?.label ?? 'nothing'
  const close = (then: () => void) => () => {
    setOpen(false)
    setQuery('')
    then()
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={`Compare with ${shown ? baseText(shown) : short}`} className={cn(ACTION, 'max-lg:max-w-[40vw]')}>
        <span className="font-normal text-muted-foreground max-lg:hidden">Compare with</span>
        <span className="max-w-50 truncate lg:hidden">{short}</span>
        <span className="max-w-50 truncate max-lg:hidden">{shown ? baseText(shown) : short}</span>
        <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent lang="en" dir="ltr" aria-label="Compare with" className="max-h-[70dvh] w-75 overflow-y-auto">
        <h2 className={HEADING}>Version</h2>
        <Choice
          label={branch ? baseText(branch) : branch === null ? 'No version yet' : 'The start of this branch'}
          note={branch === null ? 'No commit holds boards' : branch?.label === 'last commit' ? 'The boards as you committed them' : 'Where this branch started'}
          on={chosen === null && branch !== null}
          disabled={branch === null && chosen === null}
          onPick={close(onBranch)}
        />
        {variants.length > 0 ? (
          <>
            <h2 className={HEADING}>Variants</h2>
            {variants.map((item) => (
              <Choice key={item.name} label={familyLabel(item)} on={item.name === chosen} onPick={close(() => onBoard(item))} />
            ))}
          </>
        ) : null}
        {board && boards.length > Math.max(1, family.length) ? (
          <>
            <h2 className={HEADING}>Boards of this page</h2>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a board"
              aria-label="Find a board"
              className="mx-2 mt-1 mb-1.5 block h-11 w-[calc(100%-16px)] rounded-[10px] border border-input bg-card px-2.5 text-base text-foreground focus-visible:outline-2 focus-visible:outline-ring lg:h-[34px] lg:text-[13px]"
            />
            {others.map((item) => (
              <Choice key={item.name} label={item.title || item.name} on={item.name === chosen} onPick={close(() => onBoard(item))} />
            ))}
            {others.length === 0 ? <p className="mx-2 my-2 text-xs text-muted-foreground">No board has this name.</p> : null}
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
