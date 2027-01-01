'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '../ui'
import { rank } from '../lib/search-match'
import { knownSearch } from './known-search'
import { useLayoutMode } from './use-layout-mode'
import { useMountEffect } from './use-mount-effect'
import { type SearchStatus, useSearchLoad } from './use-search-load'

export type SearchBoard = {
  name: string
  title: string
  page: string
  pageTitle: string
  section?: string
  sectionTitle?: string
  width: number
  height: number
  usedBy: number
  interactive: boolean
}
export type SearchSection = { id: string; title: string; page: string; pageTitle: string; boards: number }
export type SearchPage = { id: string; title: string; boardCount: number }
export type SearchData = { boards: SearchBoard[]; sections: SearchSection[]; pages: SearchPage[] }
export type SearchAction = { id: string; label: string; hint?: string; run: () => void }

type Kind = 'board' | 'component' | 'section' | 'page' | 'action'
type Row = { kind: Kind; key: string; page?: string; title: string; sub: string; meta: string; open: (play: boolean) => void }
type Group = { label: string; rows: Row[] }
type Recent = { kind: Kind; key: string }

const RECENT_KEY = 'irsim.search.recent'
const RECENT_MAX = 8
const GROUP_MAX = 6

const ICONS: Record<Kind, string> = {
  board: 'M4 5h16v14H4z',
  component: 'M12 3l9 9-9 9-9-9z',
  section: 'M4 4h16v16H4z M4 9h16',
  page: 'M6 3h9l4 4v14H6z',
  action: 'M13 2 4 14h7l-1 8 9-12h-7z',
}

const KIND_LABEL: Record<Kind, string> = {
  board: 'Board',
  component: 'Board',
  section: 'Section',
  page: 'Page',
  action: 'Action',
}

const readRecent = (): Recent[] => {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is Recent =>
          typeof item === 'object' && item !== null && typeof item.kind === 'string' && typeof item.key === 'string',
      )
      .slice(0, RECENT_MAX)
  } catch {
    return []
  }
}

const writeRecent = (entry: Recent) => {
  try {
    const rest = readRecent().filter((item) => !(item.kind === entry.kind && item.key === entry.key))
    window.localStorage.setItem(RECENT_KEY, JSON.stringify([entry, ...rest].slice(0, RECENT_MAX)))
  } catch {}
}

export const rowKey = (row: Row) => `${row.kind}:${row.page ?? ''}:${row.key}`

const sectionKey = (section: SearchSection) => `${section.page}:${section.id}`

type Handlers = {
  /** Rows that cannot open go after the others, so the cut of a long group keeps those that can. */
  canOpen?: (row: Row) => boolean
  actions: SearchAction[]
  onOpenBoard: (board: SearchBoard, options?: { play?: boolean }) => void
  onOpenSection: (section: SearchSection) => void
  onOpenPage: (page: SearchPage) => void
}

const boardRow = (board: SearchBoard, kind: 'board' | 'component', handlers: Handlers): Row => ({
  kind,
  key: board.name,
  title: board.title,
  sub: board.name,
  meta: kind === 'component' ? `used by ${board.usedBy}` : board.pageTitle,
  page: board.page,
  open: (play) => handlers.onOpenBoard(board, play ? { play: true } : undefined),
})

const sectionRow = (section: SearchSection, meta: string, handlers: Handlers): Row => ({
  kind: 'section',
  key: sectionKey(section),
  title: section.title,
  sub: '',
  meta,
  page: section.page,
  open: () => handlers.onOpenSection(section),
})

const pageRow = (page: SearchPage, meta: string, handlers: Handlers): Row => ({
  kind: 'page',
  key: page.id,
  title: page.title,
  sub: '',
  meta,
  open: () => handlers.onOpenPage(page),
})

const actionRow = (action: SearchAction, meta: string): Row => ({
  kind: 'action',
  key: action.id,
  title: action.label,
  sub: '',
  meta,
  open: () => action.run(),
})

