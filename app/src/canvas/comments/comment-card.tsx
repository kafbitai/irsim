'use client'

/* oxlint-disable next/no-img-element -- comment images come from the project, no optimiser */

import type { ActivitySnapshot } from '../../lib/activity-store'
import { agentName } from '../../lib/agents'
import type { EditingSnapshot } from '../../lib/editing-store'
import { AgentLogo } from '../../ui/agent-logo'
import { Button, IconButton, MetaText, StatusText, Textarea } from '../../ui'
import { placeText, targetName } from '../../lib/place-text'
import { viewLabel } from '../../lib/view-label'
import { DeleteIcon, EditIcon, ImagePlus, Monitor, RectangleHorizontal, ReplyIcon, Smartphone, Tablet } from '../../ui/icons'
import { ChevronDown, ChevronRight, History } from 'lucide-react'
import { useRef, useState } from 'react'
import {
  activityForComment,
  formatStepDuration,
  resolveThreadEditing,
  updatedBoardsForComment,
} from '../agent-state'
import { copyPlainText } from '../clipboard'
import type { ScopeNames } from '../composer-model'
import { useKept, useKeptRestored } from '../kept-drafts'
import type { OfflineOp } from '../offline-queue'
import { useServerDown } from '../use-server-status'
import { ClampedText } from './clamped-text'
import { ReplySplit, CommentSession, NO_SESSION } from './comment-actions'
import { ImageStrip, imageUrl } from './image-strip'
import { commentLimit, commentLimitText, commentTryText } from './limit'
import { type DisplayStatus, displayStatusOf, elementLabel, isReadyToResolve } from './model'
import { NotSent, PromptPlace } from './prompt-parts'
import { QuestionCard } from './question-card'
import type { Comment, CommentView, QuestionAnswer, Session } from './types'
import { retrySession } from './use-session'
import { usePastedImages } from './use-pasted-images'

const STATUS: Record<DisplayStatus, string> = {
  draft: 'Draft',
  queued: 'Queued',
  delivered: 'Delivered',
  answered: 'Answered',
  resolved: 'Resolved',
}

/** A resolved thread uses dim text at full opacity instead of fading via opacity, keeping contrast >= 4.5:1. */
const RESOLVED_TEXT = 'text-muted-foreground'

const ViewIcon = ({ preset }: { preset: string }) => {
  if (preset === 'phone' || preset === 'large-phone') return <Smartphone />
  if (preset === 'tablet') return <Tablet />
  return <Monitor />
}

function ViewSize({ view, viewing }: { view: CommentView; viewing: boolean }) {
  return (
    <p className="m-0 flex">
      <MetaText icon={<ViewIcon preset={view.preset} />}>
        {viewing ? `Viewing at ${viewLabel(view)}` : viewLabel(view)}
      </MetaText>
    </p>
  )
}

const titleOfBoard = (name: string, boardTitle: string | undefined, commentBoard: string): string =>
  name === commentBoard && boardTitle ? boardTitle : name

const focusOnMount = (element: HTMLTextAreaElement | null) => element?.focus()

