'use client'

import { OfflineNote } from '../offline-note'
import { Button, IconButton } from '../../ui'
import { ChevronLeft, ChevronRight, MessageSquare, Send, X } from '../../ui/icons'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type ScopeNames } from '../composer-model'
import type { ActivitySnapshot } from '../../lib/activity-store'
import type { EditingSnapshot } from '../../lib/editing-store'
import type { OfflineOp } from '../offline-queue'
import type { LayoutMode } from '../use-layout-mode'
import { CommentCard } from './comment-card'
import { groupComments, resolvedHeading, sendLabel, waitsForEndedSession } from './model'
import { useServerDown } from '../use-server-status'
import { SendFooter } from './send-footer'
import type { Comment, QuestionAnswer } from './types'
import { useScrollToThread } from './use-scroll-to-thread'
import { useSession } from './use-session'

type Props = {
  comments: Comment[]
  numbers: ReadonlyMap<string, number>
  activeId: string | null
  error: string | null
  onClose: () => void
  onLocate: (comment: Comment) => void
  onEdit: (id: string, body: string, images: string[]) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onResolve: (id: string) => Promise<void>
  onReply: (id: string, body: string, images: string[]) => Promise<void>
  onAnswerQuestions?: ((id: string, replyAt: string, body: string, answers: QuestionAnswer[]) => Promise<void>) | undefined
  onSend: (sessionId: string) => Promise<void>
  onSendOne?: ((id: string, sessionId: string) => Promise<void>) | undefined
  onRetarget?: ((id: string, sessionId: string) => Promise<void>) | undefined
  onApproveAndBuild?: ((comment: Comment) => Promise<void>) | undefined
  viewport?: { width: number; height: number } | null
  /** Opens a thread without moving the canvas. */
  onOpen: (id: string) => void
  /** Returns from an open thread back to the thread list. */
  onBack?: (() => void) | undefined
  /** Current responsive layout mode (`phone` folds Resolved into the list and hides the separate session row). */
  layoutMode?: LayoutMode | undefined
  /** Active board editing reports from the editing endpoint and SSE (never guessed). */
  editing?: EditingSnapshot | undefined
  /** Sanitized turn activity steps reported by Claude Code plugin hooks. */
  activity?: ActivitySnapshot | undefined
  /** Boards changed by the file watcher since the user last looked. */
  updatedBoards?: ReadonlySet<string> | undefined
  /** Current clock in ms for elapsed editing timers. */
  now?: number | undefined
  /** Focuses a board from the updated-boards card inside an open thread. */
  onOpenBoard?: ((boardName: string) => void) | undefined
  /** The prompt box above the session row. The play view has none. */
  composer?: ReactNode
  /** What a prompt was about, with the titles of the page. */
  scopeOf?: ((comment: Comment) => ScopeNames | undefined) | undefined
  /** Human title of a board name, used as the card heading. */
  titleOf?: ((name: string) => string) | undefined
  /** Omit outer `<aside>` and header when embedded inside the unified right drawer. */
  embedded?: boolean | undefined
  /** Hide the offline/syncing/failed panel banner when the top strip already shows it (phone drawer). */
  hideOfflineBanner?: boolean | undefined
  commentOps?: ReadonlyMap<string, OfflineOp> | undefined
  replyOps?: ReadonlyMap<string, OfflineOp> | undefined
  onRetryOp?: ((opId: string) => void) | undefined
  onDiscardOp?: ((opId: string) => void) | undefined
}

/**
 * The end-side panel: the page's comments and prompts as a scannable Draft/Sent list or a focused
 * open-thread view with `< Threads` back navigation and a collapsible pinned request. On phone,
 * Resolved folds into the end of the scrollable list and the composer carries the inline session pill.
 */