const boardsLabel = (count: number) => `${count} ${count === 1 ? 'board' : 'boards'}`

const resultGroups = (query: string, data: SearchData, handlers: Handlers): Group[] => {
  const boards = rank(data.boards, query, (board) => [board.name, board.title])
  const components = boards.filter((board) => board.usedBy > 0)
  const sections = rank(data.sections, query, (section) => [section.title])
  const pages = rank(data.pages, query, (page) => [page.title, page.id])
  const actions = rank(handlers.actions, query, (action) => [action.label])
  const { canOpen } = handlers
  const cut = (rows: Row[]) =>
    (canOpen ? [...rows.filter(canOpen), ...rows.filter((row) => !canOpen(row))] : rows).slice(0, GROUP_MAX)
  return [
    { label: 'Boards', rows: cut(boards.map((board) => boardRow(board, 'board', handlers))) },
    { label: 'Components', rows: cut(components.map((board) => boardRow(board, 'component', handlers))) },
    { label: 'Sections', rows: cut(sections.map((section) => sectionRow(section, section.pageTitle, handlers))) },
    { label: 'Pages', rows: cut(pages.map((page) => pageRow(page, boardsLabel(page.boardCount), handlers))) },
    { label: 'Actions', rows: cut(actions.map((action) => actionRow(action, action.hint ?? ''))) },
  ].filter((group) => group.rows.length > 0)
}

const recentGroups = (data: SearchData, handlers: Handlers): Group[] => {
  const rows: Row[] = []
  for (const { kind, key } of readRecent()) {
    let row: Row | undefined
    if (kind === 'board' || kind === 'component') {
      const board = data.boards.find((candidate) => candidate.name === key)
      if (board) row = boardRow(board, kind, handlers)
    } else if (kind === 'section') {
      const section = data.sections.find((candidate) => sectionKey(candidate) === key)
      if (section) row = sectionRow(section, '', handlers)
    } else if (kind === 'page') {
      const page = data.pages.find((candidate) => candidate.id === key)
      if (page) row = pageRow(page, '', handlers)
    } else if (kind === 'action') {
      const action = handlers.actions.find((candidate) => candidate.id === key)
      if (action) row = actionRow(action, '')
    }
    if (row) rows.push({ ...row, meta: KIND_LABEL[kind] })
  }
  return rows.length > 0 ? [{ label: 'Recent', rows }] : []
}

/** Before the first search there is nothing recent, so the dialog lists where the person can go. */
const firstUseGroups = (data: SearchData, handlers: Handlers): Group[] =>
  [
    { label: 'Pages', rows: data.pages.slice(0, GROUP_MAX).map((page) => pageRow(page, boardsLabel(page.boardCount), handlers)) },
    { label: 'Actions', rows: handlers.actions.slice(0, GROUP_MAX).map((action) => actionRow(action, action.hint ?? '')) },
  ].filter((group) => group.rows.length > 0)

/**
 * The rows of the dialog. There are none while the boards load, so Enter cannot run an action
 * in place of the board the person is typing.
 */
export const searchGroups = (query: string, data: SearchData | null, handlers: Handlers): Group[] => {
  if (!data) return []
  if (query) return resultGroups(query, data, handlers)
  const recent = recentGroups(data, handlers)
  return recent.length > 0 ? recent : firstUseGroups(data, handlers)
}

const SKELETON = ['46%', '32%', '54%', '38%']

/** One pulse on the group, so every box and bar moves together. */
export function SearchSkeleton() {
  return (
    <div aria-hidden="true" className="skeleton-pulse shrink-0">
      {SKELETON.map((width) => (
        <div key={width} className="flex h-10 items-center gap-2.5 px-2">
          <span className="size-6 shrink-0 rounded-md bg-border-strong" />
          <span className="h-2.5 rounded-md bg-border-strong" style={{ width }} />
        </div>
      ))}
    </div>
  )
}

