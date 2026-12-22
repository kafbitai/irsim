'use client'

import Link from 'next/link'
import { type KeyboardEvent, useRef, useState } from 'react'
import type { ComponentEntry, ComponentsOverview } from '../../lib/design-system'
import { cn, Input } from '../../ui'
import { ChevronRight, CopyIcon, Plus, SearchIcon } from '../../ui/icons'
import { ComponentPreview } from './component-preview'
import { groupComponents, listText, matchComponents, plural, usageOf } from './model'
import { Blank, BLANK_TEXT, Btn, Dialog, FIELD, LinkButton } from './parts'

const SHOWN_USES = 4
const STEPS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** The nearest card in the direction of the arrow key, so the move follows the rows on the screen. */
const neighbour = (from: HTMLElement, cards: HTMLElement[], [dx, dy]: [number, number]) => {
  if (dx !== 0) return cards[cards.indexOf(from) + dx]
  const start = from.getBoundingClientRect()
  return cards
    .map((card) => ({ card, box: card.getBoundingClientRect() }))
    .filter(({ box }) => (box.top - start.top) * dy > 1)
    .sort(
      (a, b) =>
        (a.box.top - b.box.top) * dy || Math.abs(a.box.left - start.left) - Math.abs(b.box.left - start.left),
    )[0]?.card
}

const boardHref = (pageId: string, board: string) =>
  `/p/${encodeURIComponent(pageId)}?board=${encodeURIComponent(board)}`

