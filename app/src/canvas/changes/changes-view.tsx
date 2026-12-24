'use client'

import Link from 'next/link'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import type { ChangedBoard, Changes, ChangeStatus } from '../../lib/changes-types'
import { Badge, type BadgeTone, cn } from '../../ui'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/components/ui/popover'
import { ChevronDown, ChevronLeft } from '../../ui/icons'
import { AreaOutline, HeatLayer, LEVELS } from './heat-layer'
import { baseText, BLINK_MS, groupsOf, hiddenText, shareText, type Side, statusLabel, type View, VIEWS, whyText } from './model'
import { ACTION, Message, Stage } from './stage'
import { type HeatResult, type LoadHeat, useHeat } from './use-heat'

const TONES: Record<ChangeStatus, BadgeTone> = { changed: 'warning', renamed: 'neutral', new: 'info', removed: 'danger', pair: 'neutral' }
const HEADING = 'm-0 text-xs font-medium text-muted-foreground'

function Segments<T extends string>({
  label,
  options,
  value,
  onPick,
  className,
}: {
  label: string
  options: { id: T; label: string }[]
  value: T
  onPick: (id: T) => void
  className?: string
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn('inline-flex items-center gap-0.5 rounded-[10px] border border-border bg-card p-0.5 max-lg:w-full', className)}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onPick(option.id)}
          className={`inline-flex h-11 cursor-pointer items-center justify-center rounded-lg border-0 px-1.5 text-[13px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring min-w-0 max-lg:flex-1 lg:h-[30px] lg:px-3 ${
            option.id === value ? 'bg-secondary font-semibold text-foreground' : 'bg-transparent font-medium text-muted-foreground'
          }`}
        >
          <span className="max-w-40 truncate">{option.label}</span>
        </button>
      ))}
    </div>
  )
}

function BoardList({
  changes,
  current,
  noteOf,
  onPick,
}: {
  changes: Changes
  current: string
  /** A short text after the title, or null. */
  noteOf: (board: ChangedBoard) => string | null
  onPick: (name: string) => void
}) {
  const showCurrent = useCallback((element: HTMLButtonElement | null) => element?.scrollIntoView({ block: 'nearest' }), [])
  const hidden = hiddenText(changes)
  return (
    <>
      {groupsOf(changes.boards).map((group) => (
        <section key={group.status} aria-label={changes.heading ?? group.label}>
          <h2 className={cn(HEADING, 'px-2 pt-2 pb-1')}>{changes.heading ?? group.label}</h2>
          {group.boards.map((board) => (
            <button
              key={board.name}
              ref={board.name === current ? showCurrent : undefined}
              type="button"
              aria-current={board.name === current ? 'true' : undefined}
              onClick={() => onPick(board.name)}
              className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2 py-1 text-start text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring aria-[current=true]:bg-accent aria-[current=true]:font-semibold lg:min-h-8"
            >
              <span dir="auto" className="min-w-0 flex-1 truncate">
                {board.labels?.after ?? board.title}
              </span>
              <span className="max-w-[50%] truncate text-xs font-normal text-muted-foreground tabular-nums">{noteOf(board)}</span>
            </button>
          ))}
        </section>
      ))}
      {hidden ? <p className="mx-2 mt-3 mb-0 text-xs leading-[18px] text-muted-foreground">{hidden}</p> : null}
    </>
  )
}

/**
 * The versions of one board in the same place, with the list of the other changed boards. It reads
 * nothing itself: the boards, the frame addresses and the way back come in as props, so the canvas
 * and an exported site can both show it.
 */