/** While the server does not answer, only what is on this page and an action of the browser can open. */
export const worksOffline = (row: Row, pageId: string) =>
  row.kind === 'action' ? row.key === 'toggle-theme' || row.key === 'settings' : row.page === pageId

const LOADED = 'Results come from what this browser has loaded'

const NOTES: Partial<Record<SearchStatus, string>> = {
  offline: `irsim is not answering. ${LOADED}, and only this page and local actions open.`,
  failed: `Could not load every board. ${LOADED}.`,
  slow: `Still loading every board. ${LOADED}.`,
}

const HINTS: Record<SearchStatus, string[]> = {
  ready: ['↑↓ move', 'Enter open', 'Shift+Enter play', 'Esc close'],
  slow: ['↑↓ move', 'Enter open', 'Shift+Enter play', 'Esc close'],
  offline: ['↑↓ move', 'Enter open', 'Esc close'],
  failed: ['↑↓ move', 'Enter open', 'Tab try again', 'Esc close'],
  loading: ['Esc close'],
}

export type SearchDialogProps = {
  open: boolean
  offline?: boolean
  onOpenChange: (open: boolean) => void
  pageId: string
  actions: SearchAction[]
  onOpenBoard: (board: SearchBoard, options?: { play?: boolean }) => void
  onOpenSection: (section: SearchSection) => void
  onOpenPage: (page: SearchPage) => void
}

export function SearchDialog(props: SearchDialogProps) {
  if (!props.open) return null
  return <SearchPanel {...props} />
}

