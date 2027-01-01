'use client'

import { type FocusEvent, memo, type ReactElement } from 'react'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui'
import { Tooltip, TooltipArrow, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/components/ui/tooltip'
import { Hand, MessageSquare, MousePointer2, Play } from '../ui/icons'
import type { PlacedBoard } from './geometry'
import { isNarrowLayout, type LayoutMode } from './use-layout-mode'

export type Tool = 'move' | 'hand' | 'comment'

const FLOATING = 'shadow-[0_14px_36px_rgba(20,22,26,0.14)]'
const GROUP_LABEL = 'px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground'

const TIP = 'border-foreground bg-foreground text-background dark:border-border-strong dark:bg-card dark:text-foreground'

const toolClass = (active: boolean, touch: boolean) =>
  `${touch ? 'size-11' : 'size-8'} rounded-full p-0 ${
    active
      ? 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground'
      : 'text-muted-foreground hover:bg-accent hover:text-foreground'
  }`
const iconClass = (touch: boolean) => (touch ? 'size-[18px]' : 'size-4')

/** A menu that closes gives the focus back to its button, which must not open the tooltip after a click. */
const keepClosedOnPointerFocus = (event: FocusEvent<HTMLElement>) => {
  if (!event.target.matches(':focus-visible')) event.preventDefault()
}

/** The name and the shortcut of a tool, below it: on hover, and at once on keyboard focus. A touch does not open it. */
function ToolTip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild onFocus={keepClosedOnPointerFocus}>
        {children}
      </TooltipTrigger>
      <TooltipContent side="bottom" lang="en" dir="ltr" className={`border py-1.5 font-medium ${TIP}`}>
        {label}
        <TooltipArrow className={TIP} />
      </TooltipContent>
    </Tooltip>
  )
}

function PlayGroup({
  label,
  boards,
  onPlay,
}: {
  label: string
  boards: PlacedBoard[]
  onPlay: (name: string) => void
}) {
  return (
    <div role="group" aria-label={label}>
      <div className={GROUP_LABEL}>{label}</div>
      {boards.map((board) => (
        <DropdownMenuItem key={board.name} onSelect={() => onPlay(board.name)}>
          <span dir="auto" className="min-w-0 truncate">
            {board.title || board.name}
          </span>
          <span className="ms-auto shrink-0 ps-4 text-xs text-muted-foreground">{board.name}</span>
        </DropdownMenuItem>
      ))}
    </div>
  )
}

/** Play menu: every board of the page, prototypes first. A pick plays it full screen. */
function PlayMenu({
  boards,
  onPlay,
  touch,
}: {
  boards: PlacedBoard[]
  onPlay: (name: string) => void
  touch: boolean
}) {
  const prototypes = boards.filter((board) => board.interactive)
  const others = boards.filter((board) => !board.interactive)
  const empty = boards.length === 0
  return (
    <DropdownMenu dir="ltr">
      <ToolTip label={empty ? 'This page has no artboards to play yet.' : 'Play an artboard'}>
        {/* A disabled button gets no pointer events, so the tooltip is on the element around it. */}
        <span className="inline-flex shrink-0">
          <DropdownMenuTrigger asChild disabled={empty}>
            <Button variant="ghost" size="icon" aria-label="Play an artboard" className={toolClass(false, touch)}>
              <Play className={iconClass(touch)} />
            </Button>
          </DropdownMenuTrigger>
        </span>
      </ToolTip>
      <DropdownMenuContent lang="en" align="center" className="max-h-[60vh] min-w-64 max-w-96">
        {prototypes.length > 0 ? (
          <PlayGroup label="Prototypes" boards={prototypes} onPlay={onPlay} />
        ) : null}
        {prototypes.length > 0 && others.length > 0 ? <DropdownMenuSeparator /> : null}
        {others.length > 0 ? (
          <PlayGroup label="Static artboards" boards={others} onPlay={onPlay} />
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** What the Play menu shows of a board. A drag gives every render a new list with the same entries. */
export const sameBoardEntries = (a: PlacedBoard[], b: PlacedBoard[]) =>
  a === b ||
  (a.length === b.length &&
    a.every((board, index) => {
      const other = b[index]
      return (
        board === other ||
        (board.name === other?.name &&
          board.title === other.title &&
          board.interactive === other.interactive)
      )
    }))

const TOOLS: { tool: Tool; label: string; Icon: typeof Hand }[] = [
  { tool: 'move', label: 'Move (V)', Icon: MousePointer2 },
  { tool: 'hand', label: 'Hand (H)', Icon: Hand },
  { tool: 'comment', label: 'Comment (C)', Icon: MessageSquare },
]

/**
 * The tools Move (`V`), Hand (`H`) and Comment (`C`) and the Play menu, floating over the canvas at
 * its top centre at every width. A tablet and a phone get 44px targets.
 */
export const Toolbar = memo(function Toolbar({
  tool,
  onTool,
  boards,
  onPlay,
  layoutMode = 'desktop',
  serverDown = false,
}: {
  tool: Tool
  onTool: (tool: Tool) => void
  /** In reading order. */
  boards: PlacedBoard[]
  onPlay: (name: string) => void
  layoutMode?: LayoutMode
  serverDown?: boolean
}) {
  const touch = isNarrowLayout(layoutMode)
  return (
    <TooltipProvider delayDuration={300}>
      <div
        role="group"
        aria-label="Canvas tools"
        lang="en"
        dir="ltr"
        className={`absolute start-1/2 top-3 z-controls flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-card p-1 ${FLOATING}`}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {TOOLS.map(({ tool: name, label, Icon }) => (
          <ToolTip key={name} label={label}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={label}
              aria-pressed={tool === name}
              className={`${toolClass(tool === name, touch)} ${name === 'comment' && serverDown ? 'opacity-50' : ''}`}
              onClick={() => onTool(name === 'comment' && tool === 'comment' ? 'move' : name)}
            >
              <Icon className={iconClass(touch)} />
            </Button>
          </ToolTip>
        ))}
        <div aria-hidden="true" className="mx-0.5 h-5 w-px bg-border" />
        <PlayMenu boards={boards} onPlay={onPlay} touch={touch} />
      </div>
    </TooltipProvider>
  )
}, (before, after) =>
  before.tool === after.tool &&
  before.onTool === after.onTool &&
  before.onPlay === after.onPlay &&
  before.layoutMode === after.layoutMode &&
  before.serverDown === after.serverDown &&
  sameBoardEntries(before.boards, after.boards),
)
