'use client'

import { OfflineNote } from './offline-note'
import { ArrowUp, Check, ChevronRight, Clock, History, Pencil, X } from 'lucide-react'
import { type KeyboardEvent, memo, useEffect, useMemo, useRef, useState } from 'react'
import type { Comment } from '../lib/comments-types'
import { PRESETS } from '../lib/variant-presets'
import { Button, Textarea, cn } from '../ui'
import { ChevronDown, ImagePlus, MessageCircleQuestion, SlidersHorizontal } from '../ui/icons'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/ui/popover'
import { useSettings } from './use-settings'
import { ImageStrip } from './comments/image-strip'
import { composerLimitText } from './comments/limit'
import { usePastedImages } from './comments/use-pasted-images'
import { useSession } from './comments/use-session'
import {
  ALREADY_DELIVERED_MESSAGE,
  COMPOSER_PLACEHOLDER,
  type ComposerScope,
  type ScopeNames,
  askScope,
  canGenerate,
  canSend,
  isAlreadyDeliveredError,
  NO_SESSION_HINT,
  queuedPromptsOf,
  recentPromptsOf,
  scopeNames,
} from './composer-model'
import { projectUrl } from './project'
import { useServerDown } from './use-server-status'
import { useKept, useKeptRestored } from './kept-drafts'
import { ScopeChip, ScopeLabel } from './scope-names'
import { sendAsk } from './page-requests'
import { generateLabel, togglePreset } from './variants/variants-model'

const QUIET_BUTTON =
  'inline-flex h-8 min-w-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-0 bg-transparent px-1.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:h-11 pointer-coarse:min-w-11'

const FIELD =
  'max-h-40 resize-none rounded-none border-0 bg-transparent text-sm leading-5 shadow-none focus-visible:border-0 focus-visible:ring-0 pointer-coarse:text-base pointer-coarse:leading-5'

const postVariants = async (input: {
  page: string
  board: string
  presets: string[]
  note: string
  images: string[]
  sessionId: string
}): Promise<void> => {
  const response = await fetch(projectUrl('variants.create'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ...input,
      note: input.note || undefined,
      images: input.images.length > 0 ? input.images : undefined,
    }),
  })
  if (response.status === 201) return
  const body = (await response.json().catch(() => ({}))) as { error?: string }
  throw new Error(body.error ?? `HTTP ${response.status}`)
}