function SearchPanel({
  onOpenChange,
  actions,
  onOpenBoard,
  onOpenSection,
  onOpenPage,
  pageId,
  offline: serverDown = false,
}: SearchDialogProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const { status, retry } = useSearchLoad(serverDown)
  const offline = status === 'offline'
  const phone = useLayoutMode() === 'phone'

  useMountEffect(() => {
    const previous = document.activeElement
    inputRef.current?.focus()
    return () => {
      if (previous instanceof HTMLElement) previous.focus()
    }
  })

  const trimmed = query.trim()
  const handlers: Handlers = {
    actions,
    onOpenBoard,
    onOpenSection,
    onOpenPage,
    ...(offline ? { canOpen: (row: Row) => worksOffline(row, pageId) } : {}),
  }
  const groups = searchGroups(trimmed, status === 'loading' ? null : knownSearch.data(), handlers)
  const rows = groups.flatMap((group) => group.rows)
  const current = Math.max(rows.findIndex((row) => rowKey(row) === active), 0)

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [current, query])

  const blocked = (row: Row) => offline && !worksOffline(row, pageId)

  const choose = (row: Row | undefined, play: boolean) => {
    if (!row || blocked(row) || (offline && play)) return
    writeRecent({ kind: row.kind, key: row.key })
    onOpenChange(false)
    row.open(play)
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onOpenChange(false)
    } else if (event.key === 'Tab') {
      event.preventDefault()
      const stops = [inputRef.current, retryRef.current, closeRef.current].filter((stop) => stop !== null)
      const at = stops.findIndex((stop) => stop === document.activeElement)
      stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus()
    } else if (event.target !== inputRef.current) {
      return
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (rows.length === 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      const next = rows[(current + step + rows.length) % rows.length]
      if (next) setActive(rowKey(next))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const row = rows[current]
      choose(row, event.shiftKey && (row?.kind === 'board' || row?.kind === 'component'))
    }
  }

  let index = -1
  const empty = status !== 'loading' && trimmed !== '' && rows.length === 0
  const note = NOTES[status]

  return (
    <div
      className="fixed inset-0 z-dialog flex items-start justify-center px-4 pt-24 max-sm:p-3"
      style={{ background: 'color-mix(in srgb, var(--foreground) 32%, transparent)' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false)
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        onKeyDown={onKeyDown}
        className="flex max-h-[min(480px,100%)] w-[600px] max-w-full flex-col overflow-hidden rounded-xl border border-border bg-card text-sm text-foreground shadow-[0_14px_36px_rgba(20,22,26,0.14)]"
      >
        <div className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-border px-4">
          <span className="inline-flex shrink-0 text-muted-foreground">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
          </span>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={rows.length > 0 ? `search-row-${current}` : undefined}
            aria-label="Search"
            autoComplete="off"
            spellCheck={false}
            value={query}
            placeholder={phone ? 'Search' : 'Search boards, components, sections, pages, actions'}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(null)
            }}
            className="min-w-0 flex-1 truncate bg-transparent text-[15px] text-foreground outline-none max-sm:text-base placeholder:text-muted-foreground"
          />
          <button
            ref={closeRef}
            type="button"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
            className="shrink-0 cursor-pointer rounded-md border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring max-sm:-me-3 max-sm:h-11 max-sm:border-0 max-sm:px-3 max-sm:text-sm max-sm:font-medium max-sm:text-foreground"
          >
            {phone ? 'Close' : 'Esc'}
          </button>
        </div>
        {note ? (
          <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2">
            <p role="status" className="m-0 min-w-0 flex-1 text-xs leading-4.5 text-muted-foreground">
              {note}
            </p>
            {status === 'failed' ? (
              <button
                ref={retryRef}
                type="button"
                onClick={() => {
                  inputRef.current?.focus()
                  retry()
                }}
                className="h-8 shrink-0 cursor-pointer rounded-md border border-border-strong bg-background px-3 text-[13px] font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-sm:h-11"
              >
                Try again
              </button>
            ) : null}
          </div>
        ) : null}
        <div ref={listRef} id="search-results" role="listbox" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 py-1">
          {status === 'loading' ? (
            <>
              <div role="status" className="flex h-7 shrink-0 items-center px-2 text-xs font-semibold text-muted-foreground">Loading boards</div>
              <SearchSkeleton />
            </>
          ) : null}
          {groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label} className="flex flex-col">
              <div className="flex h-7 items-center px-2 text-xs font-semibold text-muted-foreground">{group.label}</div>
              {group.rows.map((row) => {
                index += 1
                const position = index
                return (
                  <div
                    key={rowKey(row)}
                    id={`search-row-${position}`}
                    role="option"
                    aria-selected={position === current}
                    aria-disabled={blocked(row) || undefined}
                    onMouseMove={() => setActive(rowKey(row))}
                    onClick={(event) => choose(row, event.shiftKey && (row.kind === 'board' || row.kind === 'component'))}
                    className={cn(
                      'flex h-10 shrink-0 cursor-pointer items-center gap-2.5 rounded-[10px] px-2',
                      position === current && 'bg-secondary',
                      blocked(row) && 'cursor-not-allowed',
                    )}
                  >
                    <span className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground', blocked(row) && 'opacity-50')}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d={ICONS[row.kind]} />
                      </svg>
                    </span>
                    <span className={cn('min-w-0 truncate text-sm', blocked(row) ? 'text-muted-foreground' : 'text-foreground')}>{row.title}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{row.sub}</span>
                    <span className={cn('shrink-0 text-xs text-muted-foreground', row.kind === 'action' && 'max-sm:hidden')}>{row.meta}</span>
                  </div>
                )
              })}
            </div>
          ))}
          {empty && (
            <div className="flex flex-col items-center justify-center gap-1 px-2 py-12 text-center">
              <span className="text-sm text-foreground">No results for “{trimmed}”</span>
              <span className="text-xs text-muted-foreground">
                {offline
                  ? 'This browser has loaded nothing with that name. irsim searches every board when it runs again.'
                  : 'Try a board name, a section or an action.'}
              </span>
            </div>
          )}
        </div>
        {phone ? null : (
          <div className="flex h-10 shrink-0 items-center gap-4 border-t border-border px-4 text-xs text-muted-foreground">
            {HINTS[status].map((hint) => (
              <span key={hint}>{hint}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
