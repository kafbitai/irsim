'use client'

import { memo } from 'react'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '../ui'
import { Hand, MessageSquare, MousePointer2, Play } from '../ui/icons'
import type { PlacedBoard } from './geometry'
import type { LayoutMode } from './use-layout-mode'

export type Tool = 'move' | 'hand' | 'comment'
export type ToolSize = 'default' | 'touch'

const FLOATING = 'shadow-[0_14px_36px_rgba(20,22,26,0.14)]'
const GROUP_LABEL = 'px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground'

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
export const PlayMenu = memo(function PlayMenu({
  boards,
  onPlay,
  size = 'default',
  align = 'center',
  filled = false,
}: {
  boards: PlacedBoard[]
  onPlay: (name: string) => void
  size?: ToolSize
  align?: 'start' | 'center' | 'end'
  filled?: boolean
}) {
  const prototypes = boards.filter((board) => board.interactive)
  const others = boards.filter((board) => !board.interactive)
  const dim = size === 'touch' ? 'size-11' : 'size-8'
  const iconSize = size === 'touch' ? 'size-[18px]' : 'size-4'
  const bg = filled ? 'bg-control text-foreground hover:bg-accent' : 'text-muted-foreground hover:text-foreground'
  return (
    <DropdownMenu dir="ltr">
      <DropdownMenuTrigger asChild disabled={boards.length === 0}>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Play an artboard"
          title={boards.length === 0 ? 'This page has no artboards to play yet.' : 'Play an artboard'}
          className={`${dim} shrink-0 rounded-md border-0 p-0 ${bg} aria-expanded:text-foreground`}
        >
          <Play className={iconSize} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent lang="en" align={align} className="max-h-[60vh] min-w-64 max-w-96">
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
}, (before, after) =>
  before.onPlay === after.onPlay &&
  before.size === after.size &&
  before.align === after.align &&
  before.filled === after.filled &&
  sameBoardEntries(before.boards, after.boards),
)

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

/** Reusable Move (`V`), Hand (`H`) and Comment (`C`) tool group, shared by the top bar and the phone bottom bar. */
export const ToolGroup = memo(function ToolGroup({
  tool,
  onTool,
  size = 'default',
  serverDown = false,
}: {
  tool: Tool
  onTool: (tool: Tool) => void
  size?: ToolSize
  serverDown?: boolean
}) {
  const dim = size === 'touch' ? 'size-11' : 'size-8'
  const iconSize = size === 'touch' ? 'size-[18px]' : 'size-4'
  const active = 'bg-control text-foreground'
  const inactive = 'text-muted-foreground hover:bg-accent hover:text-foreground'
  return (
    <div role="group" aria-label="Canvas tools" className="flex shrink-0 items-center gap-0.5 sm:gap-1">
      <IconButton
        label="Move (V)"
        icon={<MousePointer2 className={iconSize} />}
        aria-pressed={tool === 'move'}
        className={`${dim} rounded-md border-0 ${tool === 'move' ? active : inactive}`}
        onClick={() => onTool('move')}
      />
      <IconButton
        label="Hand (H)"
        icon={<Hand className={iconSize} />}
        aria-pressed={tool === 'hand'}
        className={`${dim} rounded-md border-0 ${tool === 'hand' ? active : inactive}`}
        onClick={() => onTool('hand')}
      />
      <IconButton
        label="Comment (C)"
        icon={<MessageSquare className={iconSize} />}
        aria-pressed={tool === 'comment'}
        className={`${dim} rounded-md border-0 ${tool === 'comment' ? active : inactive} ${serverDown ? 'opacity-50' : ''}`}
        onClick={() => onTool(tool === 'comment' ? 'move' : 'comment')}
      />
    </div>
  )
})

/**
 * Floating bottom toolbar holding Move (`V`), Hand (`H`), Comment (`C`) and Play.
 * Rendered when `toolPlacementFor(layoutMode)` returns `'bottom-bar'` (phone by default).
 */
export const Toolbar = memo(function Toolbar({
  tool,
  onTool,
  boards,
  onPlay,
  layoutMode = 'phone',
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
  const touch = layoutMode !== 'desktop'
  const position =
    layoutMode === 'phone' ? 'bottom-4 start-3' : 'start-1/2 bottom-4 -translate-x-1/2'
  return (
    <div
      className={`absolute ${position} z-controls flex items-center gap-0.5 rounded-xl border border-border bg-card p-1 ${FLOATING}`}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <ToolGroup tool={tool} onTool={onTool} size={touch ? 'touch' : 'default'} serverDown={serverDown} />
      <div aria-hidden="true" className="mx-0.5 h-[22px] w-px bg-border" />
      <PlayMenu boards={boards} onPlay={onPlay} size={touch ? 'touch' : 'default'} align="center" />
    </div>
  )
}, (before, after) =>
  before.tool === after.tool &&
  before.onTool === after.onTool &&
  before.onPlay === after.onPlay &&
  before.layoutMode === after.layoutMode &&
  before.serverDown === after.serverDown &&
  sameBoardEntries(before.boards, after.boards),
)