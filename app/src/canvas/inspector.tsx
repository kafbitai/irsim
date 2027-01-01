'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '../ui'
import { type Device, type DeviceTurn, deviceOf } from '../lib/device-frame'
import { Check, ChevronDown, ChevronLeft, ChevronRight, CopyIcon, Play } from '../ui/icons'
import { DevicePicker, type DeviceEntry } from './device-picker'
import {
  getDeviceScroll,
  hasDeviceScroll,
  subscribeDeviceLength,
  subscribeDeviceScroll,
  thumbMetrics,
} from './device-scroll'
import { SECTION_TONES } from './section-colors'
import { canNest, sharedSection } from './sections'
import type { CanvasSection, ManifestBoard, PageSummary } from './types'
import { playHref } from './use-play-links'
import { VariantsBox } from './variants/variants-box'
import { copyPlainText } from './clipboard'
import type { RightDrawerTab } from './use-layout-mode'
import { useServerDown } from './use-server-status'

type SectionColor = NonNullable<CanvasSection['color']>

const link =
  'block truncate rounded-md px-2 py-1 text-start text-sm text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="m-0 text-sm">{children}</dd>
    </div>
  )
}

const SWATCHES: { color: SectionColor; label: string }[] = [
  { color: 'gray', label: 'Gray' },
  { color: 'blue', label: 'Blue' },
  { color: 'green', label: 'Green' },
  { color: 'amber', label: 'Amber' },
  { color: 'purple', label: 'Purple' },
  { color: 'red', label: 'Red' },
]

/** Six swatches, one per section color; gray is the default and stores no color. */
function ColorRow({
  color,
  onPick,
}: {
  color: SectionColor | undefined
  onPick: (color: SectionColor | null) => void
}) {
  const current = color ?? 'gray'
  return (
    <div className="flex flex-col gap-2">
      <h3 className="m-0 text-xs font-normal text-muted-foreground">Color</h3>
      <div role="group" aria-label="Section color" className="flex items-center gap-2 p-0.5">
        {SWATCHES.map((swatch) => (
          <DropdownMenuItem
            key={swatch.color}
            role="menuitemradio"
            aria-label={swatch.label}
            aria-checked={current === swatch.color}
            onSelect={(event) => {
              event.preventDefault()
              onPick(swatch.color === 'gray' ? null : swatch.color)
            }}
            className="m-0 box-border h-5 min-h-0 w-5 shrink-0 cursor-pointer gap-0 rounded-full border border-border-strong p-0 aria-checked:shadow-[0_0_0_2px_var(--popover),0_0_0_4px_var(--ring)] data-highlighted:outline-2 data-highlighted:outline-offset-2 data-highlighted:outline-play-solid data-highlighted:outline-solid"
            style={{ background: SECTION_TONES[swatch.color].dot }}
          />
        ))}
      </div>
    </div>
  )
}

/** The width of the open `InspectorColumn`, its `w-80`, in px. */
export const DRAWER_WIDTH = 320

/**
 * The unified right drawer. Collapsed it is a 44 px rail with one button; open it has a tab bar
 * (`Inspector` and `Threads`) with a collapse toggle, and switches between the inspector body +
 * docked composer and the embedded thread panel.
 */
