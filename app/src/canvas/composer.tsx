'use client'

import { OfflineNote } from './offline-note'
import { ArrowUp, History } from 'lucide-react'
import { type KeyboardEvent, memo, useEffect, useRef, useState } from 'react'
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
  COMPOSER_PLACEHOLDER,
  type ComposerScope,
  askScope,
  canGenerate,
  canSend,
  NO_SESSION_HINT,
  scopeNames,
} from './composer-model'
import { projectUrl } from './project'
import { useServerDown } from './use-server-status'
import { useKept, useKeptRestored } from './kept-drafts'
import { ScopeChip } from './scope-names'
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

/**
 * The prompt box that talks to the agent session: the prompt, then what it is about, Attach,
 * Options and Send. `narrow` shows one name and icon buttons, and Send keeps its label while it
 * generates variants. When `sessionPicker` is given (on the Pages list), it uses the two-part layout
 * with the scope chip, Attach, "Sends to", and Send below the text field (and "Sends to" on its own
 * bottom row on narrow screens). `sessionNote` is off where a session row beside it says the same.
 */
export const AgentComposer = memo(function AgentComposer({
  page,
  scope,
  narrow = false,
  sessionNote = true,
  sessionPicker,
  focusSignal = 0,
  optionsSignal = 0,
  onSent,
  onClearScope,
}: {
  page: string
  scope: ComposerScope
  narrow?: boolean
  sessionNote?: boolean
  /** Optional "Sends to" session picker placed inside the prompt box. */
  sessionPicker?: React.ReactNode
  focusSignal?: number
  optionsSignal?: number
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
  const [variants, setVariants] = useKept('prompt:variants', { on: false, chosen: [] as string[] })
  const { chosen } = variants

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
  const generating = variants.on && board !== null
  const ready =
    !serverDown &&
    (generating
      ? canGenerate({ sessionId, presets: chosen.length, pending })
      : canSend({ text, sessionId, uploading: pasted.uploading, pending }))

  const submit = async () => {
    if (!ready || sessionId === null) return
    setPending(true)
    setError(null)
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
  const sendLabel = generating ? generateLabel(chosen.length) : 'Send'
  const noSession = loaded && sessionId === null
  const sendWord = !narrow || generating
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
        'inline-flex shrink-0 items-center rounded-lg border border-border bg-secondary p-0.5',
        className,
      )}
    >
      <button
        type="button"
        aria-pressed={!interview}
        disabled={serverDown}
        onClick={() => void setQuestionMode('auto')}
        className={cn(
          'inline-flex h-[26px] cursor-pointer items-center justify-center rounded-[6px] border px-2 text-xs whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
          !interview
            ? 'border-border-strong bg-card font-semibold text-foreground'
            : 'border-transparent bg-transparent font-medium text-muted-foreground',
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
          'inline-flex h-[26px] cursor-pointer items-center justify-center rounded-[6px] border px-2 text-xs whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
          interview
            ? 'border-border-strong bg-card font-semibold text-foreground'
            : 'border-transparent bg-transparent font-medium text-muted-foreground',
        )}
      >
        Interview
      </button>
    </div>
  )
  const modeSwitch = narrow ? compactModeButton() : segmentedModeSwitch()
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
      <ArrowUp size={16} aria-hidden="true" className="size-4" />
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
    restored && text.trim() !== '' ? (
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
          className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          Clear
        </button>
      </div>
    ) : null

  return (
    <div dir="ltr" lang="en" className="flex flex-col gap-1.5">
      <section
        aria-label="Ask the agent"
        className="flex flex-col rounded-xl border border-border-strong bg-background focus-within:border-ring"
      >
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
                <ScopeChip scope={names} max={narrow ? 1 : 2} large fill={narrow} onRemove={removeContext} />
              </div>
              {modeSwitch}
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
