'use client'

import { formatNumber } from '../lib/format-number'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { rectSortingStrategy } from '@dnd-kit/sortable'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, cn } from '../ui'
import { ChevronDown } from '../ui/icons'
import { Shell, Status } from './canvas'
import { CHROME_FORMAT } from './chrome-format'
import { knownSearch } from './known-search'
import { projectUrl } from './project'
import type { PageSummary } from './types'
import { GlobalSearch } from './global-search'
import { SearchTrigger } from './search-trigger'
import { SettingsDialog } from './settings-dialog'
import { PageMenu, usePagesRefresh } from './page-menu'
import { GroupMenu, GroupTitle } from './page-group-controls'
import type { PageGroup } from './page-groups'
import {
  GroupSortable,
  PageGroupsDnd,
  PageList,
  useGroupItem,
  useLooseHeader,
  usePageItem,
} from './page-groups-dnd'
import { AgentComposer } from './composer'
import { BrowserNotice } from './browser-notice'
import { ServerStrip } from './server-strip'
import { useServerDown } from './use-server-status'
import { SessionRow } from './comments/session-row'
import { useSession } from './comments/use-session'
import { UpdateNotice } from './update-notice'
import { useApi } from './use-api'
import { usePageGroups } from './use-page-groups'
import { useLegacyRedirect } from './use-legacy-redirect'

/** `/`: one card per page of the canvas. */
export function PageIndex() {
  const [settings, setSettings] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  return (
    <Shell>
      <ServerStrip />
      <BrowserNotice />
      <Index onOpenSettings={() => setSettings(true)} onSearch={() => setSearchOpen(true)} />
      <IndexSearch open={searchOpen} onOpenChange={setSearchOpen} onOpenSettings={() => setSettings(true)} />
      <SettingsDialog open={settings} onOpenChange={setSettings} />
    </Shell>
  )
}

function IndexSearch({
  open,
  onOpenChange,
  onOpenSettings,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenSettings: () => void
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || event.shiftKey || event.altKey) return
      if (!(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      onOpenChange(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onOpenChange])
  return <GlobalSearch open={open} onOpenChange={onOpenChange} onOpenSettings={onOpenSettings} />
}

function Index({ onOpenSettings, onSearch }: { onOpenSettings: () => void; onSearch: () => void }) {
  useLegacyRedirect(useSearchParams().get('board'))
  const pages = useApi<PageSummary[]>(projectUrl('pages.list'))
  usePagesRefresh(pages.refetch, pages.catchUp)
  const loaded = pages.status === 'ready' ? pages.data : null
  useEffect(() => {
    if (loaded) knownSearch.pages(loaded)
  }, [loaded])
  if (pages.status !== 'ready') return <Status state={pages} missing="No canvas pages yet." onRetry={pages.refetch} />
  return <Groups pages={pages.data} onOpenSettings={onOpenSettings} onSearch={onSearch} />
}

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] gap-4'

/** How many board chips fit in two lines while keeping `+N more` on the same line as the last chip. */
export function fitChipCount(
  chipWidths: number[],
  total: number,
  containerWidth: number,
  gap = 6,
  moreWidthFor = (rest: number) => `+${rest} more`.length * 6.5 + 16,
): number {
  if (chipWidths.length === 0 || containerWidth <= 0) return 0
  const maxLines = 2
  const rows: number[] = []
  let line = 0
  let used = 0
  for (let index = 0; index < chipWidths.length; index += 1) {
    const w = Math.min(chipWidths[index]!, containerWidth)
    const need = used === 0 ? w : used + gap + w
    if (used > 0 && need > containerWidth) {
      if (line + 1 >= maxLines) break
      line += 1
      used = w
    } else {
      used = need
    }
    rows.push(used)
  }
  let count = rows.length
  while (count > 1 && total - count > 0) {
    const lastUsed = rows[count - 1]!
    const moreWidth = moreWidthFor(total - count)
    if (lastUsed + gap + moreWidth <= containerWidth) break
    count -= 1
  }
  return count
}

