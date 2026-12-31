import Link from 'next/link'
import { useServerDown } from '../use-server-status'
import { useState } from 'react'
import type { ComponentUse } from '../../lib/design-system'
import { cn } from '../../ui'
import { ChevronRight } from '../../ui/icons'
import { LinkButton } from './parts'

export const boardHref = (pageId: string, board: string) =>
  `/p/${encodeURIComponent(pageId)}?board=${encodeURIComponent(board)}`

/** A list of boards, each a link that opens the board on the canvas. It starts with `shown` of them. */
export function BoardLinks({
  boards,
  shown,
  className,
  label,
}: {
  boards: ComponentUse[]
  shown: number
  className?: string
  label?: string
}) {
  const [all, setAll] = useState(false)
  if (boards.length === 0) return null
  const serverDown = useServerDown()
  const visible = all ? boards : boards.slice(0, shown)
  return (
    <>
      <ul aria-label={label} className={cn('m-0 flex list-none flex-col p-0', className)}>
        {visible.map((board) => (
          <li
            key={board.name}
            className="flex min-h-8 items-stretch border-t border-border text-[13px] first:border-t-0"
          >
            {board.pageId ? (
              <Link
                href={boardHref(board.pageId, board.name)}
                inert={serverDown}
                className="flex min-w-0 flex-1 items-center gap-2 text-foreground no-underline hover:underline focus-visible:outline-2 focus-visible:outline-ring inert:opacity-50"
              >
                <span className="min-w-0 flex-1 truncate">{board.title}</span>
                <span className="max-w-28 truncate text-xs text-muted-foreground">{board.pageTitle}</span>
                <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
              </Link>
            ) : (
              <span className="min-w-0 flex-1 self-center truncate">{board.title}</span>
            )}
          </li>
        ))}
      </ul>
      {boards.length > visible.length ? (
        <LinkButton onClick={() => setAll(true)}>Show {boards.length - visible.length} more</LinkButton>
      ) : null}
    </>
  )
}
