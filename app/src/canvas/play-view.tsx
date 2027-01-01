'use client'

import { Button } from '../ui'
import { ChevronLeft, MessageSquare } from '../ui/icons'
import { presetLabel } from '../lib/view-label'
import { isWholeBoard } from '../lib/place-text'
import {
  type CSSProperties,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { BOARD_FRAME, postToFrame } from './board-frame'
import { storageName } from './board-storage'
import { CommentLayer } from './comments/comment-layer'
import { FrameComposer } from './comments/frame-composer'
import { revealMessage } from './comments/model'
import { ThreadPanel } from './comments/thread-panel'
import type { Comment, CommentView, PickedElement } from './comments/types'
import type { useComments } from './comments/use-comments'
import { useCommentMode } from './comments/use-comment-mode'
import type { PlacedBoard, Size } from './geometry'
import { CommentSheet, CompactPlayHeader, type Shift, SizeSheet, ThreadSheet } from './play-sheets'
import { frameUrl } from './project'
import { useHeaderFit } from './use-header-fit'
import {
  compactPhoneDefaults,
  presetState,
  readViewport,
  readZoom,
  rotate,
  stateFromView,
  type PresetId,
  type ViewportState,
  viewOf,
  withSize,
  writeViewport,
  type ZoomMode,
  zoomScale,
} from './viewport'
import { ServerStrip } from './server-strip'
import { touchOn, type TouchPref } from './touch'
import { useServerDown } from './use-server-status'
import { ViewportBar } from './viewport-bar'

export { playScale } from './viewport'

const STORAGE_KEY = 'canvas:play-viewport'
const ZOOM_KEY = 'canvas:play-zoom'
const SHADOW = 'shadow-[0_14px_36px_rgba(20,22,26,0.14)]'
const GRIP = 'absolute rounded-[3px] bg-border-strong'

type Axis = { x: boolean; y: boolean }
type Drag = {
  x: number
  y: number
  width: number
  height: number
  k: number
  axis: Axis
  last: ViewportState | null
}
type Picked = { pick: PickedElement; view: CommentView }

const readStored = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage can be blocked: the choice then lasts for this view only.
  }
}

const RELAYOUT_MS = 250

const scaled = (rect: Comment['rect'], k: number, scroll: { x: number; y: number }) => ({
  x: (rect.x - scroll.x) * k,
  y: (rect.y - scroll.y) * k,
  width: rect.width * k,
  height: rect.height * k,
})

const scrollFrameTo = (win: Window | null | undefined, comment: Comment) => {
  if (!isWholeBoard(comment)) return postToFrame(win, revealMessage(comment))
  const { view } = comment
  if (view) postToFrame(win, { type: 'scroll-to', scroll: { x: view.scrollX, y: view.scrollY } })
}

const typing = (target: EventTarget) => {
  const element = target as HTMLElement
  return (
    element.isContentEditable ||
    element.closest('input, textarea, select, [contenteditable="true"]') !== null
  )
}

const radiusOf = (preset: PresetId, fill: boolean) =>
  fill ? 0 : preset === 'phone' || preset === 'large-phone' ? 18 : 10

const insideMenu = (target: HTMLElement) =>
  target.closest('[role="menu"], [role="menuitemradio"], [data-radix-popper-content-wrapper]') !==
  null

/**
 * Play full screen: one board over the whole window, live. The header picks a device viewport or a
 * free size; the board then lays out for that size, so its media queries answer to it. A page
 * (`board.fill`) in Fit takes the whole stage and scrolls like a site. Comment mode picks an element
 * in the frame and records the viewport with the comment. "Back to canvas" or Esc closes it; a link
 * in the board swaps the board in place.
 */