function OptionsMenu({
  open,
  onOpenChange,
  enabled,
  onToggle,
  chosen,
  onChoose,
  iconOnly,
}: {
  iconOnly: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  enabled: boolean
  onToggle: () => void
  chosen: string[]
  onChoose: (label: string) => void
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-haspopup="menu"
          aria-label="Options"
          title="Options"
          className={cn(QUIET_BUTTON, open && 'bg-accent text-foreground')}
        >
          {iconOnly ? (
            <SlidersHorizontal size={16} aria-hidden="true" />
          ) : (
            <>
              Options
              <ChevronDown size={14} aria-hidden="true" />
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        dir="ltr"
        lang="en"
        align="start"
        role="menu"
        aria-label="Options"
        className="flex w-65 flex-col gap-2 rounded-[10px] p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-medium">Generate variants</span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Generate variants"
            onClick={onToggle}
            className={cn(
              'relative h-4.5 w-8 shrink-0 cursor-pointer rounded-full border-0 p-0 focus-visible:outline-2 focus-visible:outline-ring',
              enabled ? 'bg-primary' : 'bg-border-strong',
            )}
          >
            <span
              className={cn(
                'absolute top-0.5 size-3.5 rounded-full bg-primary-foreground',
                enabled ? 'end-0.5' : 'start-0.5',
              )}
            />
          </button>
        </div>
        <p className="m-0 text-xs text-muted-foreground">
          The agent edits copies of the board and you compare them.
        </p>
        {enabled ? (
          <div role="group" aria-label="Presets" className="flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => {
              const on = chosen.includes(preset.label)
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChoose(preset.label)}
                  className={cn(
                    'inline-flex h-6.5 cursor-pointer items-center rounded-full border px-2.5 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring',
                    on
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border-strong bg-transparent text-foreground',
                  )}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

const formatAge = (iso: string): string => {
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000))
  if (seconds < 60) return 'now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

const QUEUED_ROW_BTN =
  'inline-flex h-7 min-w-7 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:min-w-11'

const QUEUED_BADGE =
  'inline-flex shrink-0 items-center gap-1.5 rounded-full bg-agent-tint px-2 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap text-agent'

/**
 * The prompt box that talks to the agent session: queued prompts strip above, then the prompt,
 * what it is about, Question mode, Recent prompts, Attach, Options and Send. `narrow` puts the
 * scope chip on its own compact row above the icon action row so board names stay readable and
 * touch targets stay 44px on coarse pointers. When `sessionPicker` is given (on the Pages list),
 * it uses the two-part layout with the scope chip, Attach, "Sends to", and Send below the text
 * field. `sessionNote` is off where a session row beside it says the same.
 */
export const AgentComposer = memo(function AgentComposer({
  page,
  scope,
  narrow = false,
  foldQueued = false,
  inlineSession,
  sessionNote = true,
  sessionPicker,
  focusSignal = 0,
  optionsSignal = 0,
  comments,
  scopeOf,
  onEditQueued,
  onDeleteQueued,
  onSent,
  onClearScope,
}: {
  page: string
  scope: ComposerScope
  narrow?: boolean
  /** Fold queued prompts into a single 44px bar on phone until tapped. */
  foldQueued?: boolean
  /** Compact agent session pill rendered alongside the scope chip on narrow phone layouts. */
  inlineSession?: React.ReactNode
  sessionNote?: boolean
  /** Optional "Sends to" session picker placed inside the prompt box. */
  sessionPicker?: React.ReactNode
  focusSignal?: number
  optionsSignal?: number
  /** Page comments used to show queued prompts and recent sent prompts. */
  comments?: readonly Comment[]
  /** Scope label helper for items inside the Recent prompts popover. */
  scopeOf?: ((comment: Comment) => ScopeNames | undefined) | undefined
  /** Edits a queued prompt before the agent claims it. */
  onEditQueued?: ((id: string, body: string, images: string[]) => Promise<void>) | undefined
  /** Removes a queued prompt before the agent claims it. */
  onDeleteQueued?: ((id: string) => Promise<void>) | undefined
  onSent?: (threadId: string | null) => void
  onClearScope?: () => void
}) {
  const { loaded, sessionId, sessions } = useSession()
  const { questionMode, setQuestionMode } = useSettings()
  const interview = questionMode === 'interview'
  const limit = sessions.find((session) => session.id === sessionId)?.limit
  const pasted = usePastedImages([], 'prompt')
  const serverDown = useServerDown()
  const picker = useRef<HTMLInputElement>(null)
  const [text, setText] = useKept('prompt', '')
  const [restored, clearRestored] = useKeptRestored('prompt')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [queuedOpen, setQueuedOpen] = useState(false)
  const [editingQueuedId, setEditingQueuedId] = useState<string | null>(null)
  const [busyQueuedId, setBusyQueuedId] = useState<string | null>(null)
  const [replacedDraft, setReplacedDraft] = useState<string | null>(null)
  const savedDraftRef = useRef<{ text: string; images: string[] }>({ text: '', images: [] })
  const [variants, setVariants] = useKept('prompt:variants', { on: false, chosen: [] as string[] })
  const { chosen } = variants

  const queuedPrompts = useMemo(
    () => (comments ? queuedPromptsOf(comments, page) : []),
    [comments, page],
  )
  const recentPrompts = useMemo(
    () => (comments ? recentPromptsOf(comments, 5) : []),
    [comments],
  )
  const isEditingQueued = editingQueuedId !== null

  useEffect(() => {
    if (queuedPrompts.length === 0 && queuedOpen) setQueuedOpen(false)
  }, [queuedPrompts.length, queuedOpen])

  // If the queued prompt being edited disappears (e.g. claimed while editing), notify and keep text.
  useEffect(() => {
    if (editingQueuedId === null) return
    if (queuedPrompts.some((item) => item.id === editingQueuedId)) return
    setEditingQueuedId(null)
    setError(ALREADY_DELIVERED_MESSAGE)
  }, [editingQueuedId, queuedPrompts])

  const field = useRef<HTMLTextAreaElement>(null)
  const focused = useRef(focusSignal)
  useEffect(() => {
    if (focusSignal === focused.current) return
    focused.current = focusSignal
    field.current?.focus()
  }, [focusSignal])
  const opened = useRef(optionsSignal)
  useEffect(() => {
    if (optionsSignal === opened.current) return
    opened.current = optionsSignal
    setVariants((now) => ({ ...now, on: true }))
    setMenuOpen(true)
  }, [optionsSignal, setVariants])
  const inlinePicker = Boolean(sessionPicker)
  const names = scopeNames(scope)
  const board = scope.kind === 'board' ? scope.name : null
  const generating = !isEditingQueued && variants.on && board !== null
  const ready =
    !serverDown &&
    (isEditingQueued
      ? text.trim() !== '' && pasted.uploading === 0 && !pending
      : generating
        ? canGenerate({ sessionId, presets: chosen.length, pending })
        : canSend({ text, sessionId, uploading: pasted.uploading, pending }))

  const startEditQueued = (item: Comment) => {
    setError(null)
    setReplacedDraft(null)
    setHistoryOpen(false)
    if (editingQueuedId === null) {
      savedDraftRef.current = { text, images: [...pasted.images] }
    }
    setEditingQueuedId(item.id)
    setText(item.body)
    pasted.reset(item.images)
    field.current?.focus()
  }

  const cancelEditQueued = () => {
    setEditingQueuedId(null)
    setText(savedDraftRef.current.text)
    pasted.reset(savedDraftRef.current.images)
    setError(null)
    field.current?.focus()
  }

  const removeQueued = async (item: Comment) => {
    if (!onDeleteQueued || serverDown || busyQueuedId !== null) return
    setBusyQueuedId(item.id)
    setError(null)
    try {
      await onDeleteQueued(item.id)
      if (editingQueuedId === item.id) {
        setEditingQueuedId(null)
        setText(savedDraftRef.current.text)
        pasted.reset(savedDraftRef.current.images)
      }
    } catch (failure) {
      const msg = failure instanceof Error ? failure.message : String(failure)
      setError(isAlreadyDeliveredError(msg) ? ALREADY_DELIVERED_MESSAGE : msg)
    } finally {
      setBusyQueuedId(null)
    }
  }

  const chooseRecentPrompt = (item: Comment) => {
    setHistoryOpen(false)
    setError(null)
    if (editingQueuedId !== null) {
      setEditingQueuedId(null)
    }
    const previous = text
    if (previous.trim() !== '' && previous.trim() !== item.body.trim()) {
      setReplacedDraft(previous)
    } else {
      setReplacedDraft(null)
    }
    setText(item.body)
    field.current?.focus()
  }

  const undoReplacedDraft = () => {
    if (replacedDraft === null) return
    setText(replacedDraft)
    setReplacedDraft(null)
    field.current?.focus()
  }

  const submit = async () => {
    if (!ready) return
    if (isEditingQueued && editingQueuedId !== null) {
      if (!onEditQueued) return
      setPending(true)
      setError(null)
      try {
        await onEditQueued(editingQueuedId, text.trim(), pasted.images)
        setEditingQueuedId(null)
        setText(savedDraftRef.current.text)
        pasted.reset(savedDraftRef.current.images)
      } catch (failure) {
        const msg = failure instanceof Error ? failure.message : String(failure)
        if (isAlreadyDeliveredError(msg)) {
          setEditingQueuedId(null)
          setError(ALREADY_DELIVERED_MESSAGE)
        } else {
          setError(msg)
        }
      } finally {
        setPending(false)
      }
      return
    }
    if (sessionId === null) return
    setPending(true)
    setError(null)
    setReplacedDraft(null)
    try {
      let threadId: string | null = null
      if (generating && board !== null) {
        await postVariants({
          page,
          board,
          presets: chosen,
          note: text.trim(),
          images: pasted.images,
          sessionId,
        })
        pasted.reset([])
        setVariants({ on: false, chosen: [] })
      } else {
        threadId = await sendAsk({
          sessionId,
          page,
          prompt: text.trim(),
          ...(pasted.images.length > 0 ? { images: pasted.images } : {}),
          ...askScope(scope),
        })
        pasted.reset([])
      }
      setText('')
      onSent?.(threadId)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setPending(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    void submit()
  }

  const textarea = (
    <Textarea
      ref={field}
      dir="auto"
      aria-label="Prompt for the agent"
      placeholder={COMPOSER_PLACEHOLDER}
      rows={1}
      maxLength={8000}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={onKeyDown}
      onPaste={pasted.onPaste}
      className={cn(
        FIELD,
        inlinePicker
          ? 'min-h-12 px-4 pt-3.5 pb-2 text-[15px] leading-6 max-sm:text-base max-sm:leading-6'
          : cn('px-3 pt-2.5 pb-2', narrow ? 'min-h-9.5' : 'min-h-14.5'),
      )}
    />
  )
  const fileInput = (
    <input
      ref={picker}
      type="file"
      accept="image/*"
      multiple
      hidden
      onChange={(event) => {
        pasted.addFiles(Array.from(event.target.files ?? []))
        event.target.value = ''
      }}
    />
  )
  const options =
    board !== null ? (
      <OptionsMenu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        enabled={generating}
        onToggle={() => setVariants((now) => ({ ...now, on: !now.on }))}
        chosen={chosen}
        onChoose={(preset) => setVariants((now) => ({ ...now, chosen: togglePreset(now.chosen, preset) }))}
        iconOnly={narrow}
      />
    ) : null
  const sendLabel = isEditingQueued ? 'Save' : generating ? generateLabel(chosen.length) : 'Send'
  const noSession = loaded && sessionId === null
  const sendWord = !narrow || generating || isEditingQueued
  const removeContext =
    onClearScope && names.kind !== 'page'
      ? () => {
          onClearScope()
          field.current?.focus()
        }
      : undefined
  const compactModeButton = (className?: string) => (
    <button
      type="button"
      aria-label={
        interview
          ? 'Question mode: Interview (tap for Auto)'
          : 'Question mode: Auto (tap for Interview)'
      }
      title={
        interview
          ? 'Question mode: Interview (tap for Auto)'
          : 'Question mode: Auto (tap for Interview)'
      }
      aria-pressed={interview}
      disabled={serverDown}
      onClick={() => void setQuestionMode(interview ? 'auto' : 'interview')}
      className={cn(
        QUIET_BUTTON,
        'border disabled:cursor-not-allowed disabled:opacity-50',
        interview
          ? 'border-border-strong bg-accent text-foreground'
          : 'border-transparent text-muted-foreground',
        className,
      )}
    >
      <MessageCircleQuestion size={16} aria-hidden="true" />
    </button>
  )
  const segmentedModeSwitch = (className?: string) => (
    <div
      role="group"
      aria-label="Question mode"
      title="Choose whether the agent picks tradeoffs automatically or interviews first"
      className={cn(
        'inline-flex shrink-0 items-center gap-1 border-0 p-0',
        className,
      )}
    >
      <button
        type="button"
        aria-pressed={!interview}
        disabled={serverDown}
        onClick={() => void setQuestionMode('auto')}
        className={cn(
          'inline-flex h-7 cursor-pointer items-center justify-center rounded-md border-0 px-2 text-xs whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
          !interview
            ? 'bg-control font-semibold text-foreground'
            : 'bg-transparent font-medium text-muted-foreground',
        )}
      >
        Auto
      </button>
      <button
        type="button"
        aria-pressed={interview}
        disabled={serverDown}
        onClick={() => void setQuestionMode('interview')}
        className={cn(
          'inline-flex h-7 cursor-pointer items-center justify-center rounded-md border-0 px-2 text-xs whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
          interview
            ? 'bg-control font-semibold text-foreground'
            : 'bg-transparent font-medium text-muted-foreground',
        )}
      >
        Interview
      </button>
    </div>
  )
  const modeSwitch = narrow ? compactModeButton() : segmentedModeSwitch()
  const historyButton =
    recentPrompts.length > 0 && !inlinePicker ? (
      <Popover open={historyOpen} onOpenChange={setHistoryOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={historyOpen}
            aria-label="Recent prompts"
            title="Recent prompts"
            disabled={isEditingQueued}
            className={cn(
              QUIET_BUTTON,
              'disabled:cursor-not-allowed disabled:opacity-50',
              historyOpen && 'bg-accent text-foreground',
            )}
          >
            <History size={16} aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          dir="ltr"
          lang="en"
          side="top"
          align="start"
          sideOffset={10}
          collisionPadding={12}
          role="menu"
          aria-label="Recent prompts"
          className="flex w-72 max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-[10px] border border-border bg-popover p-0 text-popover-foreground shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 px-2.5 py-2">
            <span className="text-xs font-semibold text-foreground">Recent prompts</span>
            {narrow ? null : (
              <span className="text-[11px] text-muted-foreground">Click to edit and resend</span>
            )}
          </div>
          <div className="flex max-h-60 flex-col overflow-y-auto">
            {recentPrompts.map((item) => {
              const itemScope = scopeOf?.(item)
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => chooseRecentPrompt(item)}
                  className="flex min-h-11 w-full cursor-pointer flex-col items-stretch justify-center gap-0.5 border-0 border-t border-border bg-transparent px-2.5 py-1.5 text-start text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span className="flex min-w-0 items-center gap-1 font-medium">
                      {itemScope ? <ScopeLabel scope={itemScope} max={1} /> : <span>Prompt</span>}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatAge(item.createdAt)}</span>
                  </span>
                  <span dir="auto" className="truncate text-[13px] leading-[18px] text-foreground">
                    {item.body}
                  </span>
                </button>
              )
            })}
          </div>
        </PopoverContent>
      </Popover>
    ) : null
  const attach = (
    <>
      {fileInput}
      <button
        type="button"
        aria-label="Attach images"
        title="Attach images (or paste them)"
        disabled={serverDown}
        onClick={() => picker.current?.click()}
        className={cn(QUIET_BUTTON, 'disabled:cursor-not-allowed disabled:opacity-50')}
      >
        <ImagePlus size={16} aria-hidden="true" />
        {narrow ? null : (
          <span className={inlinePicker ? 'hidden sm:inline' : undefined}>Attach</span>
        )}
      </button>
    </>
  )
  const send = (
    <Button
      size="sm"
      aria-label={sendLabel}
      disabled={!ready}
      pending={pending}
      onClick={() => void submit()}
      className={cn(
        'h-8 shrink-0 gap-1.5 rounded-sm text-[13px] font-medium pointer-coarse:h-11',
        sendWord || inlinePicker ? 'ps-3 pe-2.5' : 'w-8 px-0 pointer-coarse:w-11',
        !inlinePicker && 'ms-auto',
      )}
    >
      {sendWord || inlinePicker ? <span>{sendLabel}</span> : null}
      {isEditingQueued ? (
        <Check size={16} aria-hidden="true" className="size-4" />
      ) : (
        <ArrowUp size={16} aria-hidden="true" className="size-4" />
      )}
    </Button>
  )
  const strip = (
    <ImageStrip
      images={pasted.images}
      uploading={pasted.uploading}
      message={pasted.message}
      onRemove={pasted.remove}
    />
  )
  const hasStrip = pasted.images.length > 0 || pasted.uploading > 0 || Boolean(pasted.message)

  const restoredRow =
    restored && text.trim() !== '' && !isEditingQueued && replacedDraft === null ? (
      <div className="flex items-center justify-between gap-2 px-3 pt-2 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <History size={12} aria-hidden="true" />
          Restored after reload
        </span>
        <button
          type="button"
          onClick={() => {
            setText('')
            clearRestored()
          }}
          className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-medium text-muted-foreground hover:text-foreground pointer-coarse:min-h-11 pointer-coarse:px-2"
        >
          Clear
        </button>
      </div>
    ) : null

  const replacedRow =
    replacedDraft !== null && !isEditingQueued ? (
      <div
        role="status"
        className="flex items-center justify-between gap-2 border-b border-border bg-secondary px-3 py-1 text-[11px] text-muted-foreground first:rounded-t-[11px]"
      >
        <span>Replaced your draft.</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={undoReplacedDraft}
            className="cursor-pointer rounded border-0 bg-transparent px-1.5 py-0.5 text-[11px] font-semibold text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11 pointer-coarse:px-2.5"
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss undo notice"
            onClick={() => setReplacedDraft(null)}
            className="inline-flex size-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:size-11"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      </div>
    ) : null

  const editingHeader = isEditingQueued ? (
    <div className="flex items-center justify-between gap-2 rounded-t-[11px] border-b border-border bg-agent-tint ps-3 pe-1.5 py-1">
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-agent">
        <Pencil size={12} aria-hidden="true" />
        Editing queued prompt
      </span>
      <button
        type="button"
        onClick={cancelEditQueued}
        className="inline-flex h-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent px-2 text-xs font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:h-11 pointer-coarse:px-3"
      >
        Cancel
      </button>
    </div>
  ) : null

  const queuedActions = (item: Comment) => (
    <div className="flex shrink-0 items-center gap-0.5">
      {onEditQueued ? (
        <button
          type="button"
          aria-label="Edit queued prompt"
          title="Edit queued prompt"
          disabled={serverDown || busyQueuedId !== null}
          onClick={() => startEditQueued(item)}
          className={QUEUED_ROW_BTN}
        >
          <Pencil size={14} aria-hidden="true" />
          {narrow ? null : <span>Edit</span>}
        </button>
      ) : null}
      {onDeleteQueued ? (
        <button
          type="button"
          aria-label="Remove queued prompt"
          title="Remove queued prompt"
          disabled={serverDown || busyQueuedId !== null}
          onClick={() => void removeQueued(item)}
          className={QUEUED_ROW_BTN}
        >
          <X size={14} aria-hidden="true" />
          {narrow ? null : <span>Remove</span>}
        </button>
      ) : null}
    </div>
  )

  const queuedStrip =
    !inlinePicker && queuedPrompts.length > 0 && !isEditingQueued ? (
      foldQueued && !queuedOpen ? (
        <button
          type="button"
          aria-expanded={false}
          aria-label={`${queuedPrompts.length} queued, tap to review`}
          onClick={() => setQueuedOpen(true)}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-border bg-panel px-3 text-start text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className="flex min-w-0 items-center gap-2 text-xs">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-agent" />
            <span className="shrink-0 font-semibold tabular-nums">{queuedPrompts.length} queued</span>
            <span className="truncate text-muted-foreground">Tap to review</span>
          </span>
          <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
        </button>
      ) : (
        <div
          role="region"
          aria-label="Queued prompts"
          className="flex flex-col overflow-hidden rounded-[10px] border border-border bg-panel"
        >
          {foldQueued ? (
            <button
              type="button"
              aria-expanded={true}
              onClick={() => setQueuedOpen(false)}
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 border-0 bg-secondary px-3 text-start text-xs text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <span className={QUEUED_BADGE}>
                <Clock size={11} strokeWidth={2.2} aria-hidden="true" />
                {queuedPrompts.length} Queued
              </span>
              <span className="text-[11px] font-medium text-muted-foreground">Hide</span>
            </button>
          ) : null}
          {!foldQueued && queuedPrompts.length === 1 ? (
            <div className="flex items-center gap-2 py-1 ps-2.5 pe-1">
              <span className={QUEUED_BADGE}>
                <Clock size={11} strokeWidth={2.2} aria-hidden="true" />
                1 Queued
              </span>
              <span
                dir="auto"
                title={queuedPrompts[0]!.body}
                className="min-w-0 flex-1 truncate text-[13px] leading-[18px] text-foreground"
              >
                {queuedPrompts[0]!.body}
              </span>
              {queuedActions(queuedPrompts[0]!)}
            </div>
          ) : (
            <>
              {foldQueued ? null : (
                <div className="flex items-center justify-between gap-2 bg-secondary px-2.5 py-1.5">
                  <span className={QUEUED_BADGE}>
                    <Clock size={11} strokeWidth={2.2} aria-hidden="true" />
                    {queuedPrompts.length} Queued
                  </span>
                  {narrow ? null : (
                    <span className="text-[11px] text-muted-foreground">
                      Sends when the agent is free
                    </span>
                  )}
                </div>
              )}
              <div className="flex max-h-[114px] flex-col overflow-y-auto pointer-coarse:max-h-[160px]">
                {queuedPrompts.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-1.5 border-t border-border py-1 ps-2.5 pe-1"
                  >
                    <span
                      dir="auto"
                      title={item.body}
                      className="min-w-0 flex-1 truncate text-[13px] leading-[18px] text-foreground"
                    >
                      {item.body}
                    </span>
                    {queuedActions(item)}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )
    ) : null

  return (
    <div dir="ltr" lang="en" className="flex flex-col gap-1.5">
      {queuedStrip}
      <section
        aria-label="Ask the agent"
        className={cn(
          'flex flex-col rounded-xl border bg-background',
          isEditingQueued ? 'border-agent' : 'border-border-strong focus-within:border-ring',
        )}
      >
        {editingHeader}
        {replacedRow}
        {restoredRow}
        {inlinePicker ? (
          <>
            {textarea}
            {hasStrip ? <div className="flex flex-col gap-1.5 px-4 pt-1 pb-2">{strip}</div> : null}
            <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
              <span className="ms-2 flex shrink-0 items-center">
                <ScopeChip scope={names} />
              </span>
              {compactModeButton('inline-flex sm:hidden')}
              {segmentedModeSwitch('hidden sm:inline-flex')}
              {attach}
              <span className="flex-1" />
              <div className="order-3 flex w-full min-w-0 items-center gap-2 border-t border-border pt-2 text-xs text-muted-foreground sm:order-none sm:w-auto sm:border-t-0 sm:pt-0">
                <span className="shrink-0">Sends to</span>
                <div className="min-w-0 flex-1 sm:w-60 sm:flex-none">{sessionPicker}</div>
              </div>
              {send}
            </div>
          </>
        ) : narrow ? (
          <>
            {textarea}
            {hasStrip ? <div className="flex flex-col gap-1.5 px-3 pt-1.5 pb-2">{strip}</div> : null}
            <div
              role="group"
              aria-label={`Ask about ${names.names.join(', ')}`}
              className="flex min-w-0 items-center justify-between gap-1.5 px-2 pb-1"
            >
              <div className="flex min-w-0 flex-1 items-center">
                <ScopeChip scope={names} max={1} large onRemove={removeContext} />
              </div>
              {inlineSession ? <div className="flex min-w-0 max-w-[55%] shrink items-center">{inlineSession}</div> : null}
            </div>
            <div className="flex flex-nowrap items-center gap-1 px-1.5 pb-1.5">
              {modeSwitch}
              {historyButton}
              {attach}
              {options}
              {send}
            </div>
          </>
        ) : (
          <>
            {textarea}
            {hasStrip ? <div className="flex flex-col gap-1.5 px-3 pt-1.5 pb-2">{strip}</div> : null}
            <div className="flex flex-wrap items-center gap-2 px-1.5 pb-1.5">
              <div
                role="group"
                aria-label={`Ask about ${names.names.join(', ')}`}
                className="flex min-w-24 flex-[1_1_6rem] items-center gap-1.5"
              >
                <ScopeChip scope={names} max={2} large onRemove={removeContext} />
              </div>
              {modeSwitch}
              {historyButton}
              {attach}
              {options}
              {send}
            </div>
          </>
        )}
      </section>
      <OfflineNote className="px-1">
        {text.trim() === ''
          ? 'irsim is not answering. Send and Attach are off.'
          : 'Your text stays in this browser. You can send it when irsim runs again.'}
      </OfflineNote>
      {noSession && sessionNote && !serverDown ? (
        <p role="status" className="m-0 px-1 text-xs text-muted-foreground">
          {NO_SESSION_HINT}
        </p>
      ) : null}
      {limit && !serverDown ? (
        <p role="status" className="m-0 px-1 text-xs text-warning-foreground">
          {composerLimitText(limit)}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 px-1 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
})