export function ThreadPanel({
  comments,
  numbers,
  activeId,
  error,
  onClose,
  onLocate,
  viewport = null,
  onOpen,
  onBack,
  layoutMode = 'desktop',
  editing,
  activity,
  updatedBoards,
  now,
  onOpenBoard,
  composer,
  scopeOf,
  titleOf,
  embedded = false,
  hideOfflineBanner = false,
  commentOps,
  replyOps,
  onRetryOp,
  onDiscardOp,
  ...actions
}: Props) {
  const groups = groupComments(comments)
  const session = useSession()
  const [sending, setSending] = useState(false)
  const isPhone = layoutMode === 'phone'
  const isTouch = layoutMode === 'phone' || layoutMode === 'tablet'
  const activeComment = onBack && activeId ? comments.find((comment) => comment.id === activeId) ?? null : null
  // Oldest first, so a new prompt appears next to the composer it came from.
  const sections = [
    ['Draft', groups.draft.toReversed()],
    ['Sent', groups.sent.toReversed()],
  ] as const
  const resolvedTitle = resolvedHeading(groups.resolved.length)
  const [resolvedOpen, setResolvedOpen] = useState(false)
  const [lastActive, setLastActive] = useState<string | null>(null)
  if (activeId !== lastActive) {
    setLastActive(activeId)
    if (groups.resolved.some((comment) => comment.id === activeId)) setResolvedOpen(true)
  }
  const card = (comment: Comment, variant: 'card' | 'row' | 'thread' = 'card') => (
    <CommentCard
      key={comment.id}
      comment={comment}
      number={numbers.get(comment.id) ?? 0}
      active={activeId === comment.id}
      variant={variant}
      scope={scopeOf?.(comment)}
      boardTitle={titleOf?.(comment.board) ?? comment.board}
      onOpen={onOpen}
      onLocate={onLocate}
      onEdit={actions.onEdit}
      onDelete={actions.onDelete}
      onResolve={actions.onResolve}
      onReply={actions.onReply}
      onAnswerQuestions={actions.onAnswerQuestions}
      onSendOne={actions.onSendOne}
      onRetarget={actions.onRetarget}
      onApproveAndBuild={actions.onApproveAndBuild}
      activeSessionId={session.sessionId}
      sessions={session.sessions}
      viewing={
        comment.view !== undefined &&
        viewport !== null &&
        comment.view.width === viewport.width &&
        comment.view.height === viewport.height
      }
      sessionEnded={waitsForEndedSession(comment, session)}
      offlineOp={commentOps?.get(comment.id)}
      replyOps={replyOps}
      onRetryOp={onRetryOp}
      onDiscardOp={onDiscardOp}
      editing={editing}
      activity={activity}
      updatedBoards={updatedBoards}
      now={now}
      onOpenBoard={onOpenBoard}
      touchTargets={isTouch}
    />
  )

  useScrollToThread(activeId, comments)
  // The latest thread is at the end of the list. Drafts wait for the user at its start, so they win.
  const list = useRef<HTMLDivElement>(null)
  const serverDown = useServerDown()
  const placed = useRef(false)
  useEffect(() => {
    // The session row takes its height once the sessions are known.
    if (placed.current || comments.length === 0 || !session.loaded) return
    placed.current = true
    if (activeId === null && !comments.some((comment) => comment.status === 'draft'))
      list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [comments, activeId, session.loaded])

  const sendDrafts = async () => {
    if (!session.sessionId) return
    setSending(true)
    await actions.onSend(session.sessionId).catch(() => {})
    setSending(false)
  }

  const resolvedSection = resolvedTitle ? (
    <section
      aria-label="Resolved"
      className={
        isPhone
          ? 'flex shrink-0 flex-col border-t border-border'
          : 'flex max-h-[42%] shrink-0 flex-col border-t border-border'
      }
    >
      <button
        type="button"
        aria-expanded={resolvedOpen}
        onClick={() => setResolvedOpen((open) => !open)}
        className="flex h-11 w-full shrink-0 cursor-pointer items-center justify-between gap-1.5 border-0 bg-transparent px-4 text-[13px] font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span>{resolvedTitle}</span>
        <ChevronRight
          aria-hidden="true"
          className={`size-4 shrink-0 ${resolvedOpen ? 'rotate-90' : ''}`}
        />
      </button>
      {resolvedOpen ? (
        <ul
          className={
            isPhone
              ? 'm-0 flex list-none flex-col gap-0 border-t border-border p-0'
              : 'm-0 flex min-h-0 list-none flex-col gap-2 overflow-y-auto px-4 pt-0 pb-4'
          }
        >
          {groups.resolved.map((comment) => card(comment, onBack ? 'row' : 'card'))}
        </ul>
      ) : null}
    </section>
  ) : null

  const activeNumber = activeComment ? (numbers.get(activeComment.id) ?? 0) : 0
  const activeTag = activeComment
    ? activeComment.prompt
      ? `Prompt P${activeNumber}`
      : `Pin #${activeNumber}`
    : ''

  const body = (
    <>
      {activeComment ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-2 py-1.5">
          <button
            type="button"
            onClick={onBack}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border-0 bg-transparent px-2 text-[13px] font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11 ${
              isTouch ? 'min-h-11' : 'h-8'
            }`}
          >
            <ChevronLeft aria-hidden="true" className="size-4 shrink-0" />
            Threads
          </button>
          <span className="me-2 inline-flex h-5 shrink-0 items-center rounded-full bg-muted px-2 text-[11px] font-semibold tabular-nums text-muted-foreground">
            {activeTag}
          </span>
        </div>
      ) : null}
      <div
        ref={list}
        className={
          activeComment
            ? 'flex min-h-24 flex-1 flex-col gap-3 overflow-y-auto p-3'
            : onBack
              ? 'flex min-h-24 flex-1 flex-col overflow-y-auto'
              : 'flex min-h-24 flex-1 flex-col gap-4 overflow-y-auto p-4'
        }
      >
        {comments.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-12 text-center">
            <span className="grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
              <MessageSquare aria-hidden="true" className="size-5" />
            </span>
            <p className="m-0 text-sm font-semibold text-foreground">No threads yet</p>
            <p className="m-0 max-w-56 text-xs leading-5 text-muted-foreground">
              Press C and click an element on a board to comment
              {composer ? ', or write a prompt below.' : '.'}
            </p>
          </div>
        ) : null}
        {!hideOfflineBanner && comments.length > 0 ? (
          <div className={onBack && !activeComment ? 'px-4 pt-3' : ''}>
            <OfflineNote className="rounded-lg bg-warning px-2.5 py-2 text-warning-foreground">
              irsim is not answering. New comments and replies are kept in this browser and sent when it runs again.
            </OfflineNote>
          </div>
        ) : null}
        {activeComment ? (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {card(activeComment, 'thread')}
          </ul>
        ) : (
          sections.map(([title, sectionList]) =>
            sectionList.length === 0 ? null : (
              <section key={title} className={onBack ? 'flex flex-col' : 'flex flex-col gap-2'}>
                <div
                  className={
                    title === 'Draft'
                      ? onBack
                        ? 'sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-card px-4 py-2'
                        : 'sticky -top-4 z-10 -mx-4 flex items-center justify-between gap-2 bg-card px-4 py-2'
                      : onBack
                        ? 'flex items-center justify-between gap-2 border-b border-border px-4 py-2'
                        : 'flex items-center justify-between gap-2'
                  }
                >
                  <h3 className="m-0 text-xs font-semibold text-muted-foreground">
                    {title} ({sectionList.length})
                  </h3>
                  {title === 'Draft' ? (
                    <Button
                      size="sm"
                      icon={<Send className="size-3.5" />}
                      disabled={!session.sessionId || serverDown}
                      pending={sending}
                      onClick={sendDrafts}
                      className={isTouch ? 'min-h-11 px-3.5' : 'pointer-coarse:min-h-11'}
                    >
                      {sendLabel(sectionList.filter((item) => !commentOps?.has(item.id)).length || sectionList.length)}
                    </Button>
                  ) : null}
                </div>
                <ul className={onBack ? 'm-0 flex list-none flex-col p-0' : 'm-0 flex list-none flex-col gap-2 p-0'}>
                  {sectionList.map((comment) => card(comment, onBack ? 'row' : 'card'))}
                </ul>
              </section>
            ),
          )
        )}
        {!activeComment && isPhone ? resolvedSection : null}
        {error ? (
          <p className={`m-0 text-xs text-destructive ${onBack && !activeComment ? 'px-4 py-2' : ''}`}>
            {error}
          </p>
        ) : null}
      </div>
      <SendFooter
        sessions={session.sessions}
        loaded={session.loaded}
        sessionId={session.sessionId}
        composer={composer}
        hideSession={isPhone && Boolean(composer)}
        onPick={session.pick}
      />
      {isPhone ? null : resolvedSection}
    </>
  )

  if (embedded) {
    return <div className="flex min-h-0 flex-1 flex-col">{body}</div>
  }

  return (
    <aside
      aria-label="Comments"
      className="flex w-80 shrink-0 flex-col border-s border-border bg-card"
    >
      <header className="flex items-center justify-between border-b border-border p-4">
        <h2 className="m-0 text-base font-semibold">Comments ({comments.length})</h2>
        <IconButton label="Close" icon={<X className="size-4" />} onClick={onClose} />
      </header>
      {body}
    </aside>
  )
}