function BoardChips({ titles, total }: { titles: string[]; total: number }) {
  const containerRef = useRef<HTMLSpanElement>(null)
  const measureRef = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(() => Math.min(titles.length, 6))

  useLayoutEffect(() => {
    const container = containerRef.current
    const measure = measureRef.current
    if (!container || !measure) return
    const recompute = () => {
      const width = container.clientWidth
      if (width <= 0) return
      const widths = Array.from(measure.children).map((child) => child.getBoundingClientRect().width)
      setVisible(fitChipCount(widths, total, width, 6))
    }
    recompute()
    const observer = new ResizeObserver(recompute)
    observer.observe(container)
    return () => observer.disconnect()
  }, [titles, total])

  const shown = titles.slice(0, visible)
  const rest = Math.max(0, total - shown.length)

  return (
    <span ref={containerRef} className="pointer-events-none relative flex flex-wrap gap-1.5">
      <span
        ref={measureRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute start-0 top-0 -z-10 flex flex-nowrap gap-1.5 overflow-hidden"
      >
        {titles.map((title, index) => (
          <span
            key={`${index}:${title}`}
            className="max-w-full shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs whitespace-nowrap"
          >
            {title}
          </span>
        ))}
      </span>
      {shown.map((title, index) => (
        <span
          key={`${index}:${title}`}
          dir="auto"
          className="max-w-full truncate rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
        >
          {title}
        </span>
      ))}
      {rest > 0 ? (
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
          +{formatNumber(rest, CHROME_FORMAT)} more
        </span>
      ) : null}
    </span>
  )
}

function PageCard({ page, store }: { page: PageSummary; store: ReturnType<typeof usePageGroups> }) {
  const item = usePageItem(page.id)
  const titles = page.boardTitles ?? page.boards
  return (
    <li ref={item.setNodeRef} style={item.style} className="relative" {...item.listeners}>
      {item.marked ? (
        <span aria-hidden="true" className="absolute -start-2.25 top-0 bottom-0 w-0.5 bg-ring" />
      ) : null}
      <PageMenu
        page={page}
        store={store}
        iconSize={16}
        iconClassName="shrink-0"
        titleClassName="text-lg font-medium text-foreground"
      >
        {({ icon, title, renaming }) => (
          <div
            className={cn(
              'relative flex h-full flex-col gap-3 rounded-xl border border-border bg-card p-4 hover:bg-accent has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-ring',
              item.dragging && 'opacity-40',
            )}
          >
            <Link
              href={`/p/${encodeURIComponent(page.id)}`}
              aria-label={page.title}
              draggable={false}
              className="absolute inset-0 rounded-xl outline-none"
            />
            <span className="pointer-events-none flex items-baseline gap-2">
              <span className="pointer-events-auto relative inline-flex self-center">{icon}</span>
              <span className={cn('relative min-w-0 flex-1 truncate', renaming && 'pointer-events-auto')}>
                {title}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatNumber(page.boardCount, CHROME_FORMAT)} {page.boardCount === 1 ? 'board' : 'boards'}
              </span>
            </span>
            {page.boardCount === 0 ? (
              <span className="pointer-events-none text-xs text-muted-foreground">
                Open the page and ask the agent for the first board.
              </span>
            ) : (
              <BoardChips titles={titles} total={page.boardCount} />
            )}
          </div>
        )}
      </PageMenu>
    </li>
  )
}

const rowClass = 'mb-3 flex items-center gap-2 rounded-lg px-2 py-1'
const countClass = 'text-xs tabular-nums text-muted-foreground'
const highlight = 'bg-accent outline-1 outline-dashed outline-ring'

function Cards({
  ids,
  group,
  byId,
  store,
}: {
  ids: string[]
  group: string | null
  byId: Map<string, PageSummary>
  store: ReturnType<typeof usePageGroups>
}) {
  return (
    <PageList group={group} ids={ids} strategy={rectSortingStrategy} className={GRID} as="ul">
      {ids.map((id) => {
        const page = byId.get(id)
        return page ? <PageCard key={id} page={page} store={store} /> : null
      })}
    </PageList>
  )
}

function UngroupedHeader({ count }: { count: number }) {
  const header = useLooseHeader()
  return (
    <div ref={header.setNodeRef} className={cn(rowClass, header.highlighted && highlight)}>
      <span className="text-[13px] font-semibold text-foreground">Ungrouped</span>
      <span className={countClass}>{count}</span>
    </div>
  )
}