type Props = {
  comment: Comment
  number: number
  /** The open thread: the only one that shows its reply box. */
  active: boolean
  /** What a prompt was about. */
  scope?: ScopeNames | undefined
  /** Human title of the board shown as the card heading. */
  boardTitle?: string | undefined
  /** Opens the thread in the panel and leaves the canvas where it is. */
  onOpen: (id: string) => void
  onLocate: (comment: Comment) => void
  onEdit: (id: string, body: string, images: string[]) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onResolve: (id: string) => Promise<void>
  onReply: (id: string, body: string, images: string[]) => Promise<void>
  onAnswerQuestions?: ((id: string, replyAt: string, body: string, answers: QuestionAnswer[]) => Promise<void>) | undefined
  /** Sends this draft alone to the active session. */
  onSendOne?: ((id: string, sessionId: string) => Promise<void>) | undefined
  /** Approves the commented board, resolves the comment and sends one build turn to its session. */
  onApproveAndBuild?: ((comment: Comment) => Promise<void>) | undefined
  /** Moves a sent comment to another session. */
  onRetarget?: ((id: string, sessionId: string) => Promise<void>) | undefined
  /** The session the footer Send goes to; `null` when none is listening or none is picked. */
  activeSessionId?: string | null
  sessionEnded?: boolean
  sessions?: Session[]
  viewing?: boolean
  /** Offline queue entry when this comment has not been saved to the server yet. */
  offlineOp?: OfflineOp | undefined
  /** Offline queue entries keyed by reply `opId`. */
  replyOps?: ReadonlyMap<string, OfflineOp> | undefined
  onRetryOp?: ((opId: string) => void) | undefined
  onDiscardOp?: ((opId: string) => void) | undefined
  /** Presentation mode: `row` for compact thread list, `thread` for open thread with collapsible pinned request. */
  variant?: 'card' | 'row' | 'thread' | undefined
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
  /** Enforce 44px minimum touch targets on tablet and phone. */
  touchTargets?: boolean | undefined
  /** False where a reveal closes the panel: a tap on the text then only reads, and the title reveals. */
  textLocates?: boolean | undefined
}

