'use client'

// The viewport is a custom pan/zoom widget: it needs focus and pointer handlers for its shortcuts.
/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type SetStateAction } from 'react'
import { ApproveBox } from './approvals/approve-box'
import { useApprovals } from './approvals/use-approvals'
import { useBoardStorage } from './board-storage'
import { copyImage, copyPlainText, downloadBlob } from './clipboard'
import { DeviceConvertDialog } from './device-convert-dialog'
import {
  type ConvertCandidate,
  type ConvertProjectSummary,
  buildConvertEdits,
  findTallDeviceBoards,
  hasSeenConvertPrompt,
  markConvertPromptSeen,
} from '../lib/device-convert'
import type { PageEditBatchItem, ResizeAllResult } from '../lib/resize-all-pages'
import { deviceCopyNote, fullPageCopyState, type ImageCopyMode } from '../lib/device-image'
import {
  deviceLinkRole,
  fixedWidthWarningOf,
  siblingDevicesOf,
  siblingLinkSegments,
  sourceBoardOf,
  usedDevicesForBoard,
} from '../lib/device-group'
import { LinkIcon } from '../ui/icons'
import { fetchBoard, useBoardSource } from './use-board-source'
import { localUrl } from './project'
import { CommentLayer } from './comments/comment-layer'
import { Composer } from './comments/composer'
import { ContextMenu } from './context-menu'
import { changesHref } from './changes/model'
import { approvalHref, pairHref } from './changes/pairs'
import { councilHref } from './council/model'
import { canvasMenuGroups, menuGroups, type MenuItemId } from './context-menu-model'
import { boardPick, buildNote, elementLabel, numberComments, placedRect } from './comments/model'
import { RecoveryNotice } from './comments/recovery-notice'
import { ThreadPanel } from './comments/thread-panel'
import type { Comment, CommentView, PickedElement } from './comments/types'
import { useBoardReloads } from './comments/use-board-reloads'
import { useCommentMode } from './comments/use-comment-mode'
import { useComments } from './comments/use-comments'
import { SessionRow } from './comments/session-row'
import { useSession, retrySession } from './comments/use-session'
import { useEvents } from './comments/use-events'
import { type FoundAt, useReveal } from './comments/use-reveal'
import { resolveBoardAgentState } from './agent-state'
import { useActivity } from './use-activity'
import { useEditing } from './use-editing'
import { Frame } from './frame'
import {
  getDeviceContentWidth,
  getDeviceScroll,
  hasDeviceScroll,
  hasSeenHint,
  markHintSeen,
  SCROLL_HINT_KEY,
  setDeviceContentWidth,
  setDeviceScroll,
  TOUCH_HINT_KEY,
} from './device-scroll'
import type { DeviceScrollTarget } from './use-gestures'
import { postToFrame, fromFrame } from './board-frame'
import { deviceBodyOf } from '../lib/device-frame'
import { GlobalSearch } from './global-search'
import { editsOf, type Move } from './frame-edit'
import { EmptyPage } from './empty-page'
import { ClusterNames } from './cluster-names'
import { clusterGroups, placeClusters } from './clusters'
import { boardsInRect, buildPageLayout, MAX_NAME_ROOM, nameRooms, pageInView, type Rect, revealEdges } from './geometry'
import { ArrangeDialog } from './arrange-dialog'
import { answersRepeat, arrangeMessage, type LastArrange } from './arrange-result'
import { AgentComposer } from './composer'
import { composerScopeFor, promptNames } from './composer-model'
import { DRAWER_WIDTH, Inspector, InspectorColumn, InspectorMulti } from './inspector'
import { Marquee } from './marquee'
import { noticeFor, type Outcome } from './history'
import { isVisible } from './mount-policy'
import { adjacentBoard, readingOrder } from './navigation'
import { Overlay } from './overlay'
import { SnapGuides, type SnapGuidesHandle } from './snap-guides'
import type { Guide } from './snap'
import { patchPage } from './page-menu'
import { PagePopovers, type PagePopover } from './page-popover'
import { sendAsk, sendPageRequest } from './page-requests'
import { PlayView } from './play-view'
import { reduceSelection, type Selection } from './selection'
import {
  clearStaleBoardParam,
  initialBoardSelection,
  missingBoardNotice,
} from './board-focus'
import {
  assignEdits,
  colorEdits,
  createSectionEdits,
  deleteSectionEdits,
  detachSectionEdits,
  moveSectionEdits,
  resizeSectionEdits,
  placedSections,
  renameEdits,
  SECTION_PAD,
  withMembership,
} from './sections'
import { SectionLayer } from './section-layer'
import { LiveSections, SectionPaint } from './section-paint'
import { DEFAULT_GAP, directMembers, sectionTidyEdits, type TidyRequest, wrapWidth } from './tidy-section'
import { SettingsDialog } from './settings-dialog'
import { Sidebar } from './sidebar'
import { pendingOf } from './approvals/pending'
import { TopBar } from './top-bar'
import { FocusBar } from './focus-bar'
import { keptText, takenMessage } from './kept-message'
import { KeptAnnouncer, KeptToast, Toast, useNotice } from './toast'
import { useKept } from './use-kept'
import { serverConnection, visibleQueuedThumbs } from './server-status'
import { BrowserNotice } from './browser-notice'
import { ServerStrip } from './server-strip'
import { useServerDown } from './use-server-status'
import { type Tool, Toolbar } from './toolbar'
import { type Device, type DeviceTurn, deviceOf, deviceSize, deviceSpec, effectiveTurn } from '../lib/device-frame'
import type { PageManifest, PageSummary } from './types'
import { useBoardEditing } from './use-board-editing'
import { useStableCallback } from './use-stable-callback'
import { useBoardLayout } from './use-board-layout'
import { useFrameEscape } from './use-frame-escape'
import { useMounts } from './use-mounts'
import {
  findBoardPage,
  linkProblem,
  type PlayMode,
  playHref,
  usePlayLinks,
} from './use-play-links'
import { type CommandHandlers, useShortcuts } from './use-shortcuts'
import { useCulling } from './use-culling'
import { useViewport } from './use-viewport'
import { thumbPrompt } from './thumb-model'
import { useThumbs } from './use-thumbs'
import { ViewControls } from './view-controls'
import { readMinimap, writeMinimap, readSidebar, writeSidebar} from './view-storage'
import {
  closeNarrowDrawers,
  drawersAfterReveal,
  hasOpenNarrowDrawer,
  isNarrowLayout,
  type LayoutMode,
  openNarrowRightDrawer,
  PHONE_MAX_WIDTH,
  type RightDrawerTab,
  TABLET_MAX_WIDTH,
  toggleNarrowRightDrawer,
  toggleNarrowSidebar,
  toolPlacementFor,
  useLayoutMode,
} from './use-layout-mode'

const VIEWPORT_STYLE = { backgroundColor: 'var(--canvas)' } as const

const GRID_LAYER_STYLE = {
  backgroundImage:
    'radial-gradient(circle, color-mix(in srgb, var(--border-strong) calc(var(--grid-alpha, 0) * 1%), transparent) 1px, transparent 1.5px)',
  backgroundSize: 'var(--grid-size, 24px) var(--grid-size, 24px)',
  backgroundPosition: 'var(--grid-x, 0) var(--grid-y, 0)',
} as const


const boardOf = (target: EventTarget) =>
  (target as HTMLElement).closest('[data-board]')?.getAttribute('data-board') ?? null