function GroupSection({
  group,
  byId,
  store,
}: {
  group: PageGroup
  byId: Map<string, PageSummary>
  store: ReturnType<typeof usePageGroups>
}) {
  const [renaming, setRenaming] = useState(false)
  const item = useGroupItem(group.id, renaming)
  return (
    <section ref={item.setNodeRef} style={item.style} className={cn('mb-6', item.dragging && 'opacity-40')}>
      <GroupMenu onRename={() => setRenaming(true)} onUngroup={() => store.ungroup(group.id)}>
        <div
          ref={item.setHeaderRef}
          {...item.listeners}
          className={cn(rowClass, !renaming && 'cursor-grab', item.highlighted && highlight)}
        >
          <button
            type="button"
            aria-expanded={!group.collapsed}
            aria-label={group.collapsed ? 'Expand group' : 'Collapse group'}
            onClick={() => store.toggle(group.id)}
            className="inline-flex size-6 items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={cn('transition-transform', group.collapsed && '-rotate-90')}
            />
          </button>
          <GroupTitle
            title={group.title}
            renaming={renaming}
            onRename={(title) => {
              store.rename(group.id, title)
              setRenaming(false)
            }}
            onCancel={() => setRenaming(false)}
            className="text-[13px] font-semibold text-foreground"
          />
          <span className={countClass}>{group.pages.length}</span>
        </div>
      </GroupMenu>
      {group.collapsed ? null : <Cards ids={group.pages} group={group.id} byId={byId} store={store} />}
    </section>
  )
}

function Groups({
  pages,
  onOpenSettings,
  onSearch,
}: {
  pages: PageSummary[]
  onOpenSettings: () => void
  onSearch: () => void
}) {
  const byId = new Map(pages.map((page) => [page.id, page]))
  const store = usePageGroups(pages.map((page) => page.id))
  const { state } = store
  const grouped = state.groups.length > 0
  const session = useSession()
  const empty = pages.length === 0
  const serverDown = useServerDown()

  const sessionPicker = (
    <SessionRow
      compact
      sessions={session.sessions}
      loaded={session.loaded}
      sessionId={session.sessionId}
      onPick={session.pick}
    />
  )

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-8">
      <div className="mb-6 flex flex-wrap items-center gap-3 sm:flex-nowrap sm:gap-4">
        <h1 className="m-0 shrink-0 text-2xl font-semibold">Pages</h1>
        <div inert={serverDown} className="order-last flex w-full min-w-0 justify-center inert:opacity-50 sm:order-none sm:flex-1">
          <SearchTrigger onClick={onSearch} className="max-w-none sm:max-w-105" hintClassName="hidden sm:inline" />
        </div>
        <Link
          href="/design-system"
          inert={serverDown}
          className="ms-auto inline-flex h-8.5 shrink-0 items-center rounded-lg border border-border-strong bg-card px-3 text-[13px] font-medium text-foreground hover:bg-accent inert:opacity-50 sm:ms-0"
        >
          Design system
        </Link>
        <Button variant="secondary" size="sm" disabled={serverDown} onClick={onOpenSettings} className="h-8.5 shrink-0 px-3 text-[13px]">
          Settings
        </Button>
      </div>
      {empty ? (
        <section aria-label="Start designing" className="mx-auto mt-24 flex max-w-160 flex-col gap-4">
          <div className="flex flex-col gap-1 text-center">
            <h2 className="m-0 text-xl font-semibold">What do you want to design?</h2>
            <p className="m-0 text-[13px] text-muted-foreground">
              Your agent session draws the boards and adds them to a new page.
            </p>
          </div>
          <AgentComposer page="" scope={{ kind: 'none' }} sessionNote={false} sessionPicker={sessionPicker} />
        </section>
      ) : (
        <>
          <div className="mb-6">
            <AgentComposer page="" scope={{ kind: 'none' }} sessionNote={false} sessionPicker={sessionPicker} />
          </div>
          <UpdateNotice className="mb-6 max-w-sm" />
        </>
      )}
      <div inert={serverDown} className="inert:opacity-50">
        <PageGroupsDnd store={store}>
          <GroupSortable groups={state.groups.map((group) => group.id)}>
            {state.groups.map((group) => (
              <GroupSection key={group.id} group={group} byId={byId} store={store} />
            ))}
          </GroupSortable>
          <section>
            {grouped ? <UngroupedHeader count={state.loose.length} /> : null}
            <Cards ids={state.loose} group={null} byId={byId} store={store} />
          </section>
        </PageGroupsDnd>
      </div>
    </main>
  )
}