export function InspectorColumn({
  collapsed,
  onToggle,
  tab = 'inspector',
  onTabChange,
  commentCount = 0,
  title,
  subtitle,
  composer,
  commentsPanel,
  children,
}: {
  collapsed: boolean
  onToggle: () => void
  tab?: RightDrawerTab
  onTabChange?: (tab: RightDrawerTab) => void
  commentCount?: number
  title: string
  subtitle: string
  composer: React.ReactNode
  commentsPanel?: React.ReactNode
  children: React.ReactNode
}) {
  const tabRefs = useRef<Partial<Record<RightDrawerTab, HTMLButtonElement | null>>>({})
  const serverDown = useServerDown()
  if (collapsed) {
    return (
      <aside
        aria-label="Inspector"
        className="flex w-11 shrink-0 flex-col items-center border-s border-border bg-card py-3"
      >
        <button
          type="button"
          aria-label="Show inspector"
          title="Show inspector"
          onClick={onToggle}
          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
        </button>
      </aside>
    )
  }
  const tabs: readonly [RightDrawerTab, string, number | null][] = [
    ['inspector', 'Inspector', null],
    ['comments', 'Threads', commentCount],
  ]
  return (
    <aside
      aria-label={tab === 'comments' ? 'Threads' : 'Inspector'}
      className="flex w-80 shrink-0 flex-col border-s border-border bg-panel"
    >
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <div
          role="tablist"
          aria-label="Right panel"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            const next: RightDrawerTab = tab === 'inspector' ? 'comments' : 'inspector'
            onTabChange?.(next)
            tabRefs.current[next]?.focus()
          }}
          className="flex min-w-0 flex-1 items-center gap-1 border-0 p-0"
        >
          {tabs.map(([value, label, count]) => (
            <button
              key={value}
              ref={(node) => {
                tabRefs.current[value] = node
              }}
              type="button"
              role="tab"
              id={`right-drawer-tab-${value}`}
              aria-selected={tab === value}
              aria-controls={`right-drawer-panel-${value}`}
              tabIndex={tab === value ? 0 : -1}
              onClick={() => onTabChange?.(value)}
              className={`inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border-0 px-2.5 text-[13px] focus-visible:outline-2 focus-visible:outline-ring ${
                tab === value
                  ? 'bg-control font-semibold text-foreground'
                  : 'bg-transparent font-medium text-muted-foreground'
              }`}
            >
              {label}
              {count !== null ? (
                <span className="font-normal text-muted-foreground tabular-nums">{count}</span>
              ) : null}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="Hide inspector"
          title="Hide inspector"
          onClick={onToggle}
          className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      </div>
      {tab === 'comments' ? (
        <div
          role="tabpanel"
          id="right-drawer-panel-comments"
          aria-labelledby="right-drawer-tab-comments"
          className="flex min-h-0 flex-1 flex-col"
        >
          {commentsPanel}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="right-drawer-panel-inspector"
          aria-labelledby="right-drawer-tab-inspector"
          className="flex min-h-0 flex-1 flex-col"
        >
          <header className="flex min-w-0 flex-col gap-1 px-4 pt-4 pb-3">
            <h2 className="m-0 truncate text-base font-semibold">{title}</h2>
            <p dir="auto" className="m-0 text-sm text-muted-foreground">
              {subtitle}
            </p>
          </header>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
            <fieldset disabled={serverDown} className="contents">
              {children}
            </fieldset>
          </div>
          <div className="shrink-0 border-t border-border px-4 py-3">{composer}</div>
        </div>
      )}
    </aside>
  )
}

/** Several boards selected: the Section menu and shared section actions. */
export function InspectorMulti({
  names,
  boards,
  sections,
  selectedSection,
  onSection,
  onCreateSection,
  onDeleteSection,
  onDetachSection,
  onColor,
}: {
  names: string[]
  boards: { name: string; title: string; section?: string | undefined }[]
  sections: CanvasSection[]
  selectedSection?: string | null
  onSection: (names: string[], id: string | null) => void
  /** `nested`: make the section a sub-section of the one the boards share. */
  onCreateSection: (names: string[], nested?: boolean) => void
  onDeleteSection: (id: string) => void
  onDetachSection?: (id: string) => void
  onColor: (id: string, color: SectionColor | null) => void
}) {
  const activeSection = selectedSection
    ? sections.find((section) => section.id === selectedSection)
    : undefined
  const shared = sharedSection(names, boards)
  const common =
    activeSection ??
    (typeof shared === 'string' ? sections.find((section) => section.id === shared) : undefined)
  const anySection = names.some(
    (name) => boards.find((board) => board.name === name)?.section !== undefined,
  )
  const canRemove = activeSection ? Boolean(activeSection.parent) : anySection
  const handleRemove = () => {
    if (activeSection) onDetachSection?.(activeSection.id)
    else onSection(names, null)
  }
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Section actions" className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm" className="gap-1.5">
              Section
              <ChevronDown aria-hidden="true" className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" aria-label="Section" className="w-60">
            {common ? null : (
              <DropdownMenuItem
                className="justify-between"
                onSelect={() => onCreateSection(names, false)}
              >
                <span>Create section</span>
                <kbd className="rounded-md border border-border-strong px-1.5 py-px font-sans text-[11px] text-muted-foreground">
                  Shift+S
                </kbd>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem disabled={!canRemove} onSelect={handleRemove}>
              Remove from section
            </DropdownMenuItem>
            {common ? (
              <>
                {canNest(common.id, sections) ? (
                  <DropdownMenuItem onSelect={() => onCreateSection(names, true)}>
                    Create sub-section
                  </DropdownMenuItem>
                ) : null}
                <div className="px-2.5 py-1">
                  <ColorRow color={common.color} onPick={(color) => onColor(common.id, color)} />
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => onDeleteSection(common.id)}>
                  Delete section
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </section>
    </div>
  )
}

const IMPORTS_COLLAPSED = 3

function ImportsList({
  imports,
  placed,
  ownerOf,
  onFocusBoard,
}: {
  imports: string[]
  placed: ReadonlySet<string>
  ownerOf: (name: string) => string | undefined
  onFocusBoard: (name: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const serverDown = useServerDown()
  const hidden = imports.length - IMPORTS_COLLAPSED
  const shown = expanded || hidden <= 0 ? imports : imports.slice(0, IMPORTS_COLLAPSED)
  return (
    <>
      <ul className="m-0 -mx-2 flex list-none flex-col p-0">
        {shown.map((name) => {
          const owner = ownerOf(name)
          return (
            <li key={name}>
              {placed.has(name) ? (
                <button
                  type="button"
                  className={`${link} w-full cursor-pointer`}
                  onClick={() => onFocusBoard(name)}
                >
                  {name}
                </button>
              ) : owner ? (
                <Link
                  className={`${link} inert:opacity-50`}
                  inert={serverDown}
                  href={`/p/${encodeURIComponent(owner)}?board=${encodeURIComponent(name)}`}
                >
                  {name}
                </Link>
              ) : (
                <span className={`${link} text-muted-foreground`}>{name}</span>
              )}
            </li>
          )
        })}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="-mx-2 mt-0.5 inline-flex cursor-pointer items-center gap-1 self-start rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-control focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ChevronDown aria-hidden="true" className={`size-3 ${expanded ? 'rotate-180' : ''}`} />
          {expanded ? 'Show fewer' : `Show ${hidden} more imports`}
        </button>
      )}
    </>
  )
}

/** The selected board: approval box, frame size and device, page length, default open scroll, collapsible details, variants and a link to play it full screen. */
export function Inspector({
  board,
  pageId,
  pages,
  placed,
  fullPage = false,
  onFullPage,
  onSetScroll,
  onFocusBoard,
  onDevice,
  deviceEntries,
  usedDevices,
  fixedWarning,
  onAskFixWidth,
  onAddDevice,
  onRemoveDevice,
  onError,
  children,
}: {
  board: ManifestBoard
  pageId: string
  pages: PageSummary[]
  placed: ReadonlySet<string>
  fullPage?: boolean
  onFullPage?: (name: string, open: boolean) => void
  onSetScroll?: (name: string, scroll: number | null) => void
  onFocusBoard: (name: string) => void
  onDevice: (name: string, device: Device, turn?: DeviceTurn) => void
  deviceEntries?: readonly DeviceEntry[] | undefined
  usedDevices?: ReadonlySet<Device> | undefined
  fixedWarning?: { contentWidth: number; deviceLabel: string } | null | undefined
  onAskFixWidth?: (() => void) | undefined
  onAddDevice?: ((device: Device, turn: DeviceTurn | undefined) => void) | undefined
  onRemoveDevice?: ((name: string) => void) | undefined
  onError: (message: string) => void
  /** The Approval box, shown above the Frame section. */
  children?: React.ReactNode
}) {
  const [copied, setCopied] = useState(false)
  const [details, setDetails] = useState(false)
  const serverDown = useServerDown()
  const [, bumpScroll] = useState(0)
  const path = `design/${board.file ?? `${board.name}.html`}`
  const imports = board.closure.filter((name) => name !== board.name)
  const ownerOf = (name: string) => pages.find((page) => page.boards.includes(name))?.id
  const device = deviceOf(board.deviceFlag, board.width, board.height)
  // Re-renders only the Inspector when the selected board scrolls or reports its length.
  useEffect(() => {
    const offLength = subscribeDeviceLength(board.name, () => bumpScroll((n) => n + 1))
    const offScroll = subscribeDeviceScroll(board.name, () => bumpScroll((n) => n + 1))
    return () => {
      offLength()
      offScroll()
    }
  }, [board.name])
  const scrollState = device === 'none' ? undefined : getDeviceScroll(board.name, board.hash)
  const isLong = hasDeviceScroll(scrollState)
  const savedScroll = board.scroll && board.scroll > 0 ? Math.round(board.scroll) : 0
  const currentScroll = scrollState ? Math.round(scrollState.top) : savedScroll
  const lengthText =
    device !== 'none' && scrollState
      ? isLong
        ? thumbMetrics(scrollState.top, scrollState.length, scrollState.screen, 100).restLabel
        : 'Fits the screen'
      : ''
  const showScrollRow = Boolean(onSetScroll) && (isLong || savedScroll > 0)
  const canSaveScroll = currentScroll !== savedScroll && currentScroll > 0
  const canResetScroll = savedScroll > 0

  const copy = () => {
    void copyPlainText(path)
      .then(() => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1500)
      })
      .catch((failure: unknown) => onError(String((failure as Error)?.message ?? failure)))
  }

  return (
    <div className="flex flex-col gap-4">
      {children}
      <DevicePicker
        device={device}
        turn={board.turn}
        width={board.width}
        height={board.height}
        entries={deviceEntries}
        usedDevices={usedDevices}
        fixedWarning={fixedWarning}
        onAskFixWidth={onAskFixWidth}
        onPick={(next, turn) => onDevice(board.name, next, turn)}
        onPickEntry={onDevice}
        onAddDevice={onAddDevice}
        onRemoveDevice={onRemoveDevice}
      />
      {lengthText ? (
        <section aria-label="Page length" className="flex items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">Page length</span>
            <span className="text-sm tabular-nums">{lengthText}</span>
          </div>
          {isLong && onFullPage ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onFullPage(board.name, !fullPage)}
            >
              {fullPage ? 'Back to device' : 'Show full page'}
            </Button>
          ) : null}
        </section>
      ) : null}
      {showScrollRow ? (
        <section aria-label="Opens at" className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">Opens at</span>
            <span className="text-sm tabular-nums">
              {savedScroll > 0 ? `${savedScroll} px` : 'Top'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {canSaveScroll ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onSetScroll?.(board.name, currentScroll)}
              >
                Open here
              </Button>
            ) : null}
            {canResetScroll ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onSetScroll?.(board.name, null)}
              >
                Reset
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}
      <section aria-label="Details" className="flex flex-col gap-3">
        <button
          type="button"
          aria-expanded={details}
          onClick={() => setDetails((value) => !value)}
          className="m-0 -mx-2 flex h-8 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-2 text-start text-sm font-medium text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          {details ? (
            <ChevronDown aria-hidden="true" className="size-3.5 shrink-0" />
          ) : (
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
          )}
          Details
        </button>
        {details ? (
          <dl className="m-0 flex flex-col gap-3">
            <Row label="File">
              <span className="flex items-center gap-1">
                <code className="min-w-0 flex-1 truncate text-xs">{path}</code>
                <IconButton
                  label={copied ? 'Copied' : 'Copy path'}
                  icon={copied ? <Check className="size-4" /> : <CopyIcon className="size-4" />}
                  onClick={copy}
                />
              </span>
            </Row>
            <Row label={`Imports (${imports.length})`}>
              {imports.length === 0 ? (
                <span className="text-muted-foreground">None</span>
              ) : (
                <ImportsList
                  key={board.name}
                  imports={imports}
                  placed={placed}
                  ownerOf={ownerOf}
                  onFocusBoard={onFocusBoard}
                />
              )}
            </Row>
            <Row label={`Used by (${board.usedBy?.length ?? 0})`}>
              {!board.usedBy || board.usedBy.length === 0 ? (
                <span className="text-muted-foreground">None</span>
              ) : (
                <ImportsList
                  key={`${board.name}-used-by`}
                  imports={board.usedBy}
                  placed={placed}
                  ownerOf={ownerOf}
                  onFocusBoard={onFocusBoard}
                />
              )}
            </Row>
          </dl>
        ) : null}
      </section>
      <VariantsBox board={board} page={pageId} />
      <Button asChild variant="secondary" size="sm" className="inert:opacity-50">
        <Link href={playHref(pageId, board.name, 'full')} inert={serverDown}>
          <Play className="size-3.5 fill-current" />
          Play
        </Link>
      </Button>
    </div>
  )
}