export function PlayView({
  board,
  reload,
  onClose,
  page,
  thread,
  numbers,
  start = null,
  canVary = true,
  onApproveAndBuild,
  onLocateElsewhere,
  onNotice,
}: {
  board: PlacedBoard
  reload: number
  onClose: () => void
  page: string
  thread: ReturnType<typeof useComments>
  numbers: ReadonlyMap<string, number>
  start?: { view: CommentView; commentId: string } | null
  canVary?: boolean
  onApproveAndBuild?: ((comment: Comment) => Promise<void>) | undefined
  onLocateElsewhere?: ((comment: Comment) => void) | undefined
  onNotice?: (message: string, tone: 'error') => void
}) {
  const [space, setSpace] = useState<Size | null>(null)
  const [hasChosenViewport, setHasChosenViewport] = useState(
    () => start !== null || readStored(STORAGE_KEY) !== null,
  )
  const [state, setState] = useState<ViewportState>(() =>
    start ? stateFromView(start.view) : readViewport(readStored(STORAGE_KEY), board),
  )
  const [chosenZoom, setZoom] = useState<ZoomMode | null>(() => readZoom(readStored(ZOOM_KEY)))
  const root = useRef<HTMLDivElement>(null)
  const { header, startWidth, compact, short } = useHeaderFit(root, board.name)
  const { boardPreset, containZoom } = compactPhoneDefaults({
    compact,
    board,
    windowWidth: space?.width ?? 0,
    hasChosenViewport,
    hasChosenZoom: chosenZoom !== null,
  })
  /** On a compact window, wide non-fill boards default to `contain` until a zoom is picked. */
  const zoom = chosenZoom ?? (containZoom ? 'contain' : compact ? 'fit-width' : 'normal')
  const [sheet, setSheet] = useState<'size' | 'threads' | null>(null)
  const openSheet = compact ? sheet : null
  const [shift, setShift] = useState<Shift>({ x: 0, y: 0 })
  const outline = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [commenting, setCommenting] = useState(false)
  const [touchPref, setTouchPref] = useState<TouchPref>(null)
  const [pinchActive, setPinchActive] = useState(false)
  const [pinchScale, setPinchScale] = useState(1)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [panelOpen, setPanelOpen] = useState(start !== null)
  const [activeId, setActiveId] = useState<string | null>(start?.commentId ?? null)
  const [dragScale, setDragScale] = useState<number | null>(null)
  const frameKey = `${board.name}:${reload}:${refreshNonce}`
  const [readyKey, setReadyKey] = useState<string | null>(null)
  const [scroll, setScroll] = useState({ key: frameKey, x: 0, y: 0 })
  const frameRef = useRef<HTMLIFrameElement>(null)
  const drag = useRef<Drag | null>(null)
  const pick = picked?.pick ?? null
  const dragging = dragScale !== null
  const pending = useRef(start?.commentId ?? null)

  const boardKey = `${board.name}:${board.width}:${board.height}`
  const [seenBoard, setSeenBoard] = useState(boardKey)
  if (seenBoard !== boardKey) {
    setSeenBoard(boardKey)
    setPinchActive(false)
    setPinchScale(1)
    if (state.preset === 'fit' || state.preset === 'board') {
      setState(presetState(state.preset, board))
    }
  }

  // Syncs with the stage's size, an external system: the board refits when the window changes.
  const measure = useCallback((element: HTMLDivElement | null) => {
    stage.current = element
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSpace({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const effectiveState: ViewportState = boardPreset ? presetState('board', board) : state
  const fillFit = board.fill === true && effectiveState.preset === 'fit'
  const shown: ViewportState = fillFit
    ? { ...effectiveState, width: Math.round(space?.width ?? 0), height: Math.round(space?.height ?? 0) }
    : effectiveState
  const k = fillFit ? 1 : (dragScale ?? (space ? zoomScale(zoom, shown, space, compact ? 0 : undefined) : 0))
  const visible = fillFit || k > 0
  const boxWidth = shown.width * k
  const boxHeight = shown.height * k
  const responsive = effectiveState.preset === 'responsive'
  const ready = readyKey === frameKey
  const touch = touchOn(touchPref, effectiveState.preset)

  const syncTouch = () =>
    postToFrame(frameRef.current?.contentWindow, { type: 'touch', on: touch, drag: !commenting })

  const togglePinch = () => {
    const next = !pinchActive
    setPinchActive(next)
    postToFrame(frameRef.current?.contentWindow, { type: 'pinch-mode', on: next })
  }

  const resetPinch = () => {
    setPinchScale(1)
    postToFrame(frameRef.current?.contentWindow, { type: 'pinch-reset' })
  }

  // Syncs with the frame document, an external system: touch mode adds a style, a dot and drag scrolling to it.
  useEffect(() => {
    syncTouch()
  }, [touch, commenting, frameKey])

  const latest = useRef(shown)
  useEffect(() => {
    latest.current = shown
  })

  const change = (next: ViewportState) => {
    setHasChosenViewport(true)
    setState(next)
    setPicked(null)
    store(STORAGE_KEY, writeViewport(next))
  }

  const changeZoom = (next: ZoomMode) => {
    setZoom(next)
    store(ZOOM_KEY, next)
  }

  const serverDown = useServerDown()
  // Comment mode that is on can still be left: a phone has no Esc key.
  const commentOff = false
  const setComment = (on: boolean) => {
    if (on && serverDown) return
    if (on) {
      setPinchActive(false)
      setPinchScale(1)
    }
    setCommenting(on)
    setSheet(null)
    if (on) setPanelOpen(true)
    else setPicked(null)
  }

  const onPick = useCallback(
    (next: PickedElement) => {
      if (next.board !== board.name) return
      setPicked({ pick: next, view: viewOf(latest.current, next.scroll ?? { x: 0, y: 0 }) })
    },
    [board.name],
  )
  useCommentMode(commenting, null, onPick)

  // Syncs with the frame window, an external system: it announces `ready` once the board is drawn.
  useEffect(() => {
    const onMessage = (event: MessageEvent<{ type?: unknown }>) => {
      if (event.data?.type !== 'ready') return
      if (event.source !== frameRef.current?.contentWindow) return
      setReadyKey(frameKey)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [frameKey])

  useEffect(() => {
    if (!ready || pending.current !== null) return
    if (board.scroll && board.scroll > 0) {
      postToFrame(frameRef.current?.contentWindow, {
        type: 'scroll-set',
        top: board.scroll,
        instant: true,
      })
    }
  }, [ready, board.scroll])

  // Syncs the frame's scroll position, an external system: the comment the view opened for is shown once.
  useEffect(() => {
    if (!ready || pending.current === null) return
    const comment = thread.comments.find((candidate) => candidate.id === pending.current)
    if (!comment) return
    pending.current = null
    scrollFrameTo(frameRef.current?.contentWindow, comment)
  }, [ready, thread.comments])

  const relayout = useRef<ReturnType<typeof setTimeout>>(undefined)

  const locate = (comment: Comment) => {
    setActiveId(comment.id)
    setSheet(null)
    if (comment.board !== board.name) {
      if (onLocateElsewhere) onLocateElsewhere(comment)
      else setPanelOpen(true)
      return
    }
    const { view } = comment
    if (view && (view.width !== shown.width || view.height !== shown.height)) {
      setState(stateFromView(view))
      setPicked(null)
      clearTimeout(relayout.current)
      relayout.current = setTimeout(
        () => scrollFrameTo(frameRef.current?.contentWindow, comment),
        RELAYOUT_MS,
      )
      return
    }
    clearTimeout(relayout.current)
    requestAnimationFrame(() => scrollFrameTo(frameRef.current?.contentWindow, comment))
  }

  useEffect(() => () => clearTimeout(relayout.current), [])

  const openThread = useCallback((id: string) => {
    setActiveId(id)
    setPanelOpen(true)
    setSheet('threads')
  }, [])

  const escape = () => {
    if (openSheet) setSheet(null)
    else if (pinchActive) {
      setPinchActive(false)
      postToFrame(frameRef.current?.contentWindow, { type: 'pinch-mode', on: false })
    } else if (commenting) setComment(false)
    else onClose()
  }

  // Syncs with the frame window, an external system: it has the keyboard, so it forwards Esc and C.
  useEffect(() => {
    const onMessage = (event: MessageEvent<{ type?: unknown }>) => {
      if (event.source !== frameRef.current?.contentWindow) return
      const message = event.data as {
        type?: unknown
        details?: { x?: unknown; y?: unknown; active?: unknown; scale?: unknown }
      }
      if (message.type === 'escape') escape()
      else if (message.type === 'comment-key') setComment(!commenting)
      else if (message.type === 'pinch-state') {
        if (typeof message.details?.active === 'boolean') setPinchActive(message.details.active)
        if (typeof message.details?.scale === 'number') setPinchScale(message.details.scale)
      } else if (message.type === 'pull-refresh') {
        setPinchActive(false)
        setPinchScale(1)
        setRefreshNonce((n) => n + 1)
      } else if (
        message.type === 'scroll' &&
        typeof message.details?.x === 'number' &&
        typeof message.details.y === 'number'
      ) {
        setScroll({ key: frameKey, x: message.details.x, y: message.details.y })
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  })

  // Syncs with the window keyboard, an external system: focus can sit on the page after a comment is saved.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return
      const target = event.target as HTMLElement
      if (insideMenu(target)) return
      if (event.key === 'Escape') {
        if (target.closest('textarea')) return
        event.preventDefault()
        escape()
        return
      }
      if (event.key.toLowerCase() !== 'c' || event.ctrlKey || event.metaKey || event.altKey) return
      if (typing(target)) return
      event.preventDefault()
      setComment(!commenting)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const startDrag = (axis: Axis) => (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || k <= 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      width: shown.width,
      height: shown.height,
      k,
      axis,
      last: null,
    }
    setDragScale(k)
  }
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current) return
    const next = withSize(
      state,
      current.axis.x ? current.width + (event.clientX - current.x) / current.k : current.width,
      current.axis.y ? current.height + (event.clientY - current.y) / current.k : current.height,
    )
    current.last = next
    setState(next)
    setPicked(null)
  }
  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current) return
    drag.current = null
    setDragScale(null)
    if (current.last) store(STORAGE_KEY, writeViewport(current.last))
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }
  const grip = (name: string, axis: Axis, className: string, style: CSSProperties) => (
    <div
      key={name}
      aria-hidden="true"
      className={`${GRIP} ${className}`}
      style={style}
      onPointerDown={startDrag(axis)}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    />
  )

  const offset = useMemo(
    () => (scroll.key === frameKey ? { x: scroll.x, y: scroll.y } : { x: 0, y: 0 }),
    [scroll, frameKey],
  )
  const viewport = useMemo(
    () => ({ width: shown.width, height: shown.height }),
    [shown.width, shown.height],
  )
  const pinBoards = useMemo(
    () => [{ ...board, x: 0, y: 0, width: boxWidth, height: boxHeight }],
    [board, boxWidth, boxHeight],
  )
  const atBoardSize = shown.width === board.width && shown.height === board.height
  /** Prompts are not about a place in a board, so the play view leaves them to the canvas. */
  const pinned = useMemo(
    () => thread.comments.filter((comment) => !comment.prompt),
    [thread.comments],
  )
  const boardComments = useMemo(
    () =>
      thread.comments
        .filter(
          (comment) =>
            comment.board === board.name &&
            (comment.view !== undefined || atBoardSize),
        )
        .map((comment) => ({ ...comment, rect: scaled(comment.rect, k, offset) })),
    [thread.comments, board.name, atBoardSize, k, offset],
  )
  const shownPick = useMemo(
    () => (pick ? { ...pick, rect: scaled(pick.rect, k, offset) } : null),
    [pick, k, offset],
  )

  const pickPreset = (id: PresetId) => {
    setTouchPref(null)
    setPinchActive(false)
    setPinchScale(1)
    postToFrame(frameRef.current?.contentWindow, { type: 'pinch-mode', on: false })
    postToFrame(frameRef.current?.contentWindow, { type: 'pinch-reset' })
    change(presetState(id, board, shown))
  }

  const save = async (body: string, images: string[], sendTo: string | null) => {
    if (!picked) return
    const problem = await thread.create(
      { ...picked.pick, page, view: picked.view, body, images },
      sendTo,
    )
    setPicked(null)
    if (problem) onNotice?.(`Saved as a draft. Sending failed: ${problem}`, 'error')
  }

  const threads = (embedded: boolean) => (
    <ThreadPanel
      comments={pinned}
      numbers={numbers}
      activeId={activeId}
      error={thread.error}
      viewport={viewport}
      embedded={embedded}
      titleOf={(name) => (name === board.name ? board.title || board.name : name)}
      onClose={() => setPanelOpen(false)}
      onOpen={setActiveId}
      onLocate={locate}
      onEdit={thread.edit}
      onDelete={thread.remove}
      onResolve={thread.resolve}
      onReply={thread.reply}
      onAnswerQuestions={thread.answerQuestions}
      onSend={thread.send}
      onSendOne={thread.sendOne}
      onRetarget={thread.retarget}
      onApproveAndBuild={onApproveAndBuild}
    />
  )

  const iframeStyle: CSSProperties = fillFit
    ? { pointerEvents: dragging ? 'none' : undefined }
    : {
        left: 0,
        width: shown.width,
        height: shown.height,
        transform: `scale(${k})`,
        pointerEvents: dragging ? 'none' : undefined,
      }

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={`Playing ${board.title || board.name}`}
      className="fixed inset-0 z-screen flex flex-col overflow-hidden bg-surface"
    >
      {compact ? (
        <CompactPlayHeader
          title={board.title || board.name}
          count={pinned.length}
          open={openSheet}
          commenting={commenting}
          commentOff={commentOff}
          inert={openSheet !== null}
          onBack={onClose}
          onSize={() => {
            setPicked(null)
            setSheet('size')
          }}
          onComment={() => setComment(!commenting)}
          onThreads={() => {
            setPicked(null)
            setSheet('threads')
          }}
        />
      ) : (
        <header ref={header} className="relative z-10 grid h-12 shrink-0 grid-cols-[minmax(auto,1fr)_auto_minmax(auto,1fr)] items-center gap-3 border-b border-border bg-card px-3">
          <div className="flex max-w-full items-center gap-2 overflow-hidden" style={{ minWidth: startWidth }}>
            <Button
              variant="ghost"
              size="sm"
              icon={<ChevronLeft className="size-4" />}
              onClick={onClose}
              aria-keyshortcuts="Escape"
            >
              Back to canvas
            </Button>
            <span data-title dir="auto" className="min-w-0 truncate text-sm font-medium text-foreground">
              {board.title || board.name}
            </span>
            <span data-spare className="min-w-0 flex-1 basis-0 truncate text-sm text-muted-foreground">{board.name}</span>
          </div>
          <ViewportBar
            state={shown}
            scale={k}
            zoom={zoom}
            zoomDisabled={fillFit}
            boardSize={{ width: board.width, height: board.height }}
            onPreset={(id) => {
              pickPreset(id)
            }}
            onSize={(width, height) => change(withSize(state, width, height))}
            onRotate={() => change(rotate(state))}
            onZoom={changeZoom}
            touch={touch}
            onTouch={() => {
              if (touch) {
                setPinchActive(false)
                setPinchScale(1)
              }
              setTouchPref(touch ? 'off' : 'on')
            }}
            pinchActive={pinchActive}
            pinchScale={pinchScale}
            onPinch={togglePinch}
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              icon={<MessageSquare className="size-4" />}
              aria-pressed={commenting}
              disabled={commentOff}
              aria-keyshortcuts="C"
              className={commenting ? 'bg-secondary' : ''}
              onClick={() => setComment(!commenting)}
            >
              Comment
              <kbd aria-hidden="true" className="rounded border border-border px-1 font-sans text-[11px] leading-4 text-muted-foreground">C</kbd>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-keyshortcuts="Escape"
              className="shrink-0 text-xs text-muted-foreground"
              onClick={escape}
            >
              <kbd aria-hidden="true" className="rounded border border-border px-1 font-sans text-[11px] leading-4 text-muted-foreground">Esc</kbd> to stop
            </Button>
          </div>
        </header>
      )}
      <ServerStrip />
      <div inert={openSheet !== null} className="flex min-h-0 flex-1">
        <div
          ref={measure}
          className={`relative flex min-w-0 flex-1 ${fillFit ? 'overflow-hidden' : 'overflow-auto'}`}
        >
          {visible ? (
            <div
              className={
                fillFit
                  ? 'absolute inset-0'
                  : `m-auto flex min-h-0 shrink-0 flex-col items-center ${compact ? 'pb-2' : 'p-6 pb-0'}`
              }
              style={
                shift.x || shift.y
                  ? { transform: `translate(${-shift.x}px, ${-shift.y}px)` }
                  : undefined
              }
            >
              <div
                data-board={board.name}
                className={fillFit ? 'relative size-full' : 'relative shrink-0'}
                style={fillFit ? undefined : { width: boxWidth, height: boxHeight }}
              >
                <div
                  className={`relative size-full overflow-hidden bg-white ${fillFit ? '' : SHADOW}`}
                  style={{ borderRadius: radiusOf(state.preset, fillFit) }}
                >
                  <iframe
                    ref={frameRef}
                    key={frameKey}
                    src={frameUrl(board.name)}
                    title={board.name}
                    name={storageName()}
                    {...BOARD_FRAME}
                    className={`block border-0 bg-white ${
                      fillFit ? 'absolute inset-0 size-full' : 'absolute top-0 origin-top-left'
                    }`}
                    style={iframeStyle}
                    onLoad={(event) => {
                      event.currentTarget.contentWindow?.focus()
                      syncTouch()
                    }}
                  />
                  {!compact && touch && (pinchActive || pinchScale > 1) ? (
                    <div
                      role="status"
                      aria-label="Pinch zoom controls"
                      className="absolute inset-x-4 bottom-4 z-5 flex items-center gap-2 rounded-[10px] border border-border bg-card px-2.5 py-2 text-xs shadow-[0_14px_36px_rgba(20,22,26,0.14)]"
                    >
                      <span className="font-semibold text-foreground tabular-nums">
                        {`${Math.round(pinchScale * 100)}%`}
                      </span>
                      <span className="flex-1 truncate text-muted-foreground">
                        {pinchActive ? 'Drag point or Alt+drag' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={resetPinch}
                        className="h-7 rounded-md border border-border-strong bg-background px-2 text-xs font-medium text-foreground"
                      >
                        Reset 100%
                      </button>
                      {pinchActive ? (
                        <button
                          type="button"
                          onClick={togglePinch}
                          className="h-7 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground"
                        >
                          Done
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {responsive
                  ? [
                      grip('width', { x: true, y: false }, 'h-12 w-1.5 cursor-ew-resize', {
                        right: -14,
                        top: '50%',
                        transform: 'translateY(-50%)',
                      }),
                      grip('height', { x: false, y: true }, 'h-1.5 w-12 cursor-ns-resize', {
                        left: '50%',
                        bottom: -14,
                        transform: 'translateX(-50%)',
                      }),
                      grip('corner', { x: true, y: true }, 'size-2.5 cursor-nwse-resize', {
                        right: -14,
                        bottom: -14,
                      }),
                    ]
                  : null}
                <div dir="ltr" className="pointer-events-none absolute inset-0 overflow-hidden">
                  <CommentLayer
                    boards={pinBoards}
                    comments={boardComments}
                    numbers={numbers}
                    activeId={activeId}
                    onOpen={openThread}
                    viewport={viewport}
                    scrolls={false}
                  />
                  {compact && shownPick ? (
                    <div
                      ref={outline}
                      aria-hidden="true"
                      className="outline-pick absolute start-0 top-0 outline-2"
                      style={{
                        width: shownPick.rect.width,
                        height: shownPick.rect.height,
                        transform: `translate(${shownPick.rect.x}px, ${shownPick.rect.y}px)`,
                      }}
                    />
                  ) : null}
                  {!compact && commenting && picked && pick && shownPick ? (
                    <div className="pointer-events-auto">
                      <FrameComposer
                        canVary={canVary}
                        key={`${pick.file}:${pick.line}:${pick.rect.x}:${pick.rect.y}`}
                        size={{ width: boxWidth, height: boxHeight }}
                        pick={shownPick}
                        page={page}
                        onSent={() => setPicked(null)}
                        onSave={save}
                        onCancel={() => setPicked(null)}
                      />
                    </div>
                  ) : null}
                </div>
              </div>
              {fillFit ? null : (
                <p
                  className={`m-0 text-xs text-muted-foreground tabular-nums ${
                    responsive ? 'mt-4' : 'mt-2'
                  }`}
                >
                  {presetLabel(state.preset)} · {shown.width} × {shown.height}{touch ? ' · Touch' : ''}{pinchScale > 1 ? ` · Preview zoom ${Math.round(pinchScale * 100)}%` : ''}{touch && !pinchActive && pinchScale <= 1 ? ' · Alt+drag to pinch' : ''}
                </p>
              )}
            </div>
          ) : null}
        </div>
        {panelOpen && !compact ? threads(false) : null}
      </div>
      {openSheet === 'size' ? (
        <SizeSheet
          state={shown}
          scale={k}
          zoom={zoom}
          zoomDisabled={fillFit}
          boardSize={{ width: board.width, height: board.height }}
          touch={touch}
          onPreset={(id) => {
            pickPreset(id)
            setSheet(null)
          }}
          onRotate={() => change(rotate(state))}
          onZoom={changeZoom}
          onTouch={() => setTouchPref(touch ? 'off' : 'on')}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {openSheet === 'threads' ? (
        <ThreadSheet count={pinned.length} onClose={() => setSheet(null)}>
          {threads(true)}
        </ThreadSheet>
      ) : null}
      {compact && commenting && pick ? (
        <CommentSheet
          key={`${pick.file}:${pick.line}:${pick.rect.x}:${pick.rect.y}`}
          pick={pick}
          side={short}
          target={outline}
          stage={stage}
          shift={shift}
          onShift={setShift}
          keepAs={`play:${board.name}`}
          onSave={save}
          onClose={() => setPicked(null)}
        />
      ) : null}
    </div>
  )
}