function Detail({
  component,
  onCopy,
}: {
  component: ComponentEntry
  onCopy: () => void
}) {
  const [all, setAll] = useState(false)
  const { usedBy, props } = component
  const uses = all ? usedBy : usedBy.slice(0, SHOWN_USES)
  return (
    <>
      <ComponentPreview component={component} padding={20} className="h-44" />
      <div className="flex flex-col gap-4.5 border-t border-border p-4">
        <div>
          <h3 className="m-0 text-base leading-6 font-semibold wrap-anywhere">{component.title}</h3>
          <span className="block truncate text-xs leading-[18px] text-muted-foreground">
            design/{component.file}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Btn tone="solid" className="flex-1" onClick={onCopy}>
            <CopyIcon aria-hidden="true" />
            Copy import tag
          </Btn>
          <Btn asChild className="flex-1">
            <Link href={boardHref(component.pageId, component.frame)}>Open board</Link>
          </Btn>
        </div>
        <section>
          <h2 className="m-0 text-[13px] leading-5 font-semibold">{usageOf(component)}</h2>
          <p className="m-0 mt-0.5 text-xs leading-[18px] text-muted-foreground">
            {usedBy.length > 0
              ? `A change to this board shows in ${usedBy.length === 1 ? 'it' : 'all of them'}.`
              : 'Copy the import tag into a board, or ask your agent to use this component.'}
          </p>
          {usedBy.length > 0 ? (
            <ul className="m-0 mt-1.5 flex list-none flex-col p-0">
              {uses.map((use) => (
                <li
                  key={use.name}
                  className="flex min-h-8 items-stretch border-t border-border text-[13px] first:border-t-0"
                >
                  {use.pageId ? (
                    <Link
                      href={boardHref(use.pageId, use.name)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-foreground no-underline hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span className="min-w-0 flex-1 truncate">{use.title}</span>
                      <span className="max-w-28 truncate text-xs text-muted-foreground">{use.pageTitle}</span>
                      <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
                    </Link>
                  ) : (
                    <span className="min-w-0 flex-1 self-center truncate">{use.title}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          {usedBy.length > uses.length ? (
            <LinkButton onClick={() => setAll(true)}>Show {usedBy.length - uses.length} more</LinkButton>
          ) : null}
        </section>
        {props.length > 0 ? (
          <section>
            <h2 className="m-0 text-[13px] leading-5 font-semibold">Options</h2>
            <ul className="m-0 mt-1 flex list-none flex-col p-0">
              {props.map((prop) => (
                <li
                  key={prop.name}
                  className="flex min-h-8 items-center gap-2 border-t border-border py-1 text-[13px] first:border-t-0"
                >
                  <span className="min-w-0 flex-1 truncate">{prop.name}</span>
                  <span className="max-w-[65%] text-end text-xs text-muted-foreground wrap-anywhere">
                    {prop.values}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  )
}

const SEGMENT =
  'inline-flex h-6.5 cursor-pointer items-center gap-1.5 rounded-[7px] px-3.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default max-sm:h-8 max-sm:px-3'

export function ComponentsTab({
  data,
  duplicates,
  onCopy,
  onNew,
  onChooseSections,
  onReviewDuplicates,
}: {
  data: ComponentsOverview
  /** The count of repeated elements, or null while it is unknown. */
  duplicates: number | null
  onCopy: (component: ComponentEntry) => void
  onNew: () => void
  onChooseSections: () => void
  onReviewDuplicates: () => void
}) {
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [unusedOnly, setUnusedOnly] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const { components, sections } = data
  const unused = components.filter((one) => one.usedBy.length === 0).length

  if (components.length === 0) {
    return (
      <div className="mt-6">
        <Blank
          title="No components yet"
          actions={
            <>
              {duplicates ? (
                <Btn tone="solid" onClick={onReviewDuplicates}>
                  Review duplicates
                </Btn>
              ) : null}
              <Btn tone={duplicates ? 'plain' : 'solid'} onClick={onNew}>
                <Plus aria-hidden="true" />
                New component
              </Btn>
            </>
          }
        >
          <p className={BLANK_TEXT}>
            A component is a board you draw once and import into other boards. When you change it,
            every board that imports it changes too.
          </p>
          {duplicates ? (
            <p className="m-0 mt-2 max-w-110 font-medium">
              {plural(duplicates, 'element')} already {duplicates === 1 ? 'repeats' : 'repeat'} across
              your boards.
            </p>
          ) : null}
        </Blank>
        {sections.length > 0 ? (
          <p className="m-0 mt-4 text-center text-[13px] text-muted-foreground">
            Are your components on the canvas already?{' '}
            <LinkButton onClick={onChooseSections}>Choose sections</LinkButton>
          </p>
        ) : null}
      </div>
    )
  }

  const onlyUnused = unusedOnly && unused > 0
  const shown = matchComponents(components, query, onlyUnused)
  const current = shown.find((one) => one.name === selected) ?? shown[0]
  const chosen = sections.filter((section) => section.chosen && section.boards > 0)

  const move = (event: KeyboardEvent<HTMLElement>) => {
    const step = STEPS[event.key]
    const from = (event.target as HTMLElement).closest<HTMLElement>('[data-card]')
    if (!step || !from) return
    event.preventDefault()
    const cards = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-card]')]
    const next = neighbour(from, cards, step)
    if (!next) return
    setSelected(next.dataset.card ?? null)
    next.focus()
  }

  return (
    <>
      <div className="mt-6 mb-5 flex min-h-8.5 items-center gap-4 max-sm:my-4 max-sm:flex-wrap max-sm:gap-2.5">
        <div className="relative max-w-75 flex-1 max-sm:max-w-none max-sm:basis-full">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={search}
            type="search"
            aria-label="Search components"
            placeholder="Search components"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={cn(FIELD, 'h-8.5 ps-8.5 max-sm:h-10')}
          />
        </div>
        <div
          role="group"
          aria-label="Show"
          className="inline-flex gap-0.5 rounded-[10px] border border-border bg-card p-[3px]"
        >
          <button
            type="button"
            aria-pressed={!onlyUnused}
            onClick={() => setUnusedOnly(false)}
            className={cn(SEGMENT, onlyUnused ? 'text-muted-foreground' : 'bg-secondary text-foreground')}
          >
            All
          </button>
          <button
            type="button"
            aria-pressed={onlyUnused}
            disabled={unused === 0}
            onClick={() => setUnusedOnly(true)}
            className={cn(SEGMENT, onlyUnused ? 'bg-secondary text-foreground' : 'text-muted-foreground')}
          >
            Not used
            <span className="font-normal text-muted-foreground tabular-nums max-sm:hidden">{unused}</span>
          </button>
        </div>
        <div className="flex-1 max-sm:hidden" />
        <Btn className="max-sm:ms-auto" onClick={onNew}>
          <Plus aria-hidden="true" />
          New component
        </Btn>
      </div>

      {current ? (
        <div className="grid grid-cols-[minmax(0,1fr)_336px] items-start gap-6 max-[900px]:grid-cols-1">
          <div onKeyDown={move}>
            {groupComponents(shown).map((group) => (
              <section key={group.key} className="mb-6">
                <div className="mb-2.5 flex items-baseline gap-2">
                  <h2 className="m-0 text-sm leading-5 font-semibold">{group.title}</h2>
                  <span className="text-[13px] text-muted-foreground">{group.items.length}</span>
                </div>
                <ul className="m-0 grid list-none grid-cols-3 gap-3 p-0 max-sm:grid-cols-2">
                  {group.items.map((one) => {
                    const on = one === current
                    return (
                      <li key={one.name} className="min-w-0">
                        <button
                          type="button"
                          data-card={one.name}
                          aria-pressed={on}
                          tabIndex={on ? 0 : -1}
                          onClick={() => {
                            setSelected(one.name)
                            if (window.matchMedia('(width < 900px)').matches) setOpen(true)
                          }}
                          className={cn(
                            'block w-full cursor-pointer overflow-hidden rounded-xl border border-border bg-card p-0 text-start text-foreground hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                            on &&
                              'min-[900px]:border-foreground min-[900px]:shadow-[0_0_0_1px_var(--foreground)] min-[900px]:hover:border-foreground',
                          )}
                        >
                          <ComponentPreview
                            component={one}
                            padding={12}
                            className="h-28 max-sm:h-[90px]"
                          />
                          <span className="block border-t border-border px-3 pt-2.5 pb-3">
                            <span className="block truncate text-sm leading-5 font-medium">{one.title}</span>
                            <span className="block truncate text-xs leading-[18px] text-muted-foreground">
                              {usageOf(one)}
                            </span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
            <p className="m-0 text-[13px] text-muted-foreground">
              Shows boards in the {chosen.length === 1 ? 'section' : 'sections'}{' '}
              {listText(chosen.map((section) => section.title))}.{' '}
              <LinkButton onClick={onChooseSections}>Choose sections</LinkButton>
            </p>
          </div>
          <aside
            aria-label="Selected component"
            className="sticky top-8 max-h-[calc(100vh-64px)] overflow-y-auto rounded-xl border border-border bg-card max-[900px]:hidden"
          >
            <Detail
              key={current.name}
              component={current}
              onCopy={() => onCopy(current)}
            />
          </aside>
        </div>
      ) : (
        <Blank
          title={`No component matches “${query.trim()}”`}
          actions={
            <Btn
              onClick={() => {
                setQuery('')
                search.current?.focus()
              }}
            >
              Clear search
            </Btn>
          }
        >
          <p className={BLANK_TEXT}>Check the spelling, or draw it as a new component.</p>
        </Blank>
      )}

      {open && current ? (
        <Dialog sheet title="Component" onClose={() => setOpen(false)}>
          <Detail
            component={current}
            onCopy={() => onCopy(current)}
          />
        </Dialog>
      ) : null}
    </>
  )
}
