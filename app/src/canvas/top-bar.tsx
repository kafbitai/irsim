'use client'

import { memo, useLayoutEffect, useRef, useState } from 'react'
import { Check, Ellipsis, GitBranch, PanelLeft, PanelRight, Search } from 'lucide-react'
import {
  Badge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/ui/tooltip'
import { agentName } from '../lib/agents'
import {
  approveLabel,
  pendingList,
  pendingNames,
  shortApproveLabel,
  wholePageApproveLabel,
  type PendingBoards,
} from './approvals/pending'
import { SessionRow } from './comments/session-row'
import { useSession } from './comments/use-session'
import type { PlacedBoard } from './geometry'
import { sendPageRequest } from './page-requests'
import { SEARCH_LABEL } from './search-trigger'
import { PlayMenu, ToolGroup, type Tool } from './toolbar'
import { isNarrowLayout, type LayoutMode, type ToolPlacement } from './use-layout-mode'
import { useServerDown } from './use-server-status'
import { useTheme } from './use-theme'

const BRANCH_PILL_MAX = 180
const CENTER_GAP = 8

/**
 * Measures the center container so the branch pill is hidden first whenever showing both the title
 * and the pill would truncate the title.
 */
function useBranchFits(enabled: boolean, title: string, branch: string | undefined) {
  const containerRef = useRef<HTMLDivElement>(null)
  const titleMeasureRef = useRef<HTMLSpanElement>(null)
  const pillMeasureRef = useRef<HTMLSpanElement>(null)
  const [fits, setFits] = useState(false)

  useLayoutEffect(() => {
    if (!enabled || !branch) {
      setFits(false)
      return
    }
    const container = containerRef.current
    if (!container) return
    const check = () => {
      const available = container.clientWidth
      const titleWidth = titleMeasureRef.current?.scrollWidth ?? 0
      const pillWidth = Math.min(pillMeasureRef.current?.scrollWidth ?? 0, BRANCH_PILL_MAX)
      setFits(available >= titleWidth + CENTER_GAP + pillWidth)
    }
    check()
    const observer = new ResizeObserver(check)
    observer.observe(container)
    return () => observer.disconnect()
  }, [enabled, title, branch])

  return { containerRef, titleMeasureRef, pillMeasureRef, showBranch: enabled && Boolean(branch) && fits }
}

/**
 * The bar above the sidebar and the canvas: sidebar toggle, canvas tools (when placed in the top
 * bar), project or page name with an optional branch pill (desktop only, hidden first when space is
 * short), search icon, Play menu, listening agent session (desktop only; inside More on tablet and
 * phone), `Approve N` (with full accessible label and tooltip), inspector toggle (narrow only), and
 * the More menu.
 */
export const TopBar = memo(function TopBar({
  pageTitle,
  projectName,
  branchName,
  boards,
  titleOf,
  pending,
  sidebarShown,
  onToggleSidebar,
  onSearch,
  onSettings,
  onApprove,
  pageId,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onArrange,
  onShortcuts,
  layoutMode = 'desktop',
  inspectorOpen = true,
  hasSelection = false,
  onToggleInspector,
  tool = 'move',
  onTool,
  playBoards = [],
  onPlay,
  toolPlacement = 'top-bar',
}: {
  pageTitle: string
  projectName?: string | undefined
  branchName?: string | undefined
  boards: string[]
  titleOf?: (name: string) => string
  pending: PendingBoards
  sidebarShown: boolean
  onToggleSidebar: () => void
  onSearch: () => void
  onSettings: () => void
  onApprove: (input: { boards: string[]; sessionId: string }) => Promise<void>
  pageId: string
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onArrange: () => void
  onShortcuts?: () => void
  layoutMode?: LayoutMode
  inspectorOpen?: boolean
  hasSelection?: boolean
  onToggleInspector?: () => void
  tool?: Tool
  onTool?: (tool: Tool) => void
  playBoards?: PlacedBoard[]
  onPlay?: (name: string) => void
  toolPlacement?: ToolPlacement
}) {
  const { theme, toggle: toggleTheme } = useTheme()
  const session = useSession()
  const serverDown = useServerDown()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const toApprove = pendingNames(pending)
  const approveEntries = pendingList(pending)
  const shownEntries = approveEntries.slice(0, 8)
  const extraEntries = approveEntries.length - shownEntries.length
  const total = toApprove.length
  const currentSession = session.sessions.find((item) => item.id === session.sessionId)
  const ready = Boolean(session.sessionId) && !busy && !serverDown
  const phone = layoutMode === 'phone'
  const narrow = isNarrowLayout(layoutMode)
  const toolsInTopBar = toolPlacement === 'top-bar' && Boolean(onTool) && Boolean(onPlay)
  const iconBtn = narrow
    ? 'inline-flex size-11 shrink-0 items-center justify-center rounded-md border-0 p-0'
    : 'inline-flex size-8 shrink-0 items-center justify-center rounded-md border-0 p-0'
  const centerTitle = phone || !sidebarShown ? pageTitle : projectName || pageTitle
  const { containerRef, titleMeasureRef, pillMeasureRef, showBranch } = useBranchFits(
    !narrow,
    centerTitle,
    branchName,
  )

  const run = async (names: string[]) => {
    if (!session.sessionId || names.length === 0) return
    setBusy(true)
    setError(null)
    try {
      await onApprove({ boards: names, sessionId: session.sessionId })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const toggle = sidebarShown ? 'Hide sidebar' : 'Show sidebar'
  const fullApproveText = approveLabel(total, false)
  const reorganize = async () => {
    if (!session.sessionId) return
    setError(null)
    try {
      await sendPageRequest({ page: pageId, kind: 'reorganize', sessionId: session.sessionId })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  return (
    <header
      aria-label="Top bar"
      className={`relative flex shrink-0 items-center border-b border-border bg-panel ${
        narrow ? 'h-[52px] gap-1 px-1 sm:gap-2 sm:px-2' : 'h-12 gap-2 px-3'
      }`}
    >
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        <button
          type="button"
          aria-label={toggle}
          aria-pressed={sidebarShown}
          title="Toggle sidebar (Ctrl+\)"
          onClick={onToggleSidebar}
          className={`${iconBtn} text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring`}
        >
          <PanelLeft size={16} aria-hidden="true" />
        </button>
        {toolsInTopBar && onTool ? (
          <>
            <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-border sm:mx-1" />
            <ToolGroup
              tool={tool}
              onTool={onTool}
              size={narrow ? 'touch' : 'default'}
              serverDown={serverDown}
            />
          </>
        ) : null}
      </div>

      <div
        ref={containerRef}
        className={`relative flex min-w-0 flex-1 items-center gap-2 overflow-hidden ${
          phone ? 'justify-start' : 'justify-center'
        }`}
      >
        <span
          dir="auto"
          className={`min-w-0 truncate font-semibold text-foreground ${
            phone ? 'text-[14px]' : 'text-[13px]'
          }`}
        >
          {centerTitle}
        </span>
        {showBranch && branchName ? (
          <span
            title={branchName}
            className="inline-flex h-6 min-w-0 max-w-[180px] shrink-0 items-center gap-1 overflow-hidden rounded-md bg-control px-2 text-xs text-muted-foreground"
          >
            <GitBranch size={12} aria-hidden="true" className="shrink-0" />
            <span dir="auto" className="min-w-0 truncate">
              {branchName}
            </span>
          </span>
        ) : null}
        {phone && total > 0 ? (
          <span
            aria-label={`${total} pending`}
            className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground tabular-nums"
          >
            {total}
          </span>
        ) : null}
        {!narrow && branchName ? (
          <div aria-hidden="true" className="pointer-events-none invisible fixed -top-[9999px] flex items-center gap-2 whitespace-nowrap">
            <span ref={titleMeasureRef} className="text-[13px] font-semibold">
              {centerTitle}
            </span>
            <span ref={pillMeasureRef} className="inline-flex h-6 items-center gap-1 px-2 text-xs">
              <GitBranch size={12} aria-hidden="true" />
              <span>{branchName}</span>
            </span>
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1 lg:gap-2">
        <button
          type="button"
          aria-label={SEARCH_LABEL}
          title="Search (Ctrl+K)"
          onClick={onSearch}
          className={`${iconBtn} text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring`}
        >
          <Search size={16} aria-hidden="true" />
        </button>
        {toolsInTopBar && onPlay ? (
          <PlayMenu
            boards={playBoards}
            onPlay={onPlay}
            size={narrow ? 'touch' : 'default'}
            align="end"
            filled
          />
        ) : null}
        {!narrow ? (
          <div className="w-[220px] shrink-0">
            <SessionRow
              compact
              sessions={session.sessions}
              loaded={session.loaded}
              sessionId={session.sessionId}
              onPick={session.pick}
            />
          </div>
        ) : null}
        {!phone && total > 0 ? (
          <Tooltip delayDuration={150}>
            <TooltipTrigger asChild>
              <span className="inline-flex shrink-0">
                <button
                  type="button"
                  aria-label={fullApproveText}
                  disabled={!ready || total === 0}
                  onClick={() => void run(toApprove)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border-0 bg-primary px-3 text-[13px] font-medium whitespace-nowrap text-primary-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 ${
                    narrow ? 'h-11' : 'h-8'
                  }`}
                >
                  <Check size={16} aria-hidden="true" />
                  {shortApproveLabel(total)}
                </button>
              </span>
            </TooltipTrigger>
            <TooltipContent
              dir="ltr"
              side="bottom"
              align="end"
              sideOffset={6}
              className="flex w-72 flex-col gap-2.5 rounded-xl border border-border bg-popover p-3.5 text-left text-[13px] leading-5 text-foreground shadow-[0_14px_36px_rgba(20,22,26,0.14)]"
            >
              <span className="font-semibold">
                {fullApproveText} ({total} {total === 1 ? 'board' : 'boards'})
              </span>
              <span className="flex flex-col gap-1.5">
                {shownEntries.map((entry) => (
                  <span key={entry.name} className="flex items-center justify-between gap-3">
                    <span dir="auto" className="min-w-0 truncate">
                      {titleOf ? titleOf(entry.name) : entry.name}
                    </span>
                    <Badge
                      size="sm"
                      tone={entry.state === 'new' ? 'info' : 'warning'}
                      className="shrink-0"
                    >
                      {entry.state === 'new' ? 'New' : 'Changed'}
                    </Badge>
                  </span>
                ))}
                {extraEntries > 0 ? (
                  <span className="text-xs text-muted-foreground">and {extraEntries} more</span>
                ) : null}
              </span>
              <span className="border-t border-border pt-2.5 text-xs leading-[18px] text-muted-foreground">
                {serverDown
                  ? 'irsim is not answering, so nothing can be sent.'
                  : currentSession
                  ? `They go to ${agentName(currentSession.agent)}, in the session "${currentSession.title}".`
                  : 'No agent session listening.'}
              </span>
            </TooltipContent>
          </Tooltip>
        ) : null}
        {narrow && onToggleInspector ? (
          <button
            type="button"
            aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
            aria-pressed={inspectorOpen}
            onClick={onToggleInspector}
            className={`relative ${iconBtn} bg-control text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring`}
          >
            <PanelRight size={16} aria-hidden="true" />
            {hasSelection && !inspectorOpen ? (
              <span
                aria-hidden="true"
                className="absolute end-2 top-2 size-1.5 rounded-full bg-primary"
              />
            ) : null}
          </button>
        ) : null}
        <DropdownMenu dir="ltr">
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="More"
              className={`${iconBtn} text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring`}
            >
              <Ellipsis size={16} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent lang="en" align="end" className="w-60">
            {narrow ? (
              <>
                <div className="px-2 py-1.5">
                  <SessionRow
                    compact
                    sessions={session.sessions}
                    loaded={session.loaded}
                    sessionId={session.sessionId}
                    onPick={session.pick}
                  />
                </div>
                {phone && total > 0 ? (
                  <DropdownMenuItem
                    disabled={!ready || total === 0}
                    onSelect={() => void run(toApprove)}
                  >
                    {fullApproveText}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuItem onSelect={onSettings}>Settings</DropdownMenuItem>
            <DropdownMenuItem onSelect={toggleTheme}>
              {theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!canUndo || serverDown} onSelect={onUndo}>
              Undo
              <span className="ms-auto text-xs text-muted-foreground">Ctrl Z</span>
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!canRedo || serverDown} onSelect={onRedo}>
              Redo
              <span className="ms-auto text-xs text-muted-foreground">Shift Ctrl Z</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={boards.length === 0 || serverDown} onSelect={onArrange}>
              Arrange page
              <span className="ms-auto text-xs text-muted-foreground">Shift A</span>
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!session.sessionId || serverDown} onSelect={() => void reorganize()}>
              Reorganize frames with agent
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!ready || boards.length === 0}
              onSelect={() => void run(boards)}
            >
              {wholePageApproveLabel(boards.length)}
            </DropdownMenuItem>
            {onShortcuts ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onShortcuts}>Keyboard shortcuts</DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {error ? (
        <p
          role="alert"
          className="absolute end-3 top-14 z-toast m-0 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-destructive shadow-lg"
        >
          {error}
        </p>
      ) : null}
    </header>
  )
})
