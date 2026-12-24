'use client'

import Link from 'next/link'
import { memo, useState } from 'react'
import { Check, Ellipsis, PanelLeft, PanelRight, Search } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui'
import type { PendingBoards } from './approvals/pending'
import { SessionRow } from './comments/session-row'
import { useSession } from './comments/use-session'
import { sendPageRequest } from './page-requests'
import { SEARCH_LABEL, SearchTrigger } from './search-trigger'
import { isNarrowLayout, type LayoutMode } from './use-layout-mode'
import { useServerDown } from './use-server-status'
import { useTheme } from './use-theme'

const ICON = 'inline-flex size-8 shrink-0 items-center justify-center rounded-lg border p-0'

/**
 * The bar above the sidebar and the canvas: the sidebar toggle, the page name, the search field,
 * the listening agent session, `Approve all and build` (shown while a board is New or Changed, it
 * sends every board of the page in one turn) and the More menu.
 */
export const TopBar = memo(function TopBar({
  pageTitle,
  boards,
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
}: {
  pageTitle: string
  boards: string[]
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
}) {
  const { theme, toggle: toggleTheme } = useTheme()
  const session = useSession()
  const serverDown = useServerDown()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const total = pending.changed.length + pending.added.length
  const ready = Boolean(session.sessionId) && !busy && !serverDown
  const phone = layoutMode === 'phone'
  const narrow = isNarrowLayout(layoutMode)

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
      className="relative flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3"
    >
      <button
        type="button"
        aria-label={toggle}
        aria-pressed={sidebarShown}
        title="Toggle sidebar (Ctrl+\)"
        onClick={onToggleSidebar}
        className={`${ICON} border-transparent text-foreground hover:bg-accent`}
      >
        <PanelLeft size={16} aria-hidden="true" />
      </button>
      <nav aria-label="Breadcrumb" className="flex min-w-0 shrink items-center gap-1.5 text-[13px]">
        {!phone ? (
          <>
            <Link href="/" inert={serverDown} className="shrink-0 text-muted-foreground hover:text-foreground inert:opacity-50">
              All pages
            </Link>
            <span aria-hidden="true" className="text-muted-foreground">
              /
            </span>
          </>
        ) : null}
        <span dir="auto" className="max-w-56 truncate font-medium">
          {pageTitle}
        </span>
        {phone && total > 0 ? (
          <span
            aria-label={`${total} pending`}
            className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-medium text-primary-foreground tabular-nums"
          >
            {total}
          </span>
        ) : null}
      </nav>
      <div className="flex min-w-0 flex-1 justify-end sm:justify-center">
        {phone ? (
          <button
            type="button"
            aria-label={SEARCH_LABEL}
            onClick={onSearch}
            className={`${ICON} border-transparent text-foreground hover:bg-accent`}
          >
            <Search size={16} aria-hidden="true" />
          </button>
        ) : (
          <SearchTrigger onClick={onSearch} showHint={!narrow} />
        )}
      </div>
      {!phone ? (
        <div className={narrow ? 'w-44 shrink-0' : 'w-65 shrink-0'}>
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
        <button
          type="button"
          disabled={!ready || boards.length === 0}
          title={session.sessionId ? undefined : 'No agent session listening'}
          onClick={() => void run(boards)}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-primary bg-primary px-3 text-[13px] font-medium text-primary-foreground disabled:opacity-50"
        >
          <Check size={16} aria-hidden="true" />
          {narrow ? `Approve all (${total})` : 'Approve all and build'}
        </button>
      ) : null}
      {narrow && onToggleInspector ? (
        <button
          type="button"
          aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
          aria-pressed={inspectorOpen}
          onClick={onToggleInspector}
          className={`relative ${ICON} border-border bg-background text-foreground hover:bg-accent`}
        >
          <PanelRight size={16} aria-hidden="true" />
          {hasSelection && !inspectorOpen ? (
            <span
              aria-hidden="true"
              className="absolute end-1 top-1 size-2 rounded-full bg-primary"
            />
          ) : null}
        </button>
      ) : null}
      <DropdownMenu dir="ltr">
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="More"
            className={`${ICON} border-transparent text-foreground hover:bg-accent`}
          >
            <Ellipsis size={16} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent lang="en" align="end" className="w-60">
          {phone ? (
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
              {total > 0 ? (
                <DropdownMenuItem
                  disabled={!ready || boards.length === 0}
                  onSelect={() => void run(boards)}
                >
                  Approve all and build ({total})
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
          {onShortcuts ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onShortcuts}>Keyboard shortcuts</DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {error ? (
        <p
          role="alert"
          className="absolute end-3 top-13 z-toast m-0 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-destructive shadow-lg"
        >
          {error}
        </p>
      ) : null}
    </header>
  )
})
