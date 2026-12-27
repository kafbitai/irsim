'use client'

import { ArrowUp } from 'lucide-react'
import { type KeyboardEvent, memo, useEffect, useRef, useState } from 'react'
import { PRESETS } from '../lib/variant-presets'
import { Button, Textarea, cn } from '../ui'
import { ChevronDown, ImagePlus, Sparkles } from '../ui/icons'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/ui/popover'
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
  SEND_HINT,
} from './composer-model'
import { projectUrl } from './project'
import { useServerDown } from './use-server-status'
import { useKept } from './kept-drafts'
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
}: {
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
          className={cn(QUIET_BUTTON, open && 'bg-accent text-foreground')}
        >
          Options
          <ChevronDown size={14} aria-hidden="true" />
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
 * The prompt box that talks to the agent session: what the prompt is about, the prompt, then Attach
 * and Send. `slim` is one line. `sessionNote` is off where a session row beside it says the same.
 */
export const AgentComposer = memo(function AgentComposer({
  page,
  scope,
  size = 'hero',
  narrow = false,
  sessionNote = true,
  sessionPicker,
  focusSignal = 0,
  optionsSignal = 0,
  onSent,
}: {
  page: string
  scope: ComposerScope
  size?: 'hero' | 'slim'
  narrow?: boolean
  sessionNote?: boolean
  /** Optional "Sends to" session picker placed inside the prompt box. */
  sessionPicker?: React.ReactNode
  focusSignal?: number
  optionsSignal?: number
  onSent?: (threadId: string | null) => void
}) {
  const { loaded, sessionId, sessions } = useSession()
  const limit = sessions.find((session) => session.id === sessionId)?.limit
  const pasted = usePastedImages([], 'prompt')
  const serverDown = useServerDown()
  const picker = useRef<HTMLInputElement>(null)
  const [text, setText] = useKept('prompt', '')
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
  const slim = size === 'slim'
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
        slim
          ? 'min-h-5 min-w-0 flex-1 overflow-hidden p-0 text-ellipsis max-sm:min-h-9 max-sm:max-h-14'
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
      />
    ) : null
  const sendLabel = generating ? generateLabel(chosen.length) : 'Send'
  const noSession = loaded && sessionId === null
  const attachWord = !slim && !(narrow && board !== null)
  const attach = (
    <>
      {fileInput}
      <button
        type="button"
        aria-label="Attach images"
        title="Attach images (or paste them)"
        onClick={() => picker.current?.click()}
        className={QUIET_BUTTON}
      >
        <ImagePlus size={16} aria-hidden="true" />
        {attachWord ? <span>Attach</span> : null}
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
        'h-8 shrink-0 gap-1.5 rounded-lg text-[13px] font-medium pointer-coarse:h-11',
        slim ? 'w-8 p-0 pointer-coarse:w-11' : 'ps-3 pe-2.5',
      )}
    >
      {slim ? null : <span>{sendLabel}</span>}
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

  return (
    <div dir="ltr" lang="en" className="flex flex-col gap-1.5">
      <section
        aria-label="Ask the agent"
        className={cn(
          'rounded-xl border border-border-strong bg-background focus-within:border-ring',
          slim
            ? 'flex min-h-11 flex-col gap-1.5 py-[5px] ps-3 pe-1.5 sm:flex-row sm:items-center'
            : 'flex flex-col',
        )}
      >
        {slim ? (
          <>
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <Sparkles size={16} aria-hidden="true" className="shrink-0" />
              <span
                className={cn(
                  'me-1 ms-0.5 max-w-[45%] shrink-0 items-center gap-1.5',
                  scope.kind === 'none' ? 'hidden sm:flex' : 'flex',
                )}
              >
                <ScopeChip scope={names} />
              </span>
              {textarea}
              {attach}
              {send}
            </div>
            {sessionPicker ? (
              <div className="flex min-w-0 items-center gap-2 border-t border-border pt-1.5 pe-1.5 pb-0.5 text-xs text-muted-foreground sm:w-auto sm:shrink-0 sm:border-t-0 sm:border-s sm:pt-0 sm:ps-2.5 sm:pe-1 sm:pb-0">
                <span className="shrink-0">Sends to</span>
                <div className="min-w-0 flex-1 sm:w-60 sm:flex-none">{sessionPicker}</div>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div className="flex min-h-8.5 min-w-0 items-center gap-1.5 rounded-t-[11px] border-b border-border bg-secondary px-2.5 py-[5px]">
              <Sparkles size={14} aria-hidden="true" className="shrink-0" />
              <span className="shrink-0 text-xs text-muted-foreground">Ask about</span>
              <ScopeChip scope={names} />
            </div>
            {textarea}
            {hasStrip ? <div className="flex flex-col gap-1.5 px-3 pt-1.5 pb-2">{strip}</div> : null}
            <div className="flex flex-wrap items-center gap-1 px-1.5 pb-1.5">
              {attach}
              {options}
              {sessionPicker ? (
                <div className="flex min-w-0 flex-1 items-center justify-end gap-2 px-1 text-xs text-muted-foreground">
                  <span className="shrink-0">Sends to</span>
                  <div className="min-w-0 max-w-56 flex-1">{sessionPicker}</div>
                </div>
              ) : (
                <span className="me-1 min-w-0 flex-1 truncate text-end text-xs text-muted-foreground">
                  {!narrow && !noSession && scope.kind === 'none' ? SEND_HINT : null}
                </span>
              )}
              {send}
            </div>
          </>
        )}
      </section>
      {slim && hasStrip ? strip : null}
      {serverDown && !slim && text.trim() !== '' ? (
        <p role="status" className="m-0 px-1 text-xs text-muted-foreground">
          Your text stays here. You can send it when irsim runs again.
        </p>
      ) : null}
      {noSession && sessionNote && !slim && !serverDown ? (
        <p role="status" className="m-0 px-1 text-xs text-muted-foreground">
          {NO_SESSION_HINT}
        </p>
      ) : null}
      {limit && !slim && !serverDown ? (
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