/** One page's world. Pan and zoom run outside React (`useViewport`); frames follow the committed view only. */
export function PageCanvas({
  manifest,
  sentAt,
  pages,
  focus,
  play = null,
  projectName,
  branchName,
  onCanvasChange,
  onRevision,
}: {
  manifest: PageManifest
  /** `performance.now()` when the request that returned `manifest` was sent. */
  sentAt: number
  pages: PageSummary[]
  focus: string | null
  /** Runs when `canvas.json` or a board file changed on the server; the parent fetches the manifest again. Must be stable. */
  onCanvasChange?: () => void
  /** Runs with the revision a new events connection sends; the parent fetches the manifest again and returns true when it was of another one. Must be stable. */
  onRevision?: (revision: string) => boolean
  /** From `?play=`: start with `focus` playing on the canvas or full screen. */
  play?: PlayMode | null
  projectName?: string | undefined
  branchName?: string | undefined
}) {
  const layout = useMemo(() => buildPageLayout(manifest), [manifest])
  const edit = useBoardLayout(manifest.id, layout.boards, manifest.sections, sentAt)
  const boards = edit.boards
  const order = useMemo(() => readingOrder(boards), [boards])
  const onPage = useMemo(() => new Set(boards.map((board) => board.name)), [boards])
  const [selection, dispatch] = useReducer(
    reduceSelection,
    initialBoardSelection(focus, play, onPage),
    (initial: Selection) => initial,
  )
  const [fullPlay, setFullPlay] = useState<string | null>(
    play === 'full' && focus && onPage.has(focus) ? focus : null,
  )
  const [playStart, setPlayStart] = useState<{ view: CommentView; commentId: string } | null>(null)
  const [notice, setNotice] = useNotice()
  const showRecovery = useCallback((message: string) => setNotice(message, 'info'), [setNotice])
  const router = useRouter()
  const layoutMode = useLayoutMode()
  const narrow = isNarrowLayout(layoutMode)
  const [tool, setTool] = useState<Tool>(() =>
    typeof window !== 'undefined' && window.innerWidth <= PHONE_MAX_WIDTH ? 'hand' : 'move',
  )
  const [hovered, setHovered] = useState<string | null>(null)
  const [pick, setPick] = useState<PickedElement | null>(null)
  const empty = manifest.boards.length === 0
  const emptyNow = useRef(empty)
  emptyNow.current = empty
  // An empty page has the prompt box in the middle, so its inspector starts closed. The first board brings back the state of before.
  const [emptyRightOpen, setEmptyRightOpen] = useState(false)
  const [filledRightOpen, setFilledRightOpen] = useState(
    () => !(typeof window !== 'undefined' && window.innerWidth <= TABLET_MAX_WIDTH),
  )
  const rightOpen = empty ? emptyRightOpen : filledRightOpen
  const setRightOpen = useCallback(
    (next: SetStateAction<boolean>) =>
      emptyNow.current ? setEmptyRightOpen(next) : setFilledRightOpen(next),
    [],
  )
  const [rightTab, setRightTab] = useState<RightDrawerTab>('inspector')
  const [activeComment, setActiveComment] = useState<string | null>(null)
  const [foundComment, setFoundComment] = useState<FoundAt | null>(null)
  const [minimap, setMinimap] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth <= TABLET_MAX_WIDTH ? false : readMinimap(),
  )
  const [sidebarShown, setSidebarShown] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth <= TABLET_MAX_WIDTH ? false : readSidebar(),
  )

  const prevLayoutModeRef = useRef<LayoutMode>(layoutMode)
  useEffect(() => {
    const prev = prevLayoutModeRef.current
    if (prev === layoutMode) return
    prevLayoutModeRef.current = layoutMode
    if (isNarrowLayout(layoutMode) && !isNarrowLayout(prev)) {
      setSidebarShown(false)
      setRightOpen(false)
      setMinimap(false)
    } else if (!isNarrowLayout(layoutMode) && isNarrowLayout(prev)) {
      setSidebarShown(readSidebar())
      setFilledRightOpen(true)
      setMinimap(readMinimap())
    }
    if (layoutMode === 'phone') {
      setTool((current) => (current === 'move' ? 'hand' : current))
    } else if (prev === 'phone') {
      setTool((current) => (current === 'hand' ? 'move' : current))
    }
  }, [layoutMode])
  const [searchOpen, setSearchOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [hoveredSection, setHoveredSection] = useState<string | null>(null)
  const [liveSections] = useState(() => new LiveSections())
  const [menu, setMenu] = useState<{
    x: number
    y: number
    names: string[]
    wholeSection: string | null
    sidebar: boolean
    canvas: boolean
  } | null>(null)
  const [pagePopover, setPagePopover] = useState<PagePopover | null>(null)
  const [askFocus, setAskFocus] = useState(0)
  const [variantsOpen, setVariantsOpen] = useState(0)
  const [arrangeFor, setArrangeFor] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const mounts = useMounts(boards)
  const marqueeRef = useRef<HTMLDivElement>(null)
  const marqueeBase = useRef<string[]>([])
  const marqueeNames = useRef<string[] | null>(null)
  const latest = useRef({ selection, boards })
  useEffect(() => {
    latest.current = { selection, boards }
  })
  const onMarquee = useCallback((world: Rect | null, additive: boolean, start: boolean) => {
    if (!world) {
      marqueeNames.current = null
      return
    }
    if (start) marqueeBase.current = additive ? latest.current.selection.names : []
    const names = [...marqueeBase.current, ...boardsInRect(world, latest.current.boards)]
    const last = marqueeNames.current
    if (last && last.length === names.length && last.every((name, i) => name === names[i])) return
    marqueeNames.current = names
    dispatch({ type: 'set', names })
  }, [])
  const onTap = useCallback((name: string | null, double: boolean, additive: boolean) => {
    if (name === null) return additive ? undefined : dispatch({ type: 'select', name: null })
    if (double) return dispatch({ type: 'interact', name })
    dispatch(additive ? { type: 'toggle', name } : { type: 'select', name })
  }, [])
  const deviceScrollRef = useRef<DeviceScrollTarget | null>(null)
  const [fullPageBoard, setFullPageBoard] = useState<string | null>(null)
  const [deviceHint, setDeviceHint] = useState<'desktop' | 'touch' | null>(null)
  const [convertCandidates, setConvertCandidates] = useState<ConvertCandidate[]>([])
  const [convertProjectSummary, setConvertProjectSummary] = useState<ConvertProjectSummary | null>(null)
  const [resizingAll, setResizingAll] = useState(false)
  const [resizeAllError, setResizeAllError] = useState<string | null>(null)
  const [resizeAllHistory, setResizeAllHistory] = useState<{
    message: string
    label: string
    before: PageEditBatchItem[]
    after: PageEditBatchItem[]
    mode: 'undo' | 'redo'
  } | null>(null)
  const [, setContentWidthRev] = useState(0)
  const { loaded: sessionsLoaded, sessionId, sessions, pick: pickSession } = useSession()
  const convertProjectKey = manifest.projectKey ?? 'local'
  useEffect(() => {
    if (hasSeenConvertPrompt(convertProjectKey)) return
    const found = findTallDeviceBoards(manifest.boards)
    if (found.length > 0) setConvertCandidates(found)
  }, [convertProjectKey, manifest.boards])
  useEffect(() => {
    if (convertCandidates.length === 0) {
      setConvertProjectSummary(null)
      setResizeAllError(null)
      return
    }
    let cancelled = false
    fetch(localUrl('/canvas/resize-all'), { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<ConvertProjectSummary>) : null))
      .then((data) => {
        if (!cancelled && data) setConvertProjectSummary(data)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [convertCandidates.length])
  const dismissConvert = useCallback(() => {
    markConvertPromptSeen(convertProjectKey)
    setResizeAllError(null)
    setConvertCandidates([])
  }, [convertProjectKey])
  const {
    camera,
    view,
    viewportRef,
    worldRef,
    handlers,
    actions: cameraActions,
    setSpace,
  } = useViewport({
    layout,
    pageId: manifest.id,
    focus,
    phone: layoutMode === 'phone',
    hand: tool === 'hand',
    marquee: tool === 'move',
    marqueeRef,
    deviceScrollRef,
    onCommit: mounts.update,
    onTap,
    onMarquee,
  })
  useCulling(camera, boards)
  const comments = useComments(manifest.id)
  const reloads = useBoardReloads()
  const liveEditing = useEditing()
  const liveActivity = useActivity()
  const { markUpdated: markBoardUpdated, clearUpdated: clearBoardUpdated } = liveEditing
  useBoardStorage()
  const numbers = useMemo(() => numberComments(comments.comments), [comments.comments])
  const commenting = tool === 'comment'
  const approvals = useApprovals(manifest.id)
  const { reload: reloadBoard, reloadAll: reloadAllBoards } = reloads
  const { refetch: refetchApprovals } = approvals
  // A changed board may gain or lose its handlers and links, so its Play chip is read again, and
  // an approval of it may no longer hold. The manifest carries the render hash of each board and of
  // every board that imports it, and the thumbnail URL is keyed on that hash.
  const onBoardChange = useCallback(
    (name: string) => {
      reloadBoard(name)
      markBoardUpdated(name)
      void refetchApprovals()
      onCanvasChange?.()
    },
    [reloadBoard, markBoardUpdated, refetchApprovals, onCanvasChange],
  )
  const onSharedChange = useCallback(() => {
    reloadAllBoards()
    void refetchApprovals()
    onCanvasChange?.()
  }, [reloadAllBoards, refetchApprovals, onCanvasChange])
  const onConnectionRevision = useCallback(
    (revision: string) => {
      if (onRevision?.(revision)) reloadAllBoards()
    },
    [onRevision, reloadAllBoards],
  )
  const thumbs = useThumbs()
  const serverDown = useServerDown()
  const copyThumbError = useCallback(
    (name: string, reason: string) => {
      const prompt = thumbPrompt({
        board: name,
        reason,
        origin: window.location.origin,
        page: manifest.id,
      })
      copyPlainText(prompt)
        .then(() => setNotice(`Copied the prompt for ${name}`, 'info'))
        .catch((failure: unknown) =>
          setNotice(String((failure as Error)?.message ?? failure), 'error'),
        )
    },
    [manifest.id, setNotice],
  )
  const titleOf = useStableCallback((name: string) => boards.find((board) => board.name === name)?.title || name)
  const kept = useKept({
    page: manifest.id,
    titleOf,
    settled: edit.settled,
    hidden: serverDown || edit.error !== null || notice !== null,
  })
  const { refetch: refetchEditing } = liveEditing
  const onEventsOpen = useCallback(() => {
    thumbs.onOpen()
    refetchEditing()
  }, [thumbs.onOpen, refetchEditing])
  useEvents({
    onKept: kept.onKept,
    onReleased: kept.onReleased,
    onBoard: onBoardChange,
    onShared: onSharedChange,
    onComments: comments.refetch,
    onApprovals: refetchApprovals,
    onThumb: thumbs.onThumb,
    onEditing: liveEditing.onEditing,
    onActivity: liveActivity.onActivity,
    onOpen: onEventsOpen,
    onRevision: onConnectionRevision,
    ...(onCanvasChange ? { onCanvas: onCanvasChange } : {}),
  })
  useCommentMode(commenting, camera, setPick)
  useFrameEscape(() => {
    if (fullPlay) return
    dispatch({ type: 'escape' })
    setPick(null)
    setTool((current) => (current === 'comment' ? 'move' : current))
    camera.focusViewport()
  })

  const openRightDrawer = useCallback(
    (tab: RightDrawerTab) => {
      if (narrow) {
        const next = openNarrowRightDrawer({ sidebarShown, rightOpen, rightTab }, tab)
        setSidebarShown(next.sidebarShown)
        setRightOpen(next.rightOpen)
        setRightTab(next.rightTab)
        return
      }
      setRightOpen(true)
      setRightTab(tab)
    },
    [narrow, sidebarShown, rightOpen, rightTab],
  )
  const changeTool = useCallback(
    (next: Tool) => {
      setTool(next)
      setPick(null)
      if (next === 'comment') openRightDrawer('comments')
    },
    [openRightDrawer],
  )
  const openThread = useCallback(
    (id: string) => {
      setActiveComment(id)
      openRightDrawer('comments')
      const comment = comments.comments.find((candidate) => candidate.id === id)
      if (!comment) return
      const frame = boards.find((board) => board.name === comment.board)
      if (!frame || !deviceBodyOf(frame.device, frame.width, frame.height, frame.turn)) return
      const iframe = document.querySelector<HTMLIFrameElement>(
        `[data-board="${CSS.escape(frame.name)}"] iframe`,
      )
      postToFrame(iframe?.contentWindow, {
        type: 'scroll-to',
        rect: comment.rect,
        scroll: comment.view ? { x: comment.view.scrollX, y: comment.view.scrollY } : undefined,
      })
    },
    [openRightDrawer, comments.comments, boards],
  )
  const onFullPage = useCallback((name: string, open: boolean) => {
    setFullPageBoard(open ? name : null)
  }, [])
  const onJumpComment = useCallback((name: string, targetY: number) => {
    const iframe = document.querySelector<HTMLIFrameElement>(
      `[data-board="${CSS.escape(name)}"] iframe`,
    )
    postToFrame(iframe?.contentWindow, {
      type: 'scroll-to',
      scroll: { x: 0, y: Math.max(0, targetY - 120) },
    })
  }, [])
  const commentPinYsByBoard = useMemo(() => {
    const map = new Map<string, number[]>()
    for (const comment of comments.comments) {
      if (comment.status === 'resolved') continue
      const frame = boards.find((board) => board.name === comment.board)
      if (!frame) continue
      const rect = placedRect(frame, comment)
      let list = map.get(comment.board)
      if (!list) {
        list = []
        map.set(comment.board, list)
      }
      list.push(rect.y)
    }
    return map
  }, [comments.comments, boards])
  // Receive scroll-state messages from frames without calling setState in PageCanvas.
  useEffect(() => {
    const onScrollMessage = (event: MessageEvent) => {
      if (!fromFrame(event)) return
      const data = event.data as {
        type?: unknown
        board?: unknown
        details?: { top?: unknown; length?: unknown; screen?: unknown; contentWidth?: unknown }
      } | null
      if (data?.type !== 'scroll-state' || typeof data.board !== 'string' || !data.details) return
      const { top, length, screen, contentWidth } = data.details
      if (
        typeof top !== 'number' ||
        typeof length !== 'number' ||
        typeof screen !== 'number'
      ) {
        return
      }
      const board = latest.current.boards.find((candidate) => candidate.name === data.board)
      if (!board) return
      setDeviceScroll(board.name, board.hash, { top, length, screen })
      if (!deviceBodyOf(board.device, board.width, board.height, board.turn)) return
      if (typeof contentWidth === 'number' && setDeviceContentWidth(board.name, board.hash, contentWidth)) {
        setContentWidthRev((rev) => rev + 1)
      }
      const isLong = hasDeviceScroll({ top, length, screen })
      if (deviceScrollRef.current && deviceScrollRef.current.board === board.name) {
        deviceScrollRef.current.isLong = isLong
        if (isLong && !deviceScrollRef.current.commenting && !deviceScrollRef.current.fullPage) {
          const isPhone = window.innerWidth <= PHONE_MAX_WIDTH
          const key = isPhone ? TOUCH_HINT_KEY : SCROLL_HINT_KEY
          if (!hasSeenHint(key)) {
            markHintSeen(key)
            setDeviceHint(isPhone ? 'touch' : 'desktop')
          }
        }
      }
    }
    window.addEventListener('message', onScrollMessage)
    return () => window.removeEventListener('message', onScrollMessage)
  }, [])

  const select = useCallback((name: string) => dispatch({ type: 'select', name }), [])
  const selectBoards = useCallback(
    (names: string[], additive = false) => dispatch({ type: additive ? 'add' : 'set', names }),
    [],
  )
  const clickFrame = useCallback(
    (name: string, additive: boolean) =>
      dispatch(additive ? { type: 'toggle', name } : { type: 'select', name }),
    [],
  )
  const moving = tool === 'move'
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const guidesRef = useRef<SnapGuidesHandle>(null)
  const controlsRef = useRef<HTMLDivElement>(null)
  const showGuides = useCallback((guides: Guide[]) => guidesRef.current?.set(guides), [])
  // The sections as they were when a drag started: read through a ref so the callback is stable.
  const dragState = useRef({ boards: edit.boards, sections: edit.sections })
  useEffect(() => {
    dragState.current = { boards: edit.boards, sections: edit.sections }
  })
  const dropAreas = useCallback(
    () => placedSections(dragState.current.sections, dragState.current.boards),
    [],
  )
  const { placedLayout, selectedRect, frameEdit, actions, nudges } = useBoardEditing({
    camera,
    cameraActions,
    edit,
    selection,
    moving,
    phone: layoutMode === 'phone',
    onSelect: select,
    dropAreas,
    onTarget: setDropTarget,
    onGuides: showGuides,
  })
  const focusBoard = useCallback(
    (name: string) => {
      dispatch({ type: 'select', name })
      actions.focusBoard(name)
    },
    [actions],
  )
  const { sections, sectionOf, editSections } = edit
  const confirmConvert = useCallback(() => {
    if (convertCandidates.length === 0) return
    markConvertPromptSeen(convertProjectKey)
    const byId = new Map(latestEdit.current.boards.map((board) => [board.name, board]))
    const { before, after } = buildConvertEdits(convertCandidates, byId)
    const label =
      convertCandidates.length === 1
        ? 'resize 1 tall board'
        : `resize ${convertCandidates.length} tall boards`
    editSections(label, before, after)
    setResizeAllError(null)
    setConvertCandidates([])
  }, [convertCandidates, convertProjectKey, editSections])
  const resizeAllPages = useCallback(async () => {
    if (resizingAll) return
    setResizingAll(true)
    setResizeAllError(null)
    try {
      const response = await fetch(localUrl('/canvas/resize-all'), {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
      })
      const raw = (await response.json().catch(() => null)) as
        | ResizeAllResult
        | { error?: string }
        | null
      if (!response.ok || !raw || !('resizedBoards' in raw)) {
        const message = raw && 'error' in raw ? raw.error : undefined
        setResizeAllError(
          typeof message === 'string'
            ? message
            : `Could not resize all pages (HTTP ${response.status})`,
        )
        return
      }
      const data: ResizeAllResult = raw
      markConvertPromptSeen(convertProjectKey)
      setConvertCandidates([])
      const boardsWord = data.resizedBoards === 1 ? 'board' : 'boards'
      const pagesWord = data.resizedPages === 1 ? 'page' : 'pages'
      const arrangedWord = data.arrangedPages === 1 ? 'page' : 'pages'
      const label =
        data.resizedBoards > 0
          ? `resize ${data.resizedBoards} ${boardsWord} across ${data.resizedPages} ${pagesWord}`
          : 'arrange all pages'
      const parts: string[] = []
      if (data.resizedBoards > 0) {
        parts.push(`Resized ${data.resizedBoards} ${boardsWord} across ${data.resizedPages} ${pagesWord}`)
      } else {
        parts.push('No tall boards needed resizing')
      }
      if (data.arrangedPages > 0) {
        parts.push(`arranged ${data.arrangedPages} ${arrangedWord}`)
      }
      const message = parts.join(' and ')
      if (data.before.length > 0) {
        setResizeAllHistory({
          message,
          label,
          before: data.before,
          after: data.after,
          mode: 'undo',
        })
      } else {
        setResizeAllHistory(null)
      }
      setNotice(message, 'info', undefined, data.before.length > 0)
      router.refresh()
    } catch (failure) {
      setResizeAllError(String((failure as Error)?.message ?? failure))
    } finally {
      setResizingAll(false)
    }
  }, [convertProjectKey, resizingAll, router, setNotice])
  const toggleResizeAllHistory = useCallback(async () => {
    if (!resizeAllHistory) return
    const direction = resizeAllHistory.mode
    const edits = direction === 'undo' ? resizeAllHistory.before : resizeAllHistory.after
    try {
      const response = await fetch(localUrl('/canvas/resize-all'), {
        method: 'PATCH',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pages: edits }),
      })
      if (!response.ok) {
        const detail = (await response.json().catch(() => null)) as { error?: string } | null
        setNotice(detail?.error ?? `Could not ${direction} resize all`, 'error')
        return
      }
      const message = `${direction === 'undo' ? 'Undid' : 'Redid'} ${resizeAllHistory.label}`
      setResizeAllHistory({
        ...resizeAllHistory,
        message,
        mode: direction === 'undo' ? 'redo' : 'undo',
      })
      setNotice(message, 'info', undefined, true)
      router.refresh()
    } catch (failure) {
      setNotice(String((failure as Error)?.message ?? failure), 'error')
    }
  }, [resizeAllHistory, router, setNotice])
  const placedSectionList = useMemo(
    () => placedSections(sections, boards),
    [sections, boards],
  )
  const groups = useMemo(
    () => clusterGroups(manifest.boards, sectionOf, sections),
    [manifest.boards, sectionOf, sections],
  )
  const named = useMemo(() => {
    const bounds = placedSectionList.map((placed) => placed.bounds)
    const sectionBounds = new Map(placedSectionList.map((placed) => [placed.section.id, placed.bounds]))
    const rooms = nameRooms(boards, bounds)
    return { rooms, ...placeClusters(groups, boards, rooms, sectionBounds) }
  }, [boards, groups, placedSectionList])
  const placedRef = useRef(placedSectionList)
  useEffect(() => {
    placedRef.current = placedSectionList
  })
  const toggleSidebar = useCallback(() => {
    if (narrow) {
      const next = toggleNarrowSidebar({ sidebarShown, rightOpen, rightTab })
      setSidebarShown(next.sidebarShown)
      setRightOpen(next.rightOpen)
      setRightTab(next.rightTab)
      return
    }
    setSidebarShown((shown) => {
      writeSidebar(!shown)
      return !shown
    })
  }, [narrow, sidebarShown, rightOpen, rightTab])
  const latestEdit = useRef({ boards, sections })
  useEffect(() => {
    latestEdit.current = { boards, sections }
  })
  const createSection = useCallback(
    (names: string[], nested = true) => {
      if (names.length === 0) return
      const current = latestEdit.current
      const { section, before, after } = createSectionEdits(
        names,
        current.boards,
        current.sections,
        nested,
      )
      editSections('new section', before, after)
      setRenaming(section.id)
    },
    [editSections],
  )
  const startRename = useCallback((id: string) => {
    if (!serverConnection.isDown()) setRenaming(id)
  }, [])
  const renameSection = useCallback(
    (id: string, title: string | null) => {
      setRenaming(null)
      camera.focusViewport()
      const section = latestEdit.current.sections.find((candidate) => candidate.id === id)
      const next = title?.trim()
      if (!section || !next || next === section.title) return
      const { before, after } = renameEdits(section, next)
      editSections(`rename of ${section.title}`, before, after)
    },
    [camera, editSections],
  )
  const deleteSection = useCallback(
    (id: string) => {
      const current = latestEdit.current
      const section = current.sections.find((candidate) => candidate.id === id)
      if (!section) return
      const { before, after } = deleteSectionEdits(section, current.boards, current.sections)
      editSections(`delete of ${section.title}`, before, after)
    },
    [editSections],
  )
  const detachSection = useCallback(
    (id: string) => {
      const current = latestEdit.current
      const section = current.sections.find((candidate) => candidate.id === id)
      if (!section) return
      const edits = detachSectionEdits(section, current.sections)
      if (!edits) return
      editSections(`remove ${section.title} from section`, edits.before, edits.after)
    },
    [editSections],
  )
  const colorSection = useCallback(
    (id: string, color: 'gray' | 'blue' | 'green' | 'amber' | 'purple' | 'red' | null) => {
      const section = latestEdit.current.sections.find((candidate) => candidate.id === id)
      if (!section || (section.color ?? null) === color) return
      const { before, after } = colorEdits(section, color)
      editSections(`color of ${section.title}`, before, after)
    },
    [editSections],
  )
  const [selectedSection, setSelectedSection] = useState<string | null>(null)
  const resizeSection = useCallback(
    (id: string, rect: Rect) => {
      const section = latestEdit.current.sections.find((candidate) => candidate.id === id)
      if (!section) return
      if (section.layout?.mode === 'wrap') {
        const members = directMembers(id, latestEdit.current.boards)
        const widest = Math.max(0, ...members.map((member) => member.width))
        const width = Math.max(rect.width, widest + SECTION_PAD * 2)
        const edits = sectionTidyEdits(section, latestEdit.current.boards, {
          mode: 'wrap',
          gap: section.layout.gap ?? DEFAULT_GAP,
          width: width - SECTION_PAD * 2,
          area: { ...rect, width },
        })
        if (edits) editSections(`resize of ${section.title}`, edits.before, edits.after)
        return
      }
      const { before, after } = resizeSectionEdits(section, rect)
      editSections(`resize of ${section.title}`, before, after)
    },
    [editSections],
  )
  const tidySection = useCallback(
    (id: string, request: TidyRequest) => {
      const current = latestEdit.current
      const section = current.sections.find((candidate) => candidate.id === id)
      if (!section) return
      const placed = placedRef.current.find((item) => item.section.id === id)
      const width =
        request.mode === 'wrap' && request.width === undefined && placed
          ? wrapWidth(placed.bounds, directMembers(id, current.boards))
          : request.width
      const edits = sectionTidyEdits(section, current.boards, {
        ...request,
        ...(width === undefined ? {} : { width }),
        ...(width !== undefined && request.width === undefined && placed
          ? { originX: placed.bounds.x + SECTION_PAD }
          : {}),
      })
      if (edits) editSections(`tidy of ${section.title}`, edits.before, edits.after)
    },
    [editSections],
  )
  const { commit: commitMoves, preview: previewMoves } = edit
  const report = useCallback(
    (outcome: Outcome) => {
      const next = noticeFor(outcome)
      if (next) setNotice(next.message, next.tone)
    },
    [setNotice],
  )
  const lastArrange = useRef<LastArrange | null>(null)
  // Runs when the answer arrives, so it reads the message on screen then and not the one at the click.
  const showArranged = useStableCallback(
    (section: string | null, done: NonNullable<Awaited<ReturnType<typeof edit.arrange>>>) => {
      const { arranged, entry } = done
      if (entry) lastArrange.current = { entry, section }
      // A second arrange that moves nothing keeps the Undo button of the first one on screen.
      else if (notice && answersRepeat(notice, lastArrange.current, edit.history.latest(), section)) {
        return setNotice(notice.message, notice.tone, notice.entry)
      }
      const title = edit.sections.find((candidate) => candidate.id === section)?.title ?? null
      setNotice(arrangeMessage(arranged, title), 'info', entry ?? undefined)
    },
  )
  const { arrange: arrangeBoards } = edit
  const arrange = useCallback(
    (section: string | null) => {
      void arrangeBoards(section).then((done) => done && showArranged(section, done))
    },
    [arrangeBoards, showArranged],
  )
  const arrangePage = useCallback(() => arrange(null), [arrange])
  const moveSection = useCallback(
    (id: string, moves: Move[], label: string) => {
      const [first] = moves
      const stored = first
        ? moveSectionEdits(
            id,
            latestEdit.current.sections,
            first.rect.x - first.before.x,
            first.rect.y - first.before.y,
          )
        : null
      if (!stored) return commitMoves(moves, 'move', label)
      // The boards and the stored areas move together, so one undo puts both back.
      const { before, after } = editsOf(moves)
      previewMoves(null)
      editSections(
        label,
        { ...before, ...stored.before },
        { ...after, ...stored.after },
      )
    },
    [commitMoves, previewMoves, editSections],
  )
  const assignSection = useCallback(
    (names: string[], id: string | null) => {
      const current = latestEdit.current
      const { before, after } = assignEdits(names, current.boards, id)
      const [only] = names
      const title =
        names.length === 1 && only
          ? current.boards.find((board) => board.name === only)?.title || only
          : `${names.length} boards`
      editSections(`section of ${title}`, before, after)
    },
    [editSections],
  )
  const setBoardScroll = useCallback(
    (name: string, scroll: number | null) => {
      const board = latestEdit.current.boards.find((candidate) => candidate.name === name)
      if (!board) return
      const current = board.scroll && board.scroll > 0 ? Math.round(board.scroll) : null
      const next = scroll && scroll > 0 ? Math.round(scroll) : null
      if (current === next) return
      const title = board.title || name
      editSections(
        `open scroll of ${title}`,
        { boards: [{ name, scroll: current }] },
        { boards: [{ name, scroll: next }] },
      )
    },
    [editSections],
  )
  const setBoardDevice = useCallback(
    (name: string, device: Device, turn?: DeviceTurn) => {
      const board = latestEdit.current.boards.find((candidate) => candidate.name === name)
      if (!board) return
      const currentDevice = board.deviceFlag ?? null
      const currentTurn = board.turn ?? null
      const nextTurn = effectiveTurn(device, turn) ?? null
      const nextSize =
        device === 'none'
          ? (board.fileSize ?? { width: board.width, height: board.height })
          : (deviceSize(device, nextTurn) ?? { width: board.width, height: board.height })
      if (
        currentDevice === device &&
        currentTurn === nextTurn &&
        board.width === nextSize.width &&
        board.height === nextSize.height
      ) {
        return
      }
      const title = board.title || name
      editSections(
        `device of ${title}`,
        {
          boards: [
            {
              name,
              device: currentDevice,
              turn: currentTurn,
              width: board.width,
              height: board.height,
            },
          ],
        },
        {
          boards: [
            {
              name,
              device,
              turn: nextTurn,
              width: nextSize.width,
              height: nextSize.height,
            },
          ],
        },
      )
    },
    [editSections],
  )
  const selectGlobal = useCallback(
    (names: string[]) => {
      const known = names.filter((name) => onPage.has(name))
      if (known.length === 0) return
      setFullPlay(null)
      setPlayStart(null)
      dispatch({ type: 'set', names: known })
      actions.focusBoards(known)
    },
    [actions, onPage],
  )
  const showKept = (names: string[]) => {
    selectGlobal(names)
    kept.restart()
  }
  const takeKeptBack = (names: string[], accept: string, heldTitle: (name: string) => string) => {
    void edit.takeBack(names, accept.toLowerCase()).then((done) => {
      if (!done) return
      kept.release(names)
      setNotice(takenMessage(done.taken, accept, heldTitle), 'info', done.entry ?? undefined)
    })
  }
  // The frame takes the keyboard itself once it plays and is ready (see `Frame`).
  const playOnCanvas = useCallback((name: string) => {
    setTool('move')
    setPick(null)
    dispatch({ type: 'interact', name })
  }, [])
  const openFullPlay = useCallback(
    (name: string, start: { view: CommentView; commentId: string } | null = null) => {
      setTool('move')
      setPick(null)
      setPlayStart(start)
      setFullPlay(name)
    },
    [],
  )
  const playBoard = useCallback(
    (name: string, mode: PlayMode) => (mode === 'full' ? openFullPlay(name) : playOnCanvas(name)),
    [openFullPlay, playOnCanvas],
  )
  const [playParam, setPlayParam] = useState(play)
  if (play !== playParam) {
    setPlayParam(play)
    if (play && focus) playBoard(focus, play)
  }
  const playFull = useCallback((name: string) => openFullPlay(name), [openFullPlay])
  const stopPlay = select
  /** Back to the canvas on the board that was playing last, so a walk through a flow ends there. */
  const closeFullPlay = useCallback(() => {
    if (fullPlay) focusBoard(fullPlay)
    setFullPlay(null)
  }, [focusBoard, fullPlay])
  // Bumped whenever what plays changes, so a slow cross-page lookup that Stop or Esc overtook
  // does not move the page afterwards.
  const playRun = useRef(0)
  const selectedSet = useMemo(() => new Set(selection.names), [selection.names])
  const only = selection.names.length === 1 ? (selection.names[0] ?? null) : null
  const playing = fullPlay ?? (selection.interacting ? only : null)
  useEffect(() => {
    playRun.current += 1
    if (playing) return
    const url = new URL(window.location.href)
    if (!url.searchParams.has('play')) return
    url.searchParams.delete('play')
    window.history.replaceState(null, '', url)
  }, [playing])
  const prevFocusRef = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    const isInitial = prevFocusRef.current === undefined
    if (!isInitial && prevFocusRef.current === focus) return
    prevFocusRef.current = focus
    if (!focus) return
    if (!onPage.has(focus)) {
      setNotice(missingBoardNotice(focus))
      return
    }
    if (!isInitial) focusBoard(focus)
  }, [focus, onPage, focusBoard, setNotice])
  const prevOnlyRef = useRef(only)
  useEffect(() => {
    if (prevOnlyRef.current === only) return
    prevOnlyRef.current = only
    const next = clearStaleBoardParam(window.location.href, only)
    if (next) window.history.replaceState(null, '', next)
  }, [only])
  // A link in a played board moves Play to its target: in place on this page, else on its page.
  usePlayLinks((from, target) => {
    const full = fullPlay === from
    if (playing !== from) return
    if (onPage.has(target)) {
      if (full) {
        setPlayStart(null)
        setFullPlay(target)
        return
      }
      playOnCanvas(target)
      actions.focusBoard(target)
      return
    }
    const run = playRun.current
    findBoardPage(target)
      .then((page) => {
        if (run !== playRun.current) return
        if (page) router.push(playHref(page, target, full ? 'full' : 'canvas'))
        else setNotice(linkProblem(target))
      })
      .catch((error: unknown) => run === playRun.current && setNotice(linkProblem(target, error)))
  })

  const selectedBoard = manifest.boards.find((board) => board.name === only)
  const inspectorBoard = useMemo(() => {
    if (!selectedBoard) return undefined
    const { section: _stale, deviceFlag: _staleDevice, turn: _staleTurn, ...rest } = selectedBoard
    const section = sectionOf[selectedBoard.name]
    return { ...rest, ...(section === undefined ? {} : { section }), ...selectedRect }
  }, [sectionOf, selectedBoard, selectedRect])
  /** A section row in the sidebar moves the camera to the box the canvas draws. */
  const focusSection = useCallback(
    (id: string) => {
      const placed = placedSectionList.find((entry) => entry.section.id === id)
      if (placed) cameraActions.focusRect(placed.bounds)
    },
    [cameraActions, placedSectionList],
  )
  const sidebarBoards = useMemo(
    () => withMembership(manifest.boards, sectionOf),
    [manifest.boards, sectionOf],
  )
  const playingOnCanvas = selection.interacting ? only : null
  const [wholePage, setWholePage] = useState(true)
  const nowWhole = pageInView(boards, view, camera.size, wholePage)
  if (nowWhole !== wholePage) setWholePage(nowWhole)
  const minimapShown = minimap ?? !nowWhole
  const toggleMinimap = () => {
    writeMinimap(!minimapShown)
    setMinimap(!minimapShown)
  }

  const commands = useMemo<CommandHandlers>(() => {
    const step = (direction: 1 | -1) => {
      const next = adjacentBoard(order, selection.names.at(-1) ?? null, direction)
      if (next) focusBoard(next)
    }
    const fitSelection = () => {
      if (selection.names.length > 0) actions.focusBoards(selection.names)
    }
    const walk = (run: () => ReturnType<typeof edit.undo>) => {
      if (selection.interacting) return false
      void run().then(report)
    }
    return {
      'fit-page': actions.fit,
      'fit-selection': fitSelection,
      'actual-size': actions.actualSize,
      'zoom-in': () => actions.zoomStep(1),
      'zoom-out': () => actions.zoomStep(-1),
      'next-board': () => step(1),
      'previous-board': () => step(-1),
      interact: () => {
        if (only) dispatch({ type: 'interact' })
      },
      escape: () => {
        if (fullPageBoard) {
          setFullPageBoard(null)
          return
        }
        if (deviceHint) {
          setDeviceHint(null)
        }
        if (commenting) {
          changeTool('move')
          return
        }
        if (narrow && hasOpenNarrowDrawer({ sidebarShown, rightOpen, rightTab })) {
          const closed = closeNarrowDrawers(rightTab)
          setSidebarShown(closed.sidebarShown)
          setRightOpen(closed.rightOpen)
          return
        }
        dispatch({ type: 'escape' })
      },
      search: () => {
        if (searchRef.current) searchRef.current.focus()
        else setSearchOpen(true)
      },
      'global-search': () => setSearchOpen(true),
      'toggle-sidebar': () => toggleSidebar(),
      undo: () => walk(() => edit.undo()),
      redo: () => walk(edit.redo),
      'select-all': () => {
        if (selection.interacting) return false
        dispatch({ type: 'selectAll', names: boards.map((board) => board.name) })
      },
      'create-section': () => {
        if (selection.names.length === 0 || selection.interacting) return false
        createSection(selection.names)
      },
      'arrange-page': () => {
        if (boards.length === 0 || selection.interacting || fullPlay) return false
        arrangePage()
      },
      'tool-move': () => changeTool('move'),
      'tool-hand': () => changeTool('hand'),
      'tool-comment': () => changeTool(commenting ? 'move' : 'comment'),
      ...nudges,
    }
  }, [
    actions,
    arrangePage,
    boards,
    changeTool,
    commenting,
    createSection,
    edit.redo,
    edit.undo,
    focusBoard,
    fullPlay,
    fullPageBoard,
    deviceHint,
    narrow,
    nudges,
    only,
    order,
    rightOpen,
    rightTab,
    selection.interacting,
    selection.names,
    report,
    sidebarShown,
    toggleSidebar,
  ])
  const byName = useMemo(() => new Map(boards.map((board) => [board.name, board])), [boards])
  const revealComment = useReveal({
    camera,
    isLive: (name) =>
      mounts.state.entries[name]?.report?.state === 'ready' && isVisible(mounts.state, name),
    // The drawer of a phone closes in `locate`, so only a tablet keeps clear of it.
    edges: revealEdges(layoutMode === 'phone', layoutMode === 'tablet' ? DRAWER_WIDTH : 0),
    onFound: setFoundComment,
    onMissing: (comment) =>
      setNotice(`${elementLabel(comment)} is not on the board now. This is where the comment was made.`, 'info'),
  })
  const lastLocated = useRef<string | null>(null)
  const locate = (comment: Comment) => {
    setActiveComment(comment.id)
    lastLocated.current = comment.id
    revealComment(comment, null)
    if (comment.prompt) return
    const board = byName.get(comment.board)
    if (!board) {
      const tell = (message: string, tone: 'error' | 'info') => {
        if (lastLocated.current === comment.id) setNotice(message, tone)
      }
      void findBoardPage(comment.board)
        .then((id) => {
          const title = pages.find((page) => page.id === id)?.title ?? id
          tell(id ? `${comment.board} is now on the page "${title}".` : linkProblem(comment.board), 'info')
        })
        .catch((error: unknown) => tell(linkProblem(comment.board, error), 'error'))
      return
    }
    if (only !== comment.board) select(comment.board)
    if (comment.view) {
      openFullPlay(comment.board, { view: comment.view, commentId: comment.id })
      return
    }
    revealComment(comment, board)
    const next = drawersAfterReveal(layoutMode, rightTab)
    if (!next) return
    setSidebarShown(next.sidebarShown)
    setRightOpen(next.rightOpen)
    // The clicked button goes away with the drawer.
    camera.focusViewport()
  }
  // Read through a ref so `commentOnBoard` stays stable while a drag changes `byName`, and the memoized frames do not re-render.
  const latestByName = useRef(byName)
  useEffect(() => {
    latestByName.current = byName
  })
  const commentOnBoard = useCallback((name: string) => {
    const board = latestByName.current.get(name)
    if (board) setPick(boardPick(board))
  }, [])
  const ordered = useMemo(
    () => order.map((name) => byName.get(name)).filter((board) => board !== undefined),
    [byName, order],
  )
  const fullBoard = fullPlay ? byName.get(fullPlay) : undefined
  const playCommands = useMemo<CommandHandlers>(() => ({}), [])
  // Full screen play owns the keyboard: the view handles Esc and C itself. A name with no board on this
  // page shows no view, so the canvas keeps its shortcuts.
  useShortcuts(fullBoard ? playCommands : commands, setSpace)

  // A section is selected while exactly its boards are: any other selection puts it away.
  const sectionSelected = useMemo(() => {
    const placed = placedSectionList.find((item) => item.section.id === selectedSection)
    if (!placed) return null
    const names = new Set(selection.names)
    return placed.members.length === names.size && placed.members.every((name) => names.has(name))
      ? placed.section.id
      : null
  }, [placedSectionList, selectedSection, selection.names])
  const activeSection = sectionSelected
    ? sections.find((candidate) => candidate.id === sectionSelected)
    : undefined
  // From the manifest, so a drag does not change the scope.
  const titles = useMemo(
    () => new Map(manifest.boards.map((board) => [board.name, board.title])),
    [manifest.boards],
  )
  /** What the composer at the bottom of the right sidebar sends about. */
  const composerScope = useMemo(
    () =>
      composerScopeFor({
        pageTitle: manifest.title,
        selectedNames: selection.names,
        titleOf: (name) => titles.get(name) || name,
        board: selectedBoard,
        section: activeSection,
      }),
    [manifest.title, selection.names, titles, selectedBoard, activeSection],
  )
  const clearScope = useCallback(() => {
    dispatch({ type: 'select', name: null })
    setSelectedSection(null)
  }, [])
  const scopeOf = (comment: Comment) =>
    comment.prompt &&
    promptNames(comment.prompt, {
      page: manifest.title,
      board: (name) => titles.get(name),
      section: (id) => sections.find((section) => section.id === id)?.title,
    })
  // From the manifest, so the list stays the same while a drag moves the boards.
  const boardNames = useMemo(() => manifest.boards.map((board) => board.name), [manifest.boards])
  const pending = useMemo(
    () => pendingOf(boardNames, approvals.stateOf),
    [boardNames, approvals.stateOf],
  )
  const approveBoards = useCallback(
    async ({ boards: names, sessionId }: { boards: string[]; sessionId: string }) => {
      await approvals.approveMany({ boards: names, sessionId, note: '' })
      setNotice(`Sent ${names.length} ${names.length === 1 ? 'board' : 'boards'} to the agent`, 'info')
    },
    [approvals, setNotice],
  )
  /** Approve and build on a comment: one approval with a note, then the comment is resolved. */
  const approveAndBuild = useCallback(
    async (comment: Comment) => {
      if (!comment.sessionId) return
      const boards = comment.prompt ? (comment.prompt.boards ?? []) : [comment.board]
      const { sessionId } = comment
      const note = buildNote(comment)
      try {
        if (boards.length === 1 && boards[0]) await approvals.approve({ board: boards[0], sessionId, note })
        else await approvals.approveMany({ boards, sessionId, note })
      } catch (failure) {
        setNotice(String((failure as Error)?.message ?? failure), 'error')
        throw failure
      }
      await comments.resolve(comment.id)
      setNotice(`Sent ${boards.join(', ')} to the agent to build`, 'info')
    },
    [approvals, comments, setNotice],
  )

  const openSectionMenu = (id: string, point: { x: number; y: number }, sidebar: boolean) => {
    const placed = placedSectionList.find((item) => item.section.id === id)
    if (!placed) return
    selectBoards(placed.members)
    setSelectedSection(placed.section.id)
    setMenu({ ...point, names: placed.members, wholeSection: placed.section.id, sidebar, canvas: false })
  }
  const openFrameMenu = (name: string, point: { x: number; y: number }, sidebar: boolean) => {
    const kept = selection.names.includes(name)
    if (!kept) dispatch({ type: 'select', name })
    setMenu({
      ...point,
      names: kept ? selection.names : [name],
      wholeSection: kept ? sectionSelected : null,
      sidebar,
      canvas: false,
    })
  }
  const onContextMenu = (event: React.MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    const point = { x: event.clientX, y: event.clientY }
    const label = target.closest<HTMLElement>('[data-section-label]')
    const sectionId = label?.getAttribute('data-section-id') ?? null
    if (sectionId && placedSectionList.some((item) => item.section.id === sectionId)) {
      event.preventDefault()
      openSectionMenu(sectionId, point, false)
      return
    }
    const name = boardOf(target)
    if (name) {
      event.preventDefault()
      openFrameMenu(name, point, false)
      return
    }
    const onWorld = target === event.currentTarget || target.closest('[data-world]') !== null
    if (!onWorld || target.closest('button, a, input, textarea, select')) return
    event.preventDefault()
    setMenu({ ...point, names: [], wholeSection: null, sidebar: false, canvas: true })
  }
  const variantOf = useMemo(
    () => new Map(manifest.boards.map((board) => [board.name, board.variantOf])),
    [manifest.boards],
  )
  const sourceName =
    menu && !menu.canvas && menu.wholeSection === null && menu.names.length === 1 ? (menu.names[0] ?? null) : null
  const source = useBoardSource(menu, sourceName, setNotice)
  const sourceLoading = sourceName !== null && source === null
  const approvalStateOf = useCallback(
    (name: string) => {
      const own = approvals.stateOf(name)
      if (own !== undefined) return own
      const target = boards.find((board) => board.name === name)
      if (!target) return undefined
      const source = sourceBoardOf(target)
      return source !== name ? approvals.stateOf(source) : undefined
    },
    [approvals, boards],
  )
  const addSiblingDevice = useCallback(
    (originName: string, device: Device, turn: DeviceTurn | undefined) => {
      if (device === 'none') return
      fetch(localUrl('/canvas/devices'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ page: manifest.id, board: originName, device, turn: turn ?? null }),
      })
        .then(async (response) => {
          if (!response.ok) {
            const body = (await response.json().catch(() => null)) as { error?: string } | null
            throw new Error(body?.error ?? `HTTP ${response.status}`)
          }
          const spec = deviceSpec(device)
          setNotice(`Added ${spec?.label.toLowerCase() ?? device}`, 'info')
          router.refresh()
        })
        .catch((failure: unknown) => setNotice(String((failure as Error)?.message ?? failure), 'error'))
    },
    [manifest.id, router, setNotice],
  )
  const removeSiblingDevice = useCallback(
    (targetName: string) => {
      const target = boards.find((board) => board.name === targetName)
      const label = target
        ? (deviceSpec(deviceOf(target.deviceFlag, target.width, target.height))?.label.toLowerCase() ??
          target.title)
        : targetName
      fetch(localUrl('/canvas/devices'), {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ page: manifest.id, board: targetName }),
      })
        .then(async (response) => {
          if (!response.ok) {
            const body = (await response.json().catch(() => null)) as { error?: string } | null
            throw new Error(body?.error ?? `HTTP ${response.status}`)
          }
          setNotice(`Removed the ${label}`, 'info')
          router.refresh()
        })
        .catch((failure: unknown) => setNotice(String((failure as Error)?.message ?? failure), 'error'))
    },
    [boards, manifest.id, router, setNotice],
  )
  const askAgentFixWidth = useCallback(
    (name: string, contentWidth: number, deviceLabel: string) => {
      if (!sessionId) {
        setNotice('Connect your coding agent to ask for a fix', 'error')
        return
      }
      const board = boards.find((candidate) => candidate.name === name)
      const source = board ? sourceBoardOf(board) : name
      sendAsk({
        sessionId,
        page: manifest.id,
        board: source,
        scope: 'board',
        prompt: `This board stays ${contentWidth} px wide, so it does not fill the ${deviceLabel.toLowerCase()}. Update its layout so it fills the wider device cleanly.`,
      })
        .then(() => setNotice('Asked the agent to fix the width', 'info'))
        .catch((failure: unknown) => setNotice(String((failure as Error)?.message ?? failure), 'error'))
    },
    [boards, manifest.id, sessionId, setNotice],
  )
  const siblingLinks = useMemo(() => siblingLinkSegments(boards), [boards])
  const menuItems = useCallback(
    (connected: boolean) => {
      if (menu?.canvas) return canvasMenuGroups({ connected, sidebarShown, hasBoards: boards.length > 0 })
      if (!menu) return []
      let deviceCopy: Parameters<typeof menuGroups>[0]['deviceCopy'] = null
      if (!menu.wholeSection && menu.names.length === 1 && menu.names[0]) {
        const board = boards.find((candidate) => candidate.name === menu.names[0])
        if (board) {
          const device = deviceOf(board.deviceFlag, board.width, board.height)
          if (device !== 'none') {
            const scrollState = getDeviceScroll(board.name, board.hash)
            const full = fullPageCopyState(scrollState?.length, board.height)
            deviceCopy = {
              deviceNote: deviceCopyNote(device),
              screenSize: `${board.width} × ${board.height}`,
              fullPage:
                full.kind === 'allowed'
                  ? { kind: 'allowed', screens: full.screens }
                  : full.kind === 'too-long'
                    ? { kind: 'too-long', screens: full.screens, max: full.max }
                    : { kind: 'short' },
            }
          }
        }
      }
      return menuGroups({
        names: menu.names,
        boards: boards.map((board) => ({
          name: board.name,
          section: board.section,
          interactive: board.interactive,
          variantOf: variantOf.get(board.name),
        })),
        sections,
        connected,
        wholeSection: menu.wholeSection,
        sidebar: menu.sidebar,
        sourceLoading,
        deviceCopy,
      })
    },
    [menu, boards, variantOf, sections, sidebarShown, sourceLoading],
  )
  // A composer mounts with the current signal value, so a bump for one that is not on screen yet has to run after the render that mounts it.
  const showComposer = (bump: () => void) => {
    if (empty && !rightOpen) return bump()
    const mounted = rightOpen && rightTab === 'inspector'
    openRightDrawer('inspector')
    if (mounted) bump()
    else window.setTimeout(bump, 0)
  }

  const runMenuItem = (id: MenuItemId, sessionId: string | null) => {
    if (!menu) return
    const { names, wholeSection, x, y } = menu
    const [first] = names
    const direct = wholeSection
      ? names.filter((name) => boards.find((board) => board.name === name)?.section === wholeSection)
      : names
    setMenu(null)
    const fail = (failure: unknown) => setNotice(String((failure as Error)?.message ?? failure), 'error')
    const copyText = (text: string, done: string) =>
      copyPlainText(text)
        .then(() => setNotice(done, 'info'))
        .catch(fail)
    // A browser that cannot copy an image gets the PNG as a download, so the frame is not lost.
    const exportBoardImage = (name: string, mode: ImageCopyMode, saveOnly: boolean) => {
      const suffix = mode === 'screen' ? '-screen' : mode === 'full' ? '-full' : ''
      const fileName = `${name}${suffix}.png`
      return fetchBoard(name, 'image', undefined, { mode })
        .then((response) => response.blob())
        .then((blob) => {
          if (saveOnly) {
            downloadBlob(blob, fileName)
            return 'downloaded' as const
          }
          return copyImage(blob, fileName)
        })
        .then((result) =>
          setNotice(
            result === 'copied'
              ? mode === 'screen'
                ? `Copied ${name} screen as PNG`
                : mode === 'full'
                  ? `Copied ${name} full page as PNG`
                  : `Copied ${name} as image`
              : `Saved ${fileName}`,
            'info',
          ),
        )
        .catch(fail)
    }
    const copyAsHtml = (name: string) => {
      if (source && 'text' in source) void copyText(source.text, `Copied ${name} as HTML`)
      else if (source) setNotice(source.reason, 'error')
    }
    if (id === 'copy-page-name') copyText(manifest.title, 'Copied the page name')
    else if (id === 'copy-page-link') {
      copyText(`${window.location.origin}/p/${encodeURIComponent(manifest.id)}`, 'Copied the page link')
    } else if (id === 'select-all') dispatch({ type: 'selectAll', names: boards.map((board) => board.name) })
    else if (id === 'zoom-fit') actions.fit()
    else if (id === 'zoom-100') actions.actualSize()
    else if (id === 'toggle-sidebar') toggleSidebar()
    else if (id === 'rename-page') setPagePopover({ kind: 'rename', x, y })
    else if (id === 'change-icon') setPagePopover({ kind: 'icon', x, y })
    else if (id === 'ask-agent') showComposer(() => setAskFocus((count) => count + 1))
    else if (id === 'arrange-page') arrangePage()
    else if (id === 'arrange' && wholeSection) arrange(wholeSection)
    else if (id === 'arrange-as' && wholeSection) setArrangeFor(wholeSection)
    else if (id === 'reorganize' && wholeSection && sessionId) {
      sendAsk({
        sessionId,
        page: manifest.id,
        prompt: `Reorganize the boards of this section: state the structure in canvas.json (sub-sections, board order, layout mode, and "cluster" on a board whose name puts it in the wrong cluster) without x or y, then run irsim arrange --page ${manifest.id} --section ${wholeSection}.`,
        scope: 'section',
        section: wholeSection,
      })
        .then(() => setNotice('Asked the agent to reorganize the section', 'info'))
        .catch(fail)
    } else if ((id === 'reorganize' || id === 'choose-icon') && sessionId) {
      sendPageRequest({ page: manifest.id, kind: id === 'reorganize' ? 'reorganize' : 'icon', sessionId })
        .then(() =>
          setNotice(
            id === 'reorganize' ? 'Asked the agent to reorganize the frames' : 'Asked the agent to choose an icon',
            'info',
          ),
        )
        .catch(fail)
    } else if (id === 'show-on-canvas') {
      if (wholeSection) {
        selectBoards(names)
        setSelectedSection(wholeSection)
        actions.focusBoards(names)
      } else if (first) focusBoard(first)
    } else if (id === 'copy-name') {
      copyText(names.join('\n'), names.length === 1 ? `Copied ${first}` : `Copied ${names.length} frame names`)
    } else if (id === 'copy-png' && first) {
      const board = boards.find((candidate) => candidate.name === first)
      const hasDevice = board ? deviceOf(board.deviceFlag, board.width, board.height) !== 'none' : false
      void exportBoardImage(first, hasDevice ? 'device' : 'screen', false)
    } else if (id === 'copy-screen' && first) void exportBoardImage(first, 'screen', false)
    else if (id === 'copy-full' && first) void exportBoardImage(first, 'full', false)
    else if (id === 'save-image' && first) {
      const board = boards.find((candidate) => candidate.name === first)
      const hasDevice = board ? deviceOf(board.deviceFlag, board.width, board.height) !== 'none' : false
      void exportBoardImage(first, hasDevice ? 'device' : 'screen', true)
    } else if (id === 'save-screen' && first) void exportBoardImage(first, 'screen', true)
    else if (id === 'save-full' && first) void exportBoardImage(first, 'full', true)
    else if (id === 'copy-html' && first) copyAsHtml(first)
    else if (id === 'play' && first) playBoard(first, 'canvas')
    else if (id === 'changes' && first) router.push(changesHref(manifest.id, first))
    else if (id === 'compare-boards') {
      const [one, two] = names.map((name) => byName.get(name))
      if (one && two) router.push(pairHref(manifest.id, one, two))
    }
    else if (id === 'comment' && first) {
      changeTool('comment')
      commentOnBoard(first)
    } else if (id === 'variants' && first) {
      dispatch({ type: 'select', name: first })
      setSelectedSection(null)
      showComposer(() => setVariantsOpen((count) => count + 1))
    } else if (id === 'council' && first) router.push(councilHref(manifest.id, first))
    else if (id === 'create-section') createSection(names, false)
    else if (id === 'create-sub-section') createSection(direct, true)
    else if (id === 'rename-section' && wholeSection) setRenaming(wholeSection)
    else if (id === 'remove-from-section') {
      if (wholeSection) detachSection(wholeSection)
      else assignSection(direct, null)
    }
    else if (id === 'delete-section' && wholeSection) deleteSection(wholeSection)
  }
  useEffect(() => {
    if (menu && !menu.canvas && selection.names.length === 0) setMenu(null)
  }, [menu, selection.names.length])
  const savePageTitle = useCallback(
    (title: string) => {
      setPagePopover(null)
      if (title === manifest.title) return
      patchPage({ page: manifest.id, title })
        .then(() => onCanvasChange?.())
        .catch((failure: unknown) => setNotice(String((failure as Error)?.message ?? failure), 'error'))
    },
    [manifest.id, manifest.title, onCanvasChange, setNotice],
  )
  const savePageIcon = useCallback(
    (icon: string | null) => {
      setPagePopover(null)
      patchPage({ page: manifest.id, icon })
        .then(() => onCanvasChange?.())
        .catch((failure: unknown) => setNotice(String((failure as Error)?.message ?? failure), 'error'))
    },
    [manifest.id, onCanvasChange, setNotice],
  )

  // The top bar, the sidebar, the toolbar and the dialogs are memoized: a drag, a hover and a pan
  // render this component. Of those parts only the toolbar can change, when a drag reorders its Play menu.
  const openSearch = useCallback(() => setSearchOpen(true), [])
  const openSettings = useCallback(() => setSettingsOpen(true), [])
  const toggleInspector = useStableCallback(() => {
    if (narrow) {
      const next = toggleNarrowRightDrawer({ sidebarShown, rightOpen, rightTab })
      setSidebarShown(next.sidebarShown)
      setRightOpen(next.rightOpen)
      setRightTab(next.rightTab)
      return
    }
    setRightOpen((value) => !value)
  })
  const pickTool = useStableCallback(changeTool)
  const undo = useStableCallback(() => commands.undo?.())
  const redo = useStableCallback(() => commands.redo?.())
  const approveAll = useStableCallback(approveBoards)
  const selectFound = useStableCallback(selectGlobal)
  const fitSelected = useStableCallback(() => commands['fit-selection']?.())
  const switchMinimap = useStableCallback(toggleMinimap)
  const sectionBoxes = useMemo(
    () => placedSectionList.map((placed) => placed.bounds),
    [placedSectionList],
  )
  const sidebarFocusBoard = useStableCallback(focusBoard)
  const sidebarFocusSection = useStableCallback(focusSection)
  const sidebarFrameMenu = useStableCallback((name: string, point: { x: number; y: number }) =>
    openFrameMenu(name, point, true),
  )
  const sidebarSectionMenu = useStableCallback((id: string, point: { x: number; y: number }) =>
    openSectionMenu(id, point, true),
  )

  // Keep gesture wheel/touch routing ref synced and close full page if selection leaves it.
  useEffect(() => {
    const board = only ? boards.find((candidate) => candidate.name === only) : undefined
    const hasDevice = Boolean(
      board && deviceBodyOf(board.device, board.width, board.height, board.turn),
    )
    const state = board ? getDeviceScroll(board.name, board.hash) : undefined
    const isLong = hasDevice && hasDeviceScroll(state)
    deviceScrollRef.current = board
      ? {
          board: board.name,
          selectedCount: selection.names.length,
          hasDevice,
          isLong,
          commenting,
          fullPage: fullPageBoard === board.name,
        }
      : null
    if (fullPageBoard && fullPageBoard !== only) setFullPageBoard(null)
    if (isLong && !commenting && !fullPageBoard) {
      if (layoutMode === 'phone') {
        if (!hasSeenHint(TOUCH_HINT_KEY)) {
          markHintSeen(TOUCH_HINT_KEY)
          setDeviceHint('touch')
        }
      } else if (!hasSeenHint(SCROLL_HINT_KEY)) {
        markHintSeen(SCROLL_HINT_KEY)
        setDeviceHint('desktop')
      }
    } else if (!isLong && deviceHint) {
      setDeviceHint(null)
    }
  }, [only, boards, selection.names.length, commenting, fullPageBoard, layoutMode, deviceHint])
  const emptyPins = useMemo<number[]>(() => [], [])
  const emptySelection = useMemo<string[]>(() => [], [])
  const toolPlacement = toolPlacementFor(layoutMode)
  return (
    <div className="flex h-screen flex-col">
      <TopBar
        pageTitle={manifest.title}
        projectName={projectName}
        branchName={branchName}
        boards={boardNames}
        titleOf={titleOf}
        pending={pending}
        sidebarShown={sidebarShown}
        onToggleSidebar={toggleSidebar}
        layoutMode={layoutMode}
        inspectorOpen={rightOpen}
        hasSelection={selection.names.length > 0}
        onToggleInspector={toggleInspector}
        onSearch={openSearch}
        onSettings={openSettings}
        onApprove={approveAll}
        pageId={manifest.id}
        canUndo={edit.history.canUndo()}
        canRedo={edit.history.canRedo()}
        onUndo={undo}
        onRedo={redo}
        onArrange={arrangePage}
        tool={tool}
        onTool={pickTool}
        playBoards={ordered}
        onPlay={playFull}
        toolPlacement={toolPlacement}
      />
      <ServerStrip onOpenThreads={() => openRightDrawer('comments')} />
      <BrowserNotice />
      <div className="relative flex min-h-0 flex-1">
      {sidebarShown ? (
        narrow ? (
          <div className="absolute inset-y-0 start-0 z-drawer flex shadow-xl">
            <Sidebar
              pages={pages}
              pageId={manifest.id}
              boards={sidebarBoards}
              sections={sections}
              selected={selection.names}
              searchRef={searchRef}
              statusOf={approvals.stateOf}
              hasApproval={approvals.hasApproval}
              onFocusBoard={sidebarFocusBoard}
              onSelectBoards={selectBoards}
              onFocusSection={sidebarFocusSection}
              onArrangeSection={arrange}
              onFrameMenu={sidebarFrameMenu}
              onSectionMenu={sidebarSectionMenu}
            />
          </div>
        ) : (
          <Sidebar
          pages={pages}
          pageId={manifest.id}
          boards={sidebarBoards}
          sections={sections}
          selected={selection.names}
          searchRef={searchRef}
          statusOf={approvals.stateOf}
          hasApproval={approvals.hasApproval}
          onFocusBoard={sidebarFocusBoard}
          onSelectBoards={selectBoards}
          onFocusSection={sidebarFocusSection}
          onArrangeSection={arrange}
          onFrameMenu={sidebarFrameMenu}
          onSectionMenu={sidebarSectionMenu}
        />
        )
      ) : null}
      <div
        ref={viewportRef}
        tabIndex={0}
        role="application"
        aria-label="Design canvas"
        {...handlers}
        onContextMenu={onContextMenu}
        className={`relative min-w-0 flex-1 touch-none overflow-clip outline-none select-none ${
          tool === 'hand' ? 'cursor-grab' : ''
        }`}
        style={VIEWPORT_STYLE}
      >
        <div
          data-canvas-grid=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={GRID_LAYER_STYLE}
        />
        <SectionPaint
          camera={camera}
          sections={placedSectionList}
          live={liveSections}
          hovered={hoveredSection}
          selected={sectionSelected}
          dropTarget={dropTarget ?? null}
        />
        <div
          ref={worldRef}
          data-world=""
          data-hand={tool === 'hand' ? '' : undefined}
          className="absolute start-0 top-0 origin-top-left"
          onPointerDown={frameEdit.onTitleDown}
          onPointerOver={(event) => event.buttons === 0 && setHovered(boardOf(event.target))}
          onPointerLeave={() => setHovered(null)}
        >
          <SectionLayer
            hovered={hoveredSection}
            live={liveSections}
            onHover={setHoveredSection}
            sections={placedSectionList}
            boards={boards}
            pageId={manifest.id}
            camera={camera}
            renaming={renaming}
            movable={tool === 'move'}
            onSelect={selectBoards}
            onRenameStart={startRename}
            onRename={renameSection}
            onPreview={edit.preview}
            selectedSection={sectionSelected}
            onSelectSection={setSelectedSection}
            onMoveSection={moveSection}
            onResizeSection={resizeSection}
            onGuides={showGuides}
          />
          {siblingLinks.map((seg) => (
            <div key={seg.key} aria-hidden="true" className="pointer-events-none">
              <div
                className="absolute border-t-2 border-dashed border-muted-foreground"
                style={{ left: seg.x, top: seg.y, width: seg.width }}
              />
              <div
                role="img"
                aria-label="The same board on two devices"
                title="The same board on two devices"
                className="absolute z-[2] grid size-[26px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-border-strong bg-card text-muted-foreground"
                style={{ left: seg.cx, top: seg.y }}
              >
                <LinkIcon className="size-[13px]" aria-hidden="true" />
              </div>
            </div>
          ))}
          {boards.map((board) => {
            const entry = mounts.state.entries[board.name]
            const agentState = resolveBoardAgentState({
              boardName: board.name,
              editingEntries: liveEditing.editing[board.name],
              updated: liveEditing.updatedBoards.has(board.name),
              comments: comments.comments,
              sessions,
              serverDown,
              now: liveEditing.now,
            })
            return (
              <Frame
                key={board.name}
                board={board}
                room={Math.min(named.rooms.get(board.name) ?? 0, MAX_NAME_ROOM)}
                shared={named.under.get(board.name)}
                named={hovered === board.name || only === board.name}
                mounted={Boolean(entry?.mounted)}
                hidden={!isVisible(mounts.state, board.name)}
                report={entry?.report}
                interacting={selection.interacting && only === board.name}
                commenting={commenting}
                selected={selectedSet.has(board.name)}
                fullPage={fullPageBoard === board.name}
                onFullPage={onFullPage}
                commentPinYs={commentPinYsByBoard.get(board.name) ?? emptyPins}
                onJumpComment={onJumpComment}
                reload={reloads.counters[board.name] ?? 0}
                approval={approvalStateOf(board.name)}
                agentState={agentState}
                changesHref={changesHref(manifest.id, board.name)}
                onSeeChanges={clearBoardUpdated}
                onRetryLimit={(id) => {
                  void retrySession(id).catch((err: unknown) =>
                    setNotice(String((err as Error)?.message ?? err), 'error'),
                  )
                }}
                offline={serverDown}
                linkRole={deviceLinkRole(boards, board)}
                thumbRev={thumbs.revs[board.name] ?? 0}
                thumbOpens={thumbs.opens}
                onThumbQueued={thumbs.onQueued}
                onCopyThumbError={copyThumbError}
                onSelect={clickFrame}
                onComment={commentOnBoard}
                onPlay={playBoard}
                onStop={stopPlay}
              />
            )
          })}
          <ClusterNames clusters={named.clusters} selected={selection.names} onSelect={selectBoards} />
          <CommentLayer
            boards={boards}
            comments={comments.comments}
            numbers={numbers}
            activeId={activeComment}
            onOpen={openThread}
            fullPageBoard={fullPageBoard}
            found={foundComment}
          />
        </div>
        <Overlay
          camera={camera}
          boards={boards}
          hovered={fullPageBoard ? null : hovered}
          selected={fullPageBoard ? emptySelection : selection.names}
          editable={moving && !selection.interacting && !fullPageBoard}
          onResizeStart={frameEdit.onResizeDown}
        />
        <SnapGuides ref={guidesRef} camera={camera} />
        <Marquee ref={marqueeRef} />
        {commenting && pick ? (
          <Composer
            key={`${pick.board}:${pick.file}:${pick.line}:${pick.rect.x}:${pick.rect.y}`}
            camera={camera}
            boards={boards}
            pick={pick}
            page={manifest.id}
            controls={controlsRef}
            canVary={!manifest.boards.find((board) => board.name === pick.board)?.variantOf}
            onSave={async (body, images, sendTo) => {
              const problem = await comments.create({ ...pick, page: manifest.id, body, images }, sendTo)
              setPick(null)
              if (problem) setNotice(`Saved as a draft. Sending failed: ${problem}`, 'error')
            }}
            onSent={(count) => {
              const title = boards.find((board) => board.name === pick.board)?.title || pick.board
              setPick(null)
              setNotice(`Sent ${count} variants of ${title} to Claude`, 'info')
            }}
            onCancel={() => setPick(null)}
          />
        ) : null}
        {empty ? (
          <EmptyPage page={manifest.id} title={manifest.title} scope={composerScope} phone={layoutMode === 'phone'} focusSignal={askFocus} />
        ) : null}
        {toolPlacement === 'bottom-bar' ? (
          <Toolbar
            tool={tool}
            onTool={pickTool}
            boards={ordered}
            onPlay={playFull}
            layoutMode={layoutMode}
            serverDown={serverDown}
          />
        ) : null}
        {playingOnCanvas ? (
          <FocusBar
            title={selectedBoard?.title || playingOnCanvas}
            onExit={() => stopPlay(playingOnCanvas)}
          />
        ) : null}
        {deviceHint === 'desktop' && !fullPageBoard ? (
          <div
            role="status"
            className="pointer-events-auto absolute bottom-20 left-1/2 z-40 w-[230px] -translate-x-1/2 rounded-[10px] border border-border bg-card px-3 py-2.5 text-xs leading-[17px] shadow-[0_14px_36px_rgba(20,22,26,0.14)]"
          >
            <div className="font-semibold text-foreground">Scroll moves the page</div>
            <div className="mt-0.5 text-muted-foreground">
              Press Esc or click the canvas to move the canvas again.
            </div>
          </div>
        ) : deviceHint === 'touch' ? (
          <div
            role="status"
            className="pointer-events-none absolute inset-x-4 bottom-[84px] z-40 rounded-xl border border-border bg-card px-3.5 py-2.5 text-center text-[13px] leading-[18px] text-foreground shadow-[0_14px_36px_rgba(20,22,26,0.14)]"
          >
            One finger scrolls the board, two move the canvas.
          </div>
        ) : null}
        {(() => {
          const toast: typeof notice = edit.error ? { message: edit.error, tone: 'error' } : notice
          const entry = toast?.entry && toast.entry === edit.history.latest() ? toast.entry : null
          if (!toast && kept.open) {
            const { titleOf: heldTitle } = kept.open
            const text = keptText(kept.open, heldTitle)
            const names = kept.open.boards.map((board) => board.name)
            return (
              <KeptToast
                {...text}
                raised={layoutMode === 'phone'}
                onShow={() => showKept(names)}
                onAccept={() => takeKeptBack(names, text.accept, heldTitle)}
              />
            )
          }
          const isResizeAllToast =
            resizeAllHistory !== null && toast?.message === resizeAllHistory.message && !entry
          return (
            <Toast
              message={toast?.message ?? null}
              tone={toast?.tone ?? 'error'}
              onUndo={
                isResizeAllToast && !serverDown
                  ? () => void toggleResizeAllHistory()
                  : entry && !serverDown
                    ? () => void edit.undo(entry).then(report)
                    : undefined
              }
              actionLabel={
                isResizeAllToast && resizeAllHistory.mode === 'redo' ? 'Redo' : 'Undo'
              }
              raised={layoutMode === 'phone'}
            />
          )
        })()}
        <KeptAnnouncer text={kept.spoken} />
        <RecoveryNotice
          isBusy={serverDown || edit.error !== null || notice !== null}
          onRecovered={showRecovery}
        />
        <ViewControls
          ref={controlsRef}
          camera={camera}
          layout={placedLayout}
          sections={sectionBoxes}
          k={view.k}
          actions={actions}
          selected={selection.names}
          onFitSelection={fitSelected}
          minimap={minimapShown}
          onToggleMinimap={switchMinimap}
          queued={visibleQueuedThumbs(thumbs.queued, serverDown)}
          offline={serverDown}
          layoutMode={layoutMode}
        />
      </div>
      {narrow && !rightOpen ? null : (
        <div className={narrow ? 'absolute inset-y-0 end-0 z-drawer flex shadow-xl' : 'flex'}>
          <InspectorColumn
            collapsed={!rightOpen}
            onToggle={() => setRightOpen((value) => !value)}
            tab={rightTab}
            onTabChange={setRightTab}
            commentCount={comments.comments.length}
            title={
              selection.names.length > 1
                ? `${selection.names.length} boards selected`
                : inspectorBoard
                  ? inspectorBoard.name
                  : 'Nothing selected'
            }
            subtitle={
              selection.names.length > 1
                ? selection.names.join(', ')
                : inspectorBoard
                  ? inspectorBoard.title
                  : 'Pick a board on the canvas to see it, or ask the agent about the page.'
            }
            composer={
              <AgentComposer
                page={manifest.id}
                scope={composerScope}
                narrow
                focusSignal={askFocus}
                optionsSignal={variantsOpen}
                comments={comments.comments}
                scopeOf={scopeOf}
                onEditQueued={comments.edit}
                onDeleteQueued={comments.remove}
                onClearScope={clearScope}
              />
            }
            commentsPanel={
              <ThreadPanel
                embedded
                layoutMode={layoutMode}
                editing={liveEditing.editing}
                activity={liveActivity.activity}
                updatedBoards={liveEditing.updatedBoards}
                now={liveEditing.now}
                onOpenBoard={(name) => {
                  const board = boards.find((item) => item.name === name)
                  if (board) {
                    dispatch({ type: 'select', name: board.name })
                    clearBoardUpdated(board.name)
                  }
                }}
                hideOfflineBanner={narrow}
                commentOps={comments.commentOps}
                replyOps={comments.replyOps}
                onRetryOp={comments.retryOp}
                onDiscardOp={comments.discardOp}
                onBack={() => setActiveComment(null)}
                composer={
                  <AgentComposer
                    page={manifest.id}
                    scope={composerScope}
                    narrow
                    foldQueued={layoutMode === 'phone'}
                    inlineSession={
                      layoutMode === 'phone' ? (
                        <SessionRow
                          pill
                          opens="up"
                          sessions={sessions}
                          loaded={sessionsLoaded}
                          sessionId={sessionId}
                          onPick={pickSession}
                        />
                      ) : undefined
                    }
                    sessionNote={false}
                    comments={comments.comments}
                    scopeOf={scopeOf}
                    onEditQueued={comments.edit}
                    onDeleteQueued={comments.remove}
                    onClearScope={clearScope}
                    onSent={(id) => {
                      if (id) setActiveComment(id)
                    }}
                  />
                }
                scopeOf={scopeOf}
                titleOf={titleOf}
                onOpen={setActiveComment}
                comments={comments.comments}
                numbers={numbers}
                activeId={activeComment}
                error={comments.error}
                onClose={() => setRightOpen(false)}
                onLocate={locate}
                onEdit={comments.edit}
                onDelete={comments.remove}
                onResolve={comments.resolve}
                onReply={comments.reply}
                onAnswerQuestions={comments.answerQuestions}
                onSend={comments.send}
                onSendOne={comments.sendOne}
                onRetarget={comments.retarget}
                onApproveAndBuild={approveAndBuild}
              />
            }
          >
            {selection.names.length > 1 ? (
              <InspectorMulti
                names={selection.names}
                boards={boards}
                sections={sections}
                selectedSection={sectionSelected}
                onSection={assignSection}
                onCreateSection={createSection}
                onDeleteSection={deleteSection}
                onDetachSection={detachSection}
                onColor={colorSection}
              />
            ) : inspectorBoard ? (
              (() => {
                const siblings = siblingDevicesOf(boards, inspectorBoard)
                const deviceEntries = siblings.map((s) => ({
                  name: s.name,
                  device: deviceOf(s.deviceFlag, s.width, s.height),
                  turn: s.turn,
                  width: s.width,
                  height: s.height,
                }))
                const usedDevices = usedDevicesForBoard(boards, inspectorBoard)
                const activeDevice = deviceOf(
                  inspectorBoard.deviceFlag,
                  inspectorBoard.width,
                  inspectorBoard.height,
                )
                const activeSpec = deviceSpec(activeDevice)
                const narrowSibling = siblings.find((s) => s.width < inspectorBoard.width)
                const fixedWarning = fixedWidthWarningOf({
                  measuredWidth: getDeviceContentWidth(inspectorBoard.name, inspectorBoard.hash),
                  deviceWidth: inspectorBoard.width,
                  narrowSiblingWidth: narrowSibling?.width,
                  deviceLabel: activeSpec?.label,
                })
                const approveTarget = sourceBoardOf(inspectorBoard)
                const approveState = approvalStateOf(inspectorBoard.name)
                return (
                  <Inspector
                    board={inspectorBoard}
                    pageId={manifest.id}
                    pages={pages}
                    placed={onPage}
                    fullPage={fullPageBoard === inspectorBoard.name}
                    onFullPage={onFullPage}
                    onSetScroll={setBoardScroll}
                    onFocusBoard={focusBoard}
                    onDevice={setBoardDevice}
                    deviceEntries={deviceEntries}
                    usedDevices={usedDevices}
                    fixedWarning={fixedWarning}
                    onAskFixWidth={
                      fixedWarning
                        ? () =>
                            askAgentFixWidth(
                              inspectorBoard.name,
                              fixedWarning.contentWidth,
                              fixedWarning.deviceLabel,
                            )
                        : undefined
                    }
                    onAddDevice={(device, turn) => addSiblingDevice(inspectorBoard.name, device, turn)}
                    onRemoveDevice={removeSiblingDevice}
                    onError={setNotice}
                  >
                    {selectedBoard && approveState !== undefined && approveState !== 'approved' ? (
                      <ApproveBox
                        key={approveTarget}
                        board={approveTarget}
                        state={approveState}
                        approval={approvals.approvals.get(approveTarget)}
                        // Without an approval, Changed means since the first look at the page, so the branch is the closest version.
                        changesHref={(approvals.approvals.has(approveTarget) ? approvalHref : changesHref)(manifest.id, approveTarget)}
                        onApprove={approvals.approve}
                      />
                    ) : null}
                  </Inspector>
                )
              })()
            ) : null}
          </InspectorColumn>
        </div>
      )}
      </div>
      <GlobalSearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        pageId={manifest.id}
        onSelectBoards={selectFound}
        onOpenSettings={openSettings}
        onArrangePage={boards.length > 0 ? arrangePage : undefined}
      />
      <ContextMenu
        menu={menu}
        groups={menuItems}
        onSelect={runMenuItem}
        onClose={() => setMenu(null)}
      />
      <PagePopovers
        popover={pagePopover}
        title={manifest.title}
        icon={manifest.icon}
        onRename={savePageTitle}
        onPick={savePageIcon}
        onClose={() => setPagePopover(null)}
      />
      <ArrangeDialog
        key={arrangeFor ?? 'none'}
        open={arrangeFor !== null}
        onClose={() => setArrangeFor(null)}
        onArrange={(request) => {
          if (arrangeFor) tidySection(arrangeFor, request)
          setArrangeFor(null)
        }}
        count={arrangeFor ? directMembers(arrangeFor, boards).length : 0}
        gap={sections.find((candidate) => candidate.id === arrangeFor)?.layout?.gap ?? DEFAULT_GAP}
      />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
      <DeviceConvertDialog
        candidates={convertCandidates}
        projectSummary={convertProjectSummary}
        resizingAll={resizingAll}
        error={resizeAllError}
        onConfirm={confirmConvert}
        onResizeAll={() => void resizeAllPages()}
        onDismiss={dismissConvert}
      />
      {fullBoard ? (
        <PlayView
          board={fullBoard}
          reload={reloads.counters[fullBoard.name] ?? 0}
          onClose={closeFullPlay}
          page={manifest.id}
          thread={comments}
          numbers={numbers}
          start={playStart}
          canVary={!manifest.boards.find((board) => board.name === fullBoard.name)?.variantOf}
          onApproveAndBuild={approveAndBuild}
          onLocateElsewhere={(comment) => {
            setFullPlay(null)
            openRightDrawer('comments')
            locate(comment)
          }}
          onNotice={setNotice}
        />
      ) : null}
    </div>
  )
}