export function ChangesView({
  changes,
  current,
  title,
  theme: canvasTheme,
  back,
  loadHeat,
  sourceMenu,
  onPick,
}: {
  changes: Changes
  current: string
  /** The title of the open board, which can be one that did not change. */
  title: string
  theme: string
  back: { href: string; label: string }
  /** Without it there is no heat map, and the views show the two versions only. */
  loadHeat?: LoadHeat | undefined
  /** The control that picks what the boards are compared with. Without it the header only names it. */
  sourceMenu?: ReactNode
  onPick: (name: string) => void
}) {
  const [view, setView] = useState<View>('toggle')
  const [side, setSide] = useState<Side>('after')
  const [fade, setFade] = useState(50)
  const [blinking, setBlinking] = useState(false)
  const [ready, setReady] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  /** The outlined area and the pair it belongs to, so another pair shows no outline. */
  const [picked, setPicked] = useState<{ pair: string; area: number } | null>(null)
  /** Looking at the other theme lasts for one board. */
  const [flipped, setFlipped] = useState(false)
  const theme = flipped ? (canvasTheme === 'dark' ? 'light' : 'dark') : canvasTheme
  const board = changes.boards.find(({ name }) => name === current)
  const pair = board?.before && board.after ? board : null
  const pairKey = pair ? `${pair.before?.src}\n${pair.after?.src}` : ''
  const area = picked?.pair === pairKey ? picked.area : null
  // The open board comes first. The others follow only in the heat map, because each one is rendered twice.
  const { resultOf, retry } = useHeat(loadHeat, pair ? [pair, ...(view === 'heat' ? changes.boards : [])] : [], theme)
  const result: HeatResult | undefined = pair ? resultOf(pair) : undefined
  const heat = result && 'heat' in result ? result.heat : null
  const heatFailure = view === 'heat' && result && 'error' in result ? result.error : null
  const samePicture = view === 'heat' && heat !== null && heat.cells.length === 0
  const heating = pair !== null && ready && view === 'heat' && heat !== null && !samePicture
  const toggling = pair !== null && ready && view === 'toggle'
  const fading = pair !== null && ready && view === 'fade'

  // Syncs with the clock, an external system. A board that is not on screen does not blink.
  useEffect(() => {
    if (!blinking || !fading) return
    const timer = window.setInterval(() => setFade((value) => (value < 50 ? 100 : 0)), BLINK_MS)
    return () => window.clearInterval(timer)
  }, [blinking, fading])

  // Syncs with the keyboard, an external system.
  useEffect(() => {
    if (!toggling && !heating) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'b' || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return
      setSide((shown) => (shown === 'before' ? 'after' : 'before'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggling, heating])

  const pickView = (next: View) => {
    setBlinking(false)
    setView(next)
  }
  const pickBoard = (name: string) => {
    setBlinking(false)
    setListOpen(false)
    setFlipped(false)
    onPick(name)
  }
  const toggleBlink = () => {
    setFade(blinking ? 100 : 0)
    setBlinking(!blinking)
  }

  const opacity =
    view === 'fade' && pair
      ? { before: fade === 100 ? 0 : 1, after: fade / 100 }
      : { before: !pair || side === 'before' ? 1 : 0, after: !pair || side === 'after' ? 1 : 0 }
  const labels = board?.labels ?? { before: 'Before', after: 'After' }
  const under = board?.labels ?? { before: 'before', after: 'after' }
  const views = pair && ready ? <Segments label="View" options={VIEWS.filter(({ id }) => id !== 'heat' || loadHeat)} value={view} onPick={pickView} /> : null
  const base = changes.base
  const noteOf = (item: ChangedBoard): string | null => {
    if (item.status === 'renamed') return `was ${item.before?.name}`
    const known = item.before && item.after ? resultOf(item) : undefined
    return known && 'heat' in known ? shareText(known.heat.share) : null
  }
  const outlined = area === null ? undefined : heat?.areas[area]
  const areaCount = heat ? heat.areas.length + heat.more : 0

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-shell text-sm">
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border bg-card px-2 lg:gap-3 lg:px-4">
        <Link
          href={back.href}
          aria-label={back.label}
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[10px] ps-1.5 pe-2.5 text-sm font-medium text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring lg:h-[34px]"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          <span className="max-lg:hidden">{back.label}</span>
        </Link>
        <h1 className="m-0 min-w-0 truncate text-base leading-6 font-semibold max-lg:hidden">{title}</h1>
        <h1 className="m-0 min-w-0 lg:hidden">
          <Popover open={listOpen} onOpenChange={setListOpen}>
            <PopoverTrigger
              aria-label={`${title}, show the changed boards`}
              className="inline-flex h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-[10px] border-0 bg-transparent px-2 text-base font-semibold focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="truncate">{title}</span>
              <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent align="start" lang="en" dir="ltr" aria-label="Changed boards" className="max-h-[70dvh] w-[min(320px,calc(100vw-16px))] overflow-y-auto">
              <BoardList changes={changes} current={current} noteOf={noteOf} onPick={pickBoard} />
            </PopoverContent>
          </Popover>
        </h1>
        {board && board.status !== 'pair' ? (
          <Badge tone={TONES[board.status]} size="sm" className="shrink-0">
            {statusLabel(board.status)}
          </Badge>
        ) : null}
        <span className="flex-1" />
        <div className="max-lg:hidden">{views}</div>
        <span className="flex-1 max-lg:hidden" />
        {sourceMenu ?? (
          <span className="shrink-0 pe-1 text-[13px] font-medium whitespace-nowrap">
            <span className="font-normal text-muted-foreground max-lg:hidden">Compared with </span>
            {base ? (
              <>
                <span className="lg:hidden">{base.label}</span>
                <span className="max-lg:hidden">{baseText(base)}</span>
              </>
            ) : (
              'nothing'
            )}
          </span>
        )}
      </header>
      <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
        <nav aria-label="Changed boards" className="w-62 shrink-0 overflow-y-auto border-e border-border bg-card px-2 py-3 max-lg:hidden">
          <BoardList changes={changes} current={current} noteOf={noteOf} onPick={pickBoard} />
        </nav>
        <main className="flex min-w-0 flex-col items-center gap-3 p-3 lg:min-h-0 lg:flex-1 lg:justify-center lg:gap-5 lg:p-5">
          {views ? <div className="w-full lg:hidden">{views}</div> : null}
          {pair && samePicture ? (
            <Message
              title="The picture is the same"
              text={`${board?.labels ? 'Both boards' : 'The file changed, but both versions'} look the same at ${heat.width} x ${heat.height} in the ${theme} theme.`}
            >
              <button type="button" className={`${ACTION} mt-2`} onClick={() => setFlipped(!flipped)}>
                Show the {theme === 'dark' ? 'light' : 'dark'} theme
              </button>
            </Message>
          ) : pair && heatFailure !== null ? (
            <Message title="The heat map could not be made" text={heatFailure}>
              <button type="button" className={`${ACTION} mt-2`} onClick={() => retry(pair)}>
                Try again
              </button>
            </Message>
          ) : board ? (
            <Stage
              before={board.before}
              after={board.after}
              labels={labels}
              names={board.labels}
              theme={theme}
              opacity={opacity}
              corner={!pair ? null : view === 'toggle' ? labels[side] : null}
              grey={pair !== null && view === 'heat'}
              waiting={pair !== null && view === 'heat' && heat === null}
              onReady={setReady}
            >
              {heat && view === 'heat' ? <HeatLayer heat={heat} /> : null}
              {outlined ? <AreaOutline area={outlined} /> : null}
            </Stage>
          ) : base === null ? (
            <Message
              title="Nothing to compare with yet"
              text="This project has no commit with boards. Commit the design folder. Later changes then show here."
            />
          ) : changes.without?.some(({ name }) => name === current) ? (
            <Message
              title="No approved version"
              text={`Nobody approved ${title} yet, or its approval is from before irsim kept approved versions. Approve the board. Later changes then show here.`}
            />
          ) : (
            <Message
              title={changes.boards.length === 0 ? 'No board of this page changed' : 'This board did not change'}
              text={`${title} is the same as in ${base.text ?? baseText(base)}.${changes.boards.length === 0 ? '' : ' Pick a changed board in the list.'}`}
            />
          )}
          {toggling ? (
            <div className={TOOLS}>
              <Segments
                label="Version"
                options={[
                  { id: 'before', label: labels.before },
                  { id: 'after', label: labels.after },
                ]}
                value={side}
                onPick={setSide}
              />
              <span className="text-xs text-muted-foreground max-lg:hidden">Press B to switch</span>
            </div>
          ) : null}
          {heating ? (
            <div className={TOOLS}>
              <span className="text-xs text-muted-foreground">Pixels changed in each square</span>
              <span className="inline-flex items-center gap-1.5 text-xs">
                Few
                {LEVELS.map((opacity) => (
                  <span key={opacity} className="h-3.5 w-[18px] rounded-[3px] bg-highlight" style={{ opacity }} />
                ))}
                All
              </span>
              <Segments
                label="Version under the heat map"
                options={[
                  { id: 'before', label: `On ${under.before}` },
                  { id: 'after', label: `On ${under.after}` },
                ]}
                value={side}
                onPick={setSide}
              />
            </div>
          ) : null}
          {fading ? (
            <div className={TOOLS}>
              <span className="max-w-32 truncate text-[13px] font-medium">{labels.before}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={fade}
                aria-label={`Fade from ${under.before} to ${under.after}`}
                aria-valuetext={`${fade}% ${under.after}`}
                onChange={(event) => {
                  setBlinking(false)
                  setFade(Number(event.target.value))
                }}
                className="m-0 h-7 w-[150px] min-w-[120px] flex-1 accent-primary focus-visible:outline-2 focus-visible:outline-ring lg:w-65"
              />
              <span className="max-w-32 truncate text-[13px] font-medium">{labels.after}</span>
              <span className="w-10 text-end text-[13px] text-muted-foreground tabular-nums">{fade}%</span>
              <button type="button" aria-pressed={blinking} onClick={toggleBlink} className={ACTION}>
                {blinking ? 'Stop' : 'Blink'}
              </button>
            </div>
          ) : null}
        </main>
        {board ? (
          <aside
            aria-label="What changed"
            className="flex shrink-0 flex-col gap-3.5 border-border bg-card px-3 py-3.5 max-lg:flex-1 max-lg:border-t lg:w-75 lg:gap-5 lg:overflow-y-auto lg:border-s lg:p-4"
          >
            <section className="flex flex-col gap-1.5">
              <h2 className={HEADING}>{board.status === 'pair' ? 'What you compare' : 'Why it changed'}</h2>
              <p className="m-0 text-[13px] leading-5 [overflow-wrap:anywhere]">{whyText(board)}</p>
            </section>
            {heat && areaCount > 0 ? (
              <section className="flex flex-col gap-1">
                <h2 className={cn(HEADING, 'flex justify-between')}>
                  <span>
                    {areaCount} changed {areaCount === 1 ? 'area' : 'areas'}
                  </span>
                  <span>{shareText(heat.share)} of pixels</span>
                </h2>
                {heat.areas.map((item, index) => (
                  <button
                    key={`${item.x},${item.y},${item.width},${item.height}`}
                    type="button"
                    aria-pressed={area === index}
                    onClick={() => setPicked(area === index ? null : { pair: pairKey, area: index })}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent p-1.5 text-start hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-accent aria-pressed:font-semibold"
                  >
                    <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold">
                      {index + 1}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span dir="auto" className="text-sm font-medium [overflow-wrap:anywhere]">
                        {item.what ?? `${item.width} x ${item.height} px`}
                      </span>
                      <span dir="auto" className="text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">
                        {item.how ?? `At ${item.x}, ${item.y}`}
                      </span>
                    </span>
                  </button>
                ))}
                {heat.more > 0 ? (
                  <p className="mx-1.5 my-1 text-xs text-muted-foreground">
                    {heat.more} smaller {heat.more === 1 ? 'area is' : 'areas are'} not listed.
                  </p>
                ) : null}
              </section>
            ) : null}
          </aside>
        ) : null}
      </div>
    </div>
  )
}

const TOOLS =
  'flex min-h-13 shrink-0 flex-wrap items-center justify-center gap-3 rounded-[14px] border border-border bg-card px-3.5 py-2 max-lg:w-full'