/** One comment: where it points, what was said, the replies, and the actions its status allows. */
export function CommentCard({
  comment,
  number,
  active,
  scope,
  boardTitle,
  onOpen,
  onLocate,
  onEdit,
  onDelete,
  onResolve,
  onReply,
  onAnswerQuestions,
  onSendOne,
  onApproveAndBuild,
  onRetarget,
  activeSessionId = null,
  sessionEnded = false,
  sessions = [],
  viewing = false,
  offlineOp,
  replyOps,
  onRetryOp,
  onDiscardOp,
  variant = 'card',
  editing: editingSnapshot,
  activity,
  updatedBoards,
  now,
  onOpenBoard,
  touchTargets = false,
  textLocates = true,
}: Props) {
  const serverDown = useServerDown()
  const [editing, setEditing] = useState(false)
  const [requestOpen, setRequestOpen] = useState(true)
  const [stepsOpen, setStepsOpen] = useState(false)
  const [draft, setDraft] = useState(comment.body)
  const [busy, setBusy] = useState(false)
  const [replyDraft, setReplyDraft] = useKept(`reply:${comment.id}`, '')
  const [replyRestored] = useKeptRestored(`reply:${comment.id}`)
  const pasted = usePastedImages(comment.images)
  const replyPasted = usePastedImages([], `reply:${comment.id}`)
  const fileInput = useRef<HTMLInputElement>(null)
  const open = comment.status === 'queued' || comment.status === 'delivered'
  /** The comment's session is live, so its replies and a build go somewhere now. */
  const target = sessions.some((live) => live.id === comment.sessionId)
  const prompt = comment.prompt !== undefined
  const notSent = prompt && sessionEnded
  const wantsReply =
    comment.status !== 'draft' &&
    !notSent &&
    !(prompt && comment.status === 'queued' && comment.replies.length === 0)
  const limit = commentLimit(comment, sessions)
  const wakeError =
    comment.status === 'queued'
      ? sessions.find((live) => live.id === comment.sessionId)?.wakeError?.message
      : undefined
  const tryText = wakeError ? null : commentTryText(comment, sessions)
  const status = limit ? 'queued' : displayStatusOf(comment)
  const placeTooltip = [placeText(comment), targetName(comment)].filter(Boolean).join(' · ')
  const replier = (id: string | undefined) =>
    sessions.length > 1 ? sessions.find((live) => live.id === id)?.title : undefined

  const [replyClicked, setReplyClicked] = useState(false)
  /** A reply that was started stays in view when another thread opens. */
  const replying = active || replyDraft !== '' || replyPasted.images.length > 0

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
      return true
    } catch {
      return false
    } finally {
      setBusy(false)
    }
  }

  const saveEdit = async () => {
    const body = draft.trim()
    if (!body || pasted.uploading > 0) return
    if (await run(() => onEdit(comment.id, body, pasted.images))) setEditing(false)
  }

  const sendReply = async () => {
    const body = replyDraft.trim()
    if (!body || replyPasted.uploading > 0) return
    if (await run(() => onReply(comment.id, body, replyPasted.images))) {
      setReplyDraft('')
      replyPasted.reset([])
    }
  }

  const cancelEdit = () => {
    pasted.reset(comment.images)
    setEditing(false)
  }

  const statusText = offlineOp ? (
    <StatusText
      tone={
        offlineOp.status === 'failed'
          ? 'danger'
          : offlineOp.status === 'sending'
            ? 'info'
            : 'warning'
      }
    >
      {offlineOp.status === 'failed'
        ? 'Could not send'
        : offlineOp.status === 'sending'
          ? 'Sending...'
          : 'Not sent yet'}
    </StatusText>
  ) : notSent ? (
    <StatusText tone="danger">
      Not sent
    </StatusText>
  ) : (
    <StatusText
      tone={status === 'delivered' || status === 'answered' ? 'success' : 'neutral'}
    >
      {STATUS[status]}
    </StatusText>
  )

  const threadEditing = resolveThreadEditing({
    comment,
    editing: editingSnapshot,
    serverDown,
    now,
  })
  const commentUpdatedBoards = serverDown ? [] : updatedBoardsForComment(comment, updatedBoards)
  const threadActivity = activityForComment({
    comment,
    sessions,
    activity,
    serverDown,
  })
  const editingLabel = threadEditing
    ? threadEditing.extraCount > 0
      ? `${agentName(threadEditing.agent)} +${threadEditing.extraCount} editing`
      : `${agentName(threadEditing.agent)} editing`
    : null
  const editingBoardTitle = threadEditing ? (titleOfBoard(threadEditing.board, boardTitle, comment.board)) : ''

  if (variant === 'row') {
    const waitingQuestions = comment.replies.some((reply) => reply.questions?.status === 'waiting')
    const rowStatus =
      !offlineOp && !notSent && threadEditing ? (
        <StatusText tone="agent" className="tabular-nums">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-agent" />
          Editing · {threadEditing.elapsed}
        </StatusText>
      ) : !offlineOp && !notSent && waitingQuestions ? (
        <StatusText tone="info">
          Waiting
        </StatusText>
      ) : (
        statusText
      )
    return (
      <li id={`comment-${comment.id}`} className="scroll-my-4 border-b border-border last:border-b-0">
        <button
          type="button"
          onClick={() => {
            onOpen(comment.id)
            onLocate(comment)
          }}
          className={`flex min-h-11 w-full cursor-pointer flex-col gap-1 border-0 bg-transparent px-4 py-3 text-start hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${
            comment.status === 'resolved' ? RESOLVED_TEXT : ''
          }`}
        >
          <span className="flex w-full items-center gap-2">
            <span className="flex min-w-0 flex-1 items-center gap-2">
              {prompt && scope ? (
                <PromptPlace number={number} scope={scope} />
              ) : (
                <>
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold tabular-nums">
                    {number}
                  </span>
                  <span
                    dir="auto"
                    className={`truncate text-[13px] font-semibold ${
                      comment.status === 'resolved' ? 'text-muted-foreground' : 'text-foreground'
                    }`}
                  >
                    {boardTitle || comment.board}
                  </span>
                </>
              )}
            </span>
            {rowStatus}
          </span>
          {prompt ? null : (
            <span dir="auto" className="truncate text-xs text-muted-foreground">
              {elementLabel(comment)}
            </span>
          )}
          <span
            dir="auto"
            className={`line-clamp-2 text-[13px] leading-[18px] ${
              comment.status === 'resolved' ? 'text-muted-foreground' : 'text-foreground'
            }`}
          >
            {comment.body}
          </span>
        </button>
      </li>
    )
  }

  const isThread = variant === 'thread'
  const showRequestBody = !isThread || requestOpen || editing

  const requestBodyContent = !showRequestBody ? null : editing ? (
    <div className="flex flex-col gap-2">
      <Textarea
        ref={focusOnMount}
        aria-label="Comment"
        dir="auto"
        value={draft}
        disabled={busy}
        onChange={(event) => setDraft(event.target.value)}
        onPaste={pasted.onPaste}
        onKeyDown={(event) => {
          if (event.key === 'Escape') cancelEdit()
          else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void saveEdit()
        }}
        className="min-h-16 text-sm focus-visible:ring-0"
      />
      <ImageStrip
        images={pasted.images}
        uploading={pasted.uploading}
        message={pasted.message}
        onRemove={pasted.remove}
      />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={cancelEdit}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={!draft.trim() || pasted.uploading > 0}
          pending={busy}
          onClick={saveEdit}
        >
          Save
        </Button>
      </div>
    </div>
  ) : (
    <div>
      <ClampedText text={comment.body} className="text-sm" />
      {!editing && comment.images.length > 0 ? (
        <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0">
          {comment.images.slice(0, 4).map((id, index) => (
            <li key={id}>
              <a href={imageUrl(id)} target="_blank" rel="noreferrer">
                <img
                  src={imageUrl(id)}
                  alt={`Attachment ${index + 1}`}
                  className="size-16 rounded-md border border-border object-cover"
                />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )

  return (
    <li
      id={`comment-${comment.id}`}
      onClick={(event) => {
        if (!textLocates || window.getSelection()?.toString()) return
        if (!(event.target as Element).closest('button, a, input, textarea, select, [data-reply]')) {
          onLocate(comment)
        }
      }}
      className={
        isThread
          ? 'flex flex-col gap-3'
          : `flex scroll-my-4 flex-col gap-2 rounded-lg border bg-card p-3 ${
              offlineOp?.status === 'failed'
                ? 'border-destructive'
                : active
                  ? 'border-ring'
                  : 'border-border'
            } ${comment.status === 'resolved' ? RESOLVED_TEXT : ''}`
      }
    >
      {isThread ? (
        <div
          className={`flex flex-col gap-2 rounded-lg border bg-surface p-3 ${
            offlineOp?.status === 'failed' ? 'border-destructive' : 'border-border'
          }`}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              title={prompt ? undefined : placeTooltip}
              onClick={() => onLocate(comment)}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-start focus-visible:outline-2 focus-visible:outline-ring"
            >
              {prompt && scope ? (
                <PromptPlace number={number} scope={scope} />
              ) : (
                <>
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold tabular-nums">
                    {number}
                  </span>
                  <span
                    dir="auto"
                    className={`truncate text-[13px] font-semibold ${
                      comment.status === 'resolved' ? 'text-muted-foreground' : 'text-foreground'
                    }`}
                  >
                    {boardTitle || comment.board}
                  </span>
                </>
              )}
            </button>
            {statusText}
            <button
              type="button"
              aria-expanded={requestOpen}
              aria-label={requestOpen ? 'Collapse request' : 'Expand request'}
              onClick={() => setRequestOpen((value) => !value)}
              className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:size-11 ${
                touchTargets ? 'size-11' : 'size-7'
              }`}
            >
              <ChevronDown
                aria-hidden="true"
                className={`size-4 transition-transform ${requestOpen ? '' : '-rotate-90'}`}
              />
            </button>
          </div>
          {!showRequestBody ? (
            <p dir="auto" className="m-0 truncate text-xs text-muted-foreground">
              {comment.body}
            </p>
          ) : (
            <>
              {prompt ? null : (
                <p dir="auto" title={placeTooltip} className="m-0 truncate text-xs text-muted-foreground">
                  {elementLabel(comment)}
                </p>
              )}
              {comment.view ? <ViewSize view={comment.view} viewing={viewing} /> : null}
              {requestBodyContent}
            </>
          )}
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <button
              type="button"
              title={prompt ? undefined : placeTooltip}
              onClick={() => onLocate(comment)}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start focus-visible:outline-2 focus-visible:outline-ring"
            >
              {prompt && scope ? (
                <PromptPlace number={number} scope={scope} />
              ) : (
                <>
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold tabular-nums">
                    {number}
                  </span>
                  <span
                    dir="auto"
                    className={`truncate text-[13px] font-semibold ${
                      comment.status === 'resolved' ? 'text-muted-foreground' : 'text-foreground'
                    }`}
                  >
                    {boardTitle || comment.board}
                  </span>
                </>
              )}
            </button>
            {statusText}
          </div>
          {prompt ? null : (
            <p dir="auto" title={placeTooltip} className="m-0 truncate text-xs text-muted-foreground">
              {elementLabel(comment)}
            </p>
          )}
          {comment.view ? <ViewSize view={comment.view} viewing={viewing} /> : null}
          {requestBodyContent}
        </>
      )}
      {isThread && threadEditing ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b border-border px-0.5 py-2 text-xs"
        >
          <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-agent" />
            <span className="truncate">
              {editingLabel} {editingBoardTitle}
            </span>
          </span>
          <span className="shrink-0 font-medium text-muted-foreground tabular-nums">
            {threadEditing.elapsed}
          </span>
        </div>
      ) : null}
      {isThread && threadActivity ? (
        <section
          aria-label="Agent steps"
          className="flex flex-col overflow-hidden rounded-lg border border-border bg-card"
        >
          <button
            type="button"
            aria-expanded={stepsOpen}
            onClick={() => setStepsOpen((value) => !value)}
            className={`flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent px-3 text-start text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11 ${
              touchTargets ? 'min-h-11' : 'h-8'
            }`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <ChevronRight
                aria-hidden="true"
                className={`size-3.5 shrink-0 transition-transform ${stepsOpen ? 'rotate-90' : ''}`}
              />
              <span className="truncate tabular-nums">
                {threadActivity.steps.length} {threadActivity.steps.length === 1 ? 'step' : 'steps'} ·{' '}
                {formatStepDuration(threadActivity.totalDurationMs)}
              </span>
            </span>
          </button>
          {stepsOpen ? (
            <ul className="m-0 flex list-none flex-col border-t border-border p-0">
              {threadActivity.steps.map((step, index) => (
                <li
                  key={`${step.at}-${index}`}
                  className="flex items-center justify-between gap-2 border-t border-border px-3 py-1.5 text-xs first:border-t-0"
                >
                  <span className="min-w-0 truncate text-foreground">{step.label}</span>
                  <span className="flex shrink-0 items-center gap-2 tabular-nums">
                    {step.added !== undefined || step.removed !== undefined ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium">
                        {step.added ? (
                          <span className="text-success-foreground">+{step.added}</span>
                        ) : null}
                        {step.removed ? (
                          <span className="text-destructive">-{step.removed}</span>
                        ) : null}
                      </span>
                    ) : null}
                    <span className="text-muted-foreground">
                      {formatStepDuration(step.durationMs)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      {prompt && !limit && !tryText && !wakeError && !notSent && !threadEditing && comment.replies.length === 0 && comment.status !== 'resolved' ? (
        <p role="status" className="m-0 text-xs text-muted-foreground">
          {comment.status === 'queued'
            ? 'Waiting for the agent to receive it.'
            : 'The agent has it. No reply yet.'}
        </p>
      ) : null}
      {limit ? (
        <div role="status" className="rounded-lg bg-warning px-2.5 py-2 text-xs text-warning-foreground">
          {commentLimitText(limit)}
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => retrySession(comment.sessionId ?? ''))}
            className={`mt-2 flex cursor-pointer items-center rounded-md border border-current px-2.5 font-semibold focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50 pointer-coarse:min-h-11 ${
              touchTargets ? 'min-h-11' : 'h-6'
            }`}
          >
            Try now
          </button>
        </div>
      ) : null}
      {wakeError ? (
        <div role="status" className="flex flex-col gap-1.5 rounded-lg bg-warning p-2.5 text-xs text-warning-foreground">
          <p className="m-0 font-semibold">Could not wake Codex automatically</p>
          <p className="m-0">
            Your {prompt ? 'prompt' : 'comment'} is still queued. Send a prompt in Codex to pick it up, or try
            waking it again.
          </p>
          <p className="m-0 rounded-md bg-card px-2 py-1.5 font-mono text-[11px] leading-[15px] wrap-anywhere text-muted-foreground">
            {wakeError}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => retrySession(comment.sessionId ?? ''))}
            className={`mt-0.5 flex cursor-pointer items-center self-start rounded-md border border-current px-2.5 font-semibold focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50 pointer-coarse:min-h-11 ${
              touchTargets ? 'min-h-11' : 'h-6'
            }`}
          >
            Try again
          </button>
        </div>
      ) : null}
      {tryText ? (
        <p role="status" className="m-0 rounded-lg bg-muted px-2.5 py-2 text-xs">
          {tryText}
        </p>
      ) : null}
      {prompt && (limit || tryText || wakeError) && !(wantsReply && replying) && onRetarget && sessions.length > 1 ? (
        <CommentSession
          sessions={sessions}
          sessionId={comment.sessionId}
          disabled={busy}
          onPick={(id) => void run(() => onRetarget(comment.id, id))}
        />
      ) : null}
      {offlineOp?.status === 'failed' ? (
        <div className="flex flex-col gap-2">
          <p role="alert" className="m-0 rounded-lg bg-destructive-tint px-2.5 py-2 text-xs text-destructive">
            {`Could not send: ${offlineOp.error ?? 'unknown error'}`}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {onRetryOp ? (
              <Button variant="secondary" size="sm" onClick={() => onRetryOp(offlineOp.opId)}>
                Retry
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void copyPlainText(comment.body).catch(() => {})}
            >
              Copy
            </Button>
            {onDiscardOp ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive"
                onClick={() => onDiscardOp(offlineOp.opId)}
              >
                Discard
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {comment.replies.length > 0 ? (
        <ul data-reply className="m-0 flex list-none flex-col gap-1.5 border-s-2 border-border p-0 ps-2">
          {comment.replies.map((reply) => {
            const rOp = reply.opId ? replyOps?.get(reply.opId) : undefined
            return (
              <li
                key={reply.opId ?? reply.at + reply.author}
                className={`flex flex-col gap-1 text-sm ${
                  rOp
                    ? `rounded-lg border px-2.5 py-2 ${
                        rOp.status === 'failed' ? 'border-destructive' : 'border-border'
                      } bg-surface`
                    : ''
                }`}
              >
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="inline-flex shrink-0 items-center gap-1.5 self-center font-semibold">
                    {reply.author === 'claude' ? (
                      <>
                        <AgentLogo agent={reply.agent} />
                        {agentName(reply.agent)}
                      </>
                    ) : (
                      'You'
                    )}
                  </span>
                  {reply.author === 'claude' && replier(reply.session) ? (
                    <span className="min-w-0 truncate text-xs text-muted-foreground">
                      {replier(reply.session)}
                    </span>
                  ) : null}
                  {rOp ? (
                    <StatusText
                      tone={
                        rOp.status === 'failed'
                          ? 'danger'
                          : rOp.status === 'sending'
                            ? 'info'
                            : 'warning'
                      }
                    >
                      {rOp.status === 'failed'
                        ? 'Could not send'
                        : rOp.status === 'sending'
                          ? 'Sending...'
                          : 'Not sent yet'}
                    </StatusText>
                  ) : reply.author === 'user' && !reply.seen ? (
                    <>
                      {' '}
                      <StatusText>
                        Waiting
                      </StatusText>
                    </>
                  ) : null}
                </span>
                {reply.questions ? (
                  <QuestionCard
                    batch={reply.questions}
                    replyAt={reply.at}
                    disabled={busy || serverDown || !onAnswerQuestions}
                    onSubmit={async (replyAt, body, answers) => {
                      if (onAnswerQuestions) {
                        await run(() => onAnswerQuestions(comment.id, replyAt, body, answers))
                      }
                    }}
                  />
                ) : (
                  <ClampedText text={reply.body} />
                )}
                {rOp?.status === 'failed' ? (
                  <div className="flex flex-col gap-1.5">
                    <p role="alert" className="m-0 rounded-md bg-destructive-tint px-2 py-1.5 text-xs text-destructive">
                      {`Could not send: ${rOp.error ?? 'unknown error'}`}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onRetryOp ? (
                        <Button variant="secondary" size="sm" onClick={() => onRetryOp(rOp.opId)}>
                          Retry
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void copyPlainText(reply.body).catch(() => {})}
                      >
                        Copy
                      </Button>
                      {onDiscardOp ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive"
                          onClick={() => onDiscardOp(rOp.opId)}
                        >
                          Discard
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                {reply.images && reply.images.length > 0 ? (
                  <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                    {reply.images.slice(0, 4).map((id, index) => (
                      <li key={id}>
                        <a href={imageUrl(id)} target="_blank" rel="noreferrer">
                          <img
                            src={imageUrl(id)}
                            alt={`Attachment ${index + 1}`}
                            className="size-16 rounded-md border border-border object-cover"
                          />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
      {isThread && commentUpdatedBoards.length > 0 ? (
        <section
          aria-label="Updated boards"
          className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface"
        >
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-foreground">
            <span>Updated boards</span>
          </div>
          {commentUpdatedBoards.map((board) => {
            const diff = threadActivity?.boardDiffs[board]
            return (
              <div
                key={board}
                className="flex items-center justify-between gap-2 border-t border-border px-3 py-2"
              >
                <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-foreground">
                  <RectangleHorizontal aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{titleOfBoard(board, boardTitle, comment.board)}</span>
                  {diff && (diff.added > 0 || diff.removed > 0) ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium tabular-nums">
                      {diff.added > 0 ? <span className="text-success-foreground">+{diff.added}</span> : null}
                      {diff.removed > 0 ? <span className="text-destructive">-{diff.removed}</span> : null}
                    </span>
                  ) : null}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => (onOpenBoard ? onOpenBoard(board) : onLocate(comment))}
                  className={touchTargets ? 'min-h-11 px-3' : 'pointer-coarse:min-h-11'}
                >
                  Open
                </Button>
              </div>
            )
          })}
        </section>
      ) : null}
      {comment.status === 'draft' && !editing && offlineOp?.status !== 'failed' ? (
        <div className="flex items-center gap-1">
          {onSendOne ? (
            <Button
              variant="secondary"
              size="sm"
              title={serverDown ? 'irsim is not answering' : activeSessionId ? undefined : NO_SESSION}
              disabled={busy || !activeSessionId || serverDown || Boolean(offlineOp)}
              onClick={() => {
                if (activeSessionId) void run(() => onSendOne(comment.id, activeSessionId))
              }}
            >
              Send only this
            </Button>
          ) : null}
          <span className="flex-1" />
          <IconButton
            label="Edit"
            icon={<EditIcon className="size-4" />}
            disabled={busy || offlineOp?.status === 'sending'}
            onClick={() => {
              setDraft(comment.body)
              pasted.reset(comment.images)
              setEditing(true)
            }}
          />
          <IconButton
            label="Delete"
            icon={<DeleteIcon className="size-4" />}
            disabled={busy || offlineOp?.status === 'sending'}
            onClick={() => void run(() => onDelete(comment.id))}
          />
        </div>
      ) : null}
      {notSent ? (
        <NotSent
          comment={comment}
          sessions={sessions}
          sessionId={activeSessionId}
          busy={busy}
          onSend={(id) => void run(async () => onRetarget?.(comment.id, id))}
          onDiscard={() => void run(() => onDelete(comment.id))}
        />
      ) : null}
      {wantsReply && !replying ? (
        <button
          type="button"
          data-unfaded
          onClick={() => {
            setReplyClicked(true)
            onOpen(comment.id)
          }}
          className={`-mx-2 inline-flex cursor-pointer items-center gap-1.5 self-start rounded-lg border-0 bg-transparent px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11 ${
            touchTargets ? 'min-h-11' : 'h-7'
          }`}
        >
          <ReplyIcon aria-hidden="true" className="size-3.5" />
          {comment.status === 'resolved' ? 'Reply to reopen' : 'Reply'}
        </button>
      ) : null}
      {wantsReply && replying ? (
        <div data-unfaded className="flex flex-col gap-2">
          {open && onRetarget ? (
            <CommentSession
              sessions={sessions}
              sessionId={target ? comment.sessionId : null}
              disabled={busy}
              onPick={(id) => void run(() => onRetarget(comment.id, id))}
            />
          ) : null}
          {sessionEnded ? (
            <p className="m-0 text-xs text-muted-foreground">
              The session has ended. A reply waits until it returns.
            </p>
          ) : null}
          {comment.status === 'resolved' ? (
            <p className="m-0 text-xs text-muted-foreground">Replying reopens this thread.</p>
          ) : null}
          {replyRestored && replyDraft.trim() !== '' ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <History size={12} aria-hidden="true" />
              Restored after reload
            </span>
          ) : null}
          <Textarea
            ref={replyClicked ? focusOnMount : undefined}
            aria-label="Reply"
            dir="auto"
            placeholder="Reply in this thread"
            value={replyDraft}
            disabled={busy}
            onChange={(event) => setReplyDraft(event.target.value)}
            onPaste={replyPasted.onPaste}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setReplyDraft('')
                replyPasted.reset([])
              }
              else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void sendReply()
            }}
            className="min-h-12 text-sm focus-visible:ring-0 pointer-coarse:text-base"
          />
          <ImageStrip
            images={replyPasted.images}
            uploading={replyPasted.uploading}
            message={replyPasted.message}
            onRemove={replyPasted.remove}
          />
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              replyPasted.addFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
          <div className="flex items-center justify-between">
            <IconButton
              label="Attach images"
              title={serverDown ? 'Unavailable while irsim is not answering' : 'Attach images (or paste them into the reply)'}
              icon={<ImagePlus className="size-4" />}
              disabled={serverDown}
              onClick={() => fileInput.current?.click()}
              className="size-[34px] rounded-[10px] border border-border"
            />
            {open ? (
              <ReplySplit
                replyDisabled={!replyDraft.trim() || replyPasted.uploading > 0}
                busy={busy}
                onReply={sendReply}
                showBuild={!serverDown && (!prompt || (comment.prompt?.boards ?? []).length > 0)}
                canBuild={!serverDown && target && onApproveAndBuild !== undefined}
                onApproveAndBuild={() => {
                  if (onApproveAndBuild) void run(() => onApproveAndBuild(comment))
                }}
                onResolve={() => void run(() => onResolve(comment.id))}
                showResolve={!serverDown && isReadyToResolve(comment)}
              />
            ) : (
              <Button
                size="sm"
                disabled={!replyDraft.trim() || replyPasted.uploading > 0}
                pending={busy}
                onClick={sendReply}
              >
                Reply
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </li>
  )
}
