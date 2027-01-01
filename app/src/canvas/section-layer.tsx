'use client'

// The label is pointer-only: Shift+S and the inspector create, rename and delete from the keyboard.
/* oxlint-disable jsx-a11y/no-static-element-interactions */

import Link from 'next/link'
import {
  type KeyboardEvent,
  memo,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { Camera } from './camera'
import { type Handle, moveRect, type Move, placeOf, resizeRect } from './frame-edit'
import { boundsOf, type PlacedBoard, type Rect } from './geometry'
import { readMovePrefs } from './move-prefs'
import { bindPointerGesture } from './pointer-gesture'
import { SECTION_TONES } from './section-colors'
import { type LiveSection, type LiveSections } from './section-paint'
import { type PlacedSection, SECTION_LABEL } from './sections'
import {
  type Guide,
  sectionSnapTargets,
  SNAP_DISTANCE,
  tuneSectionMove,
  tuneSectionResize,
} from './snap'

const DRAG_THRESHOLD = 3
const LABEL_Z_BASE = 50
/** The tab ends before the round top right corner of its area. */
const TAB_CORNER = 12

const rectOf = ({ x, y, width, height }: Rect): Rect => ({ x, y, width, height })
const same = (a: Rect, b: Rect) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

function RenameField({ title, onDone }: { title: string; onDone: (title: string | null) => void }) {
  const finished = useRef(false)
  const attach = useCallback((element: HTMLInputElement | null) => {
    element?.focus()
    element?.select()
  }, [])
  const finish = (value: string | null) => {
    if (finished.current) return
    finished.current = true
    onDone(value)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation()
    if (event.key === 'Enter') finish(event.currentTarget.value)
    else if (event.key === 'Escape') finish(null)
  }
  return (
    <input
      ref={attach}
      defaultValue={title}
      aria-label="Section name"
      dir="auto"
      spellCheck={false}
      onKeyDown={onKeyDown}
      onBlur={(event) => finish(event.currentTarget.value)}
      onPointerDown={(event) => event.stopPropagation()}
      className="pointer-events-auto h-full w-48 max-w-full rounded-t-[6px] border border-ring bg-background px-2 text-[13px] font-semibold text-foreground outline-none"
    />
  )
}

type Props = {
  hovered: string | null
  live: LiveSections
  onHover: (id: string | null) => void
  sections: PlacedSection[]
  boards: PlacedBoard[]
  pageId: string
  camera: Camera
  renaming: string | null
  /** False in the Hand tool, which pans from a label instead of moving the section. */
  movable: boolean
  onSelect: (names: string[], additive: boolean) => void
  onRenameStart: (id: string) => void
  onRename: (id: string, title: string | null) => void
  onPreview: (rects: Record<string, Rect> | null) => void
  /** The section a click or drag on a label selected; its members are the selection. */
  selectedSection?: string | null
  onSelectSection?: (id: string) => void
  /** The label was dragged: the members' moves, which also move the stored areas of the section and below. */
  onMoveSection: (id: string, moves: Move[], label: string) => void
  /** A handle was dragged: the new area, never smaller than the section's fit. */
  onResizeSection: (id: string, rect: Rect) => void
  /** The snap lines of the section being moved or resized, `[]` for none; `[]` again when the gesture ends. */
  onGuides?: (guides: Guide[]) => void
}

const HANDLES: { handle: Handle; left: string; top: string; cursor: string }[] = [
  { handle: 'nw', left: '0%', top: '0%', cursor: 'cursor-nwse-resize' },
  { handle: 'n', left: '50%', top: '0%', cursor: 'cursor-ns-resize' },
  { handle: 'ne', left: '100%', top: '0%', cursor: 'cursor-nesw-resize' },
  { handle: 'e', left: '100%', top: '50%', cursor: 'cursor-ew-resize' },
  { handle: 'se', left: '100%', top: '100%', cursor: 'cursor-nwse-resize' },
  { handle: 's', left: '50%', top: '100%', cursor: 'cursor-ns-resize' },
  { handle: 'sw', left: '0%', top: '100%', cursor: 'cursor-nesw-resize' },
  { handle: 'w', left: '0%', top: '50%', cursor: 'cursor-ew-resize' },
]

/**
 * The sections, in one layer under the frames. `SectionPaint` draws the area: a light tinted card for
 * a top level section, and only a line for a sub-section. This layer draws the label, a tab in the
 * section's color that stands on the top left corner. The label paints above the frames, a parent label above its sub-section
 * labels, and its screen size grows slightly with zoom (`--label-scale`).
 * Parents come before their sub-sections. Only the label takes the pointer. A click selects the
 * member boards, Shift adds them, a drag moves them all with one commit, and a double click renames
 * the section.
 */
export const SectionLayer = memo(function SectionLayer({
  live,
  hovered,
  onHover,
  sections,
  boards,
  pageId,
  camera,
  renaming,
  movable,
  onSelect,
  onRenameStart,
  onRename,
  onPreview,
  selectedSection = null,
  onSelectSection,
  onMoveSection,
  onResizeSection,
  onGuides,
}: Props) {
  const [liveRect, setLiveRectState] = useState<LiveSection>(null)
  const cancelGesture = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelGesture.current?.(), [])
  const setLiveRect = (value: LiveSection) => {
    setLiveRectState(value)
    live.set(value)
  }
  const maxDepth = sections.reduce((deepest, { depth }) => Math.max(deepest, depth), 0)

  const snapTargets = (id: string, carried: string[]): Rect[] =>
    sectionSnapTargets(id, carried, boards, sections)

  const press = (event: PointerEvent<HTMLElement>, placed: PlacedSection) => {
    if (event.button !== 0 || !movable) return
    event.stopPropagation()
    const element = event.currentTarget
    const { pointerId, clientX, clientY } = event
    const k = camera.view.k || 1
    const items = boards
      .filter((board) => placed.members.includes(board.name))
      .map((board) => ({ name: board.name, start: placeOf(board) }))
    const additive = event.shiftKey
    const prefs = readMovePrefs()
    const tuning = { step: prefs.step, snap: prefs.snap, threshold: SNAP_DISTANCE / k }
    const others = snapTargets(placed.section.id, placed.members)
    let dragging = false
    let current: Move[] = items.map(({ name, start }) => ({ name, rect: start, before: start }))
    let frame = 0
    camera.focusViewport()
    cancelGesture.current?.()
    cancelGesture.current = bindPointerGesture({
      element,
      pointerId,
      onMove: (next) => {
        const dx = next.clientX - clientX
        const dy = next.clientY - clientY
        if (!dragging) {
          if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
          dragging = true
          onSelect(placed.members, false)
          onSelectSection?.(placed.section.id)
        }
        const raw = items.map(({ name, start }) => ({
          name,
          rect: moveRect(start, dx / k, dy / k),
          before: start,
        }))
        const free = next.ctrlKey || next.metaKey
        let guides: Guide[] = []
        let shift = { dx: 0, dy: 0 }
        if (!(free || (!prefs.snap && prefs.step === 0))) {
          const tuned = tuneSectionMove(
            moveRect(placed.bounds, dx / k, dy / k),
            raw.map(({ rect }) => rect),
            others,
            tuning,
          )
          shift = { dx: tuned.dx, dy: tuned.dy }
          guides = tuned.guides
        }
        current = raw.map((item) => ({
          ...item,
          rect: { ...item.rect, x: item.rect.x + shift.dx, y: item.rect.y + shift.dy },
        }))
        if (!frame) {
          frame = requestAnimationFrame(() => {
            frame = 0
            onPreview(Object.fromEntries(current.map(({ name, rect }) => [name, rect])))
            onGuides?.(guides)
          })
        }
      },
      onEnd: (commit) => {
        cancelGesture.current = null
        cancelAnimationFrame(frame)
        onGuides?.([])
        if (!dragging) {
          if (commit) {
            onSelect(placed.members, additive)
            onSelectSection?.(placed.section.id)
          }
          return
        }
        const moved = current.filter(({ rect, before }) => !same(rect, before))
        if (commit && moved.length > 0)
          onMoveSection(placed.section.id, moved, `move of ${placed.section.title}`)
        else onPreview(null)
      },
    })
  }

  const startResize = (event: PointerEvent<HTMLElement>, placed: PlacedSection, handle: Handle) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    const element = event.currentTarget
    const { pointerId, clientX, clientY } = event
    const k = camera.view.k || 1
    const start = rectOf(placed.bounds)
    const prefs = readMovePrefs()
    const tuning = { step: prefs.step, snap: prefs.snap, threshold: SNAP_DISTANCE / k }
    const others = snapTargets(placed.section.id, placed.members)
    let rect = start
    camera.focusViewport()
    cancelGesture.current?.()
    cancelGesture.current = bindPointerGesture({
      element,
      pointerId,
      onMove: (next) => {
        const dragged = resizeRect(
          start,
          handle,
          (next.clientX - clientX) / k,
          (next.clientY - clientY) / k,
          { width: 1, height: 1 },
        )
        // The area always holds the boards and sub-sections, so a resize cannot cut one out. A wrap
        // section is the exception: its boards reflow to the new width when the resize is saved.
        const held = placed.section.layout
          ? dragged
          : rectOf(boundsOf([dragged, placed.fit]) ?? dragged)
        const free = next.ctrlKey || next.metaKey
        const tuned =
          free || (!prefs.snap && prefs.step === 0)
            ? { rect: held, guides: [] }
            : tuneSectionResize(held, handle, others, tuning, placed.section.layout ? null : placed.fit)
        rect = tuned.rect
        setLiveRect({ id: placed.section.id, rect })
        onGuides?.(tuned.guides)
      },
      onEnd: (commit) => {
        cancelGesture.current = null
        setLiveRect(null)
        onGuides?.([])
        if (commit && !same(rect, start)) onResizeSection(placed.section.id, rect)
      },
    })
  }

  return (
    <>
      {sections.map((placed) => {
        const { section, members, depth } = placed
        const bounds = liveRect?.id === section.id ? liveRect.rect : placed.bounds
        const selectedHere = selectedSection === section.id
        const active = selectedHere || hovered === section.id
        const variants = section.variantOf !== undefined
        const color = SECTION_TONES[placed.color ?? 'gray'].dot
        const subs = sections.filter((candidate) => candidate.section.parent === section.id).length
        const count =
          placed.own === 0 && subs > 0
            ? `${subs} ${subs === 1 ? 'section' : 'sections'}`
            : `${members.length} ${members.length === 1 ? 'board' : 'boards'}`
        return (
          <div
            key={section.id}
            data-section={section.id}
            className="pointer-events-none absolute"
            style={{
              left: bounds.x,
              top: bounds.y,
              width: bounds.width,
              height: bounds.height,
            }}
          >
            <div
              className={`absolute flex origin-bottom-left items-center gap-3.5 ${
                depth > 0 && !selectedHere ? 'in-data-labels-off:invisible' : ''
              }`}
              style={{
                insetInlineStart: 0,
                bottom: '100%',
                maxWidth: `calc((var(--k, 1) * ${bounds.width}px - ${TAB_CORNER}px) / var(--label-scale, 1))`,
                height: SECTION_LABEL,
                transform: 'scale(calc(var(--inv, 1) * var(--label-scale, 1)))',
                zIndex: LABEL_Z_BASE + (maxDepth - depth),
              }}
            >
              {renaming === section.id ? (
                <RenameField title={section.title} onDone={(title) => onRename(section.id, title)} />
              ) : (
                <span
                  data-section-label=""
                  data-section-id={section.id}
                  className={`pointer-events-auto box-border relative flex h-full min-w-0 items-center gap-2 rounded-t-[6px] px-2 text-background ${
                    movable ? 'cursor-move' : 'cursor-grab'
                  }`}
                  style={{ background: color, boxShadow: active ? 'inset 0 0 0 1px var(--ring)' : undefined }}
                  onPointerDown={(event) => press(event, placed)}
                  onPointerEnter={() => onHover(section.id)}
                  onPointerLeave={() => onHover(null)}
                  onDoubleClick={() => movable && onRenameStart(section.id)}
                >
                  <span
                    dir="auto"
                    className="truncate text-[13px] in-data-zoomed-out:text-[11.7px] font-semibold whitespace-nowrap"
                  >
                    {section.title}
                  </span>
                  <span className="shrink-0 text-xs whitespace-nowrap opacity-80 in-data-zoomed-out:hidden">
                    {count}
                  </span>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute start-full bottom-0 size-1.5"
                    style={{ background: `radial-gradient(circle at 100% 0, transparent 5.5px, ${color} 6px)` }}
                  />
                </span>
              )}
              {variants ? (
                <Link
                  href={`/p/${encodeURIComponent(pageId)}/compare/${encodeURIComponent(section.variantOf ?? '')}`}
                  onPointerDown={(event) => event.stopPropagation()}
                  className="pointer-events-auto mb-1 inline-flex h-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-border-strong bg-card px-2.5 text-xs font-medium text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3" />
                    <path d="M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3" />
                    <path d="M12 2v20" />
                  </svg>
                  Compare
                </Link>
              ) : null}
            </div>
            {selectedHere && movable
              ? HANDLES.map(({ handle, left, top, cursor }) => (
                  <div
                    key={handle}
                    data-section-handle={handle}
                    className={`pointer-events-auto absolute grid place-items-center ${cursor}`}
                    style={{
                      left,
                      top,
                      width: 'calc(var(--inv, 1) * 16px)',
                      height: 'calc(var(--inv, 1) * 16px)',
                      transform: 'translate(-50%, -50%)',
                    }}
                    onPointerDown={(event) => startResize(event, placed, handle)}
                  >
                    <span
                      className="border-solid bg-white"
                      style={{
                        width: 'calc(var(--inv, 1) * 8px)',
                        height: 'calc(var(--inv, 1) * 8px)',
                        borderWidth: 'calc(var(--inv, 1) * 1px)',
                        borderColor: 'var(--ring)',
                      }}
                    />
                  </div>
                ))
              : null}
          </div>
        )
      })}
    </>
  )
})
