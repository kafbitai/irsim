'use client'

import { useState } from 'react'
import { Button, Input, cn } from '../../ui'
import { useServerDown } from '../use-server-status'
import type { QuestionAnswer, QuestionBatch, QuestionItem } from './types'

type DraftAnswer = {
  optionId?: string | undefined
  customOpen: boolean
  customText: string
  skipped: boolean
}

const initialDrafts = (questions: QuestionItem[]): Record<string, DraftAnswer> => {
  const out: Record<string, DraftAnswer> = {}
  for (const q of questions) {
    const recommended = q.options.find((opt) => opt.recommended)
    out[q.id] = {
      optionId: recommended?.id,
      customOpen: false,
      customText: '',
      skipped: false,
    }
  }
  return out
}

const answerLabel = (question: QuestionItem, answer?: QuestionAnswer): { text: string; skipped: boolean } => {
  if (!answer || answer.skipped) return { text: 'Skipped', skipped: true }
  if (answer.text) return { text: answer.text, skipped: false }
  if (answer.optionId) {
    const found = question.options.find((opt) => opt.id === answer.optionId)
    return { text: found?.label ?? answer.optionId, skipped: false }
  }
  return { text: 'Skipped', skipped: true }
}

export const formatAnswersSummary = (questions: QuestionItem[], answers: QuestionAnswer[]): string =>
  questions
    .map((q, index) => {
      const answer = answers.find((a) => a.questionId === q.id)
      const { text } = answerLabel(q, answer)
      return `${index + 1}. ${q.prompt} ${text}`
    })
    .join('\n')

type Props = {
  batch: QuestionBatch
  replyAt: string
  disabled?: boolean
  onSubmit: (replyAt: string, body: string, answers: QuestionAnswer[]) => Promise<void>
}

/** Interactive question card for waiting batches, or compact read-only summary when answered. */
export function QuestionCard({ batch, replyAt, disabled = false, onSubmit }: Props) {
  const serverDown = useServerDown()
  const [drafts, setDrafts] = useState<Record<string, DraftAnswer>>(() => initialDrafts(batch.questions))
  const [busy, setBusy] = useState(false)

  if (batch.status === 'answered') {
    return (
      <div className="flex flex-col gap-1.5">
        <p className="m-0 px-0.5 text-xs font-medium text-muted-foreground">Asked questions</p>
        <section
          aria-label="Asked questions"
          className="flex flex-col overflow-hidden rounded-[10px] border border-border bg-card"
        >
          {batch.questions.map((question, index) => {
            const answer = batch.answers?.find((item) => item.questionId === question.id)
            const shown = answerLabel(question, answer)
            return (
              <div
                key={question.id}
                className={cn(
                  'flex flex-col gap-1 px-3 py-2.5',
                  index > 0 && 'border-t border-border',
                )}
              >
                <p className="m-0 text-xs leading-4 text-muted-foreground">{question.prompt}</p>
                <p
                  className={cn(
                    'm-0 text-[13px] leading-[18px]',
                    shown.skipped
                      ? 'font-normal italic text-muted-foreground'
                      : 'font-semibold text-foreground',
                  )}
                >
                  {shown.text}
                </p>
              </div>
            )
          })}
        </section>
      </div>
    )
  }

  const update = (id: string, patch: Partial<DraftAnswer>) =>
    setDrafts((current) => ({
      ...current,
      [id]: { ...(current[id] ?? { customOpen: false, customText: '', skipped: false }), ...patch },
    }))

  const submit = async () => {
    if (disabled || serverDown || busy) return
    const answers: QuestionAnswer[] = batch.questions.map((q) => {
      const draft = drafts[q.id]
      if (!draft || draft.skipped) return { questionId: q.id, skipped: true }
      const trimmed = draft.customText.trim()
      if (draft.customOpen && trimmed !== '') {
        return { questionId: q.id, text: trimmed }
      }
      if (draft.optionId) {
        return { questionId: q.id, optionId: draft.optionId }
      }
      return { questionId: q.id, skipped: true }
    })
    const summary = formatAnswersSummary(batch.questions, answers)
    setBusy(true)
    try {
      await onSubmit(replyAt, summary, answers)
    } finally {
      setBusy(false)
    }
  }

  const controlsDisabled = disabled || serverDown || busy

  return (
    <div className="flex flex-col gap-1.5">
      <p className="m-0 px-0.5 text-xs font-medium text-muted-foreground">Asking questions</p>
      <section
        aria-label="Asking questions"
        className="flex flex-col overflow-hidden rounded-[10px] border border-border bg-card"
      >
        {batch.questions.map((question, index) => {
          const draft = drafts[question.id] ?? { customOpen: false, customText: '', skipped: false }
          const canFreeText = question.allowFreeText !== false
          return (
            <div
              key={question.id}
              className={cn(
                'flex flex-col gap-2 px-3 py-2.5',
                index > 0 && 'border-t border-border',
              )}
            >
              <p
                className={cn(
                  'm-0 text-[13px] leading-[18px] font-medium pointer-coarse:text-sm pointer-coarse:leading-5',
                  draft.skipped ? 'text-muted-foreground' : 'text-foreground',
                )}
              >
                {question.prompt}
              </p>

              {draft.skipped ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] text-muted-foreground">Skipped</span>
                  <button
                    type="button"
                    disabled={controlsDisabled}
                    onClick={() => update(question.id, { skipped: false })}
                    className="inline-flex min-h-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-transparent px-2.5 text-xs font-medium text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11"
                  >
                    Undo
                  </button>
                </div>
              ) : (
                <>
                  {question.options.length > 0 ? (
                    <div role="radiogroup" aria-label={question.prompt} className="flex flex-col gap-2">
                      {question.options.map((opt) => {
                        const checked = !draft.customOpen && draft.optionId === opt.id
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            disabled={controlsDisabled}
                            onClick={() =>
                              update(question.id, { optionId: opt.id, customOpen: false, skipped: false })
                            }
                            className={cn(
                              'flex w-full cursor-pointer flex-col items-stretch gap-1 rounded-lg border px-2.5 py-2 text-left text-[13px] leading-[18px] text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:text-sm',
                              checked ? 'border-ring bg-secondary' : 'border-border bg-transparent',
                            )}
                          >
                            <span className="flex w-full items-center gap-2">
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'inline-flex size-4 shrink-0 rounded-full box-border',
                                  checked
                                    ? 'border-[5px] border-primary bg-card'
                                    : 'border-[1.5px] border-input bg-transparent',
                                )}
                              />
                              <span className={cn('min-w-0 flex-1 wrap-break-word', checked && 'font-semibold')}>
                                {opt.label}
                              </span>
                            </span>
                            {opt.recommended ? (
                              <span className="ms-6 inline-flex h-5 shrink-0 self-start items-center rounded-full bg-info px-[7px] text-xs font-medium whitespace-nowrap text-info-foreground">
                                Recommended
                              </span>
                            ) : null}
                          </button>
                        )
                      })}
                    </div>
                  ) : null}

                  {canFreeText && draft.customOpen ? (
                    <Input
                      type="text"
                      aria-label={`Other answer for ${question.prompt}`}
                      placeholder="Type your answer"
                      value={draft.customText}
                      disabled={controlsDisabled}
                      onChange={(event) => update(question.id, { customText: event.target.value })}
                      className="min-h-9 rounded-lg border-ring bg-background px-2.5 text-[13px] pointer-coarse:min-h-11 pointer-coarse:text-base"
                    />
                  ) : null}

                  <div className="flex items-center justify-between gap-2">
                    {canFreeText ? (
                      <button
                        type="button"
                        aria-pressed={draft.customOpen}
                        disabled={controlsDisabled}
                        onClick={() => update(question.id, { customOpen: !draft.customOpen })}
                        className={cn(
                          'inline-flex min-h-7 cursor-pointer items-center rounded-md border px-2.5 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11',
                          draft.customOpen
                            ? 'border-ring bg-secondary text-foreground'
                            : 'border-border bg-transparent text-muted-foreground',
                        )}
                      >
                        Other answer
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      disabled={controlsDisabled}
                      onClick={() => update(question.id, { skipped: true })}
                      className="inline-flex min-h-7 cursor-pointer items-center rounded-md border border-border bg-transparent px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11"
                    >
                      Skip
                    </button>
                  </div>
                </>
              )}
            </div>
          )
        })}

        <div className="flex flex-col gap-1.5 border-t border-border bg-surface px-3 py-2.5">
          <Button
            size="sm"
            disabled={controlsDisabled}
            pending={busy}
            onClick={() => void submit()}
            className="min-h-[34px] w-full rounded-lg text-[13px] font-semibold pointer-coarse:min-h-11 pointer-coarse:text-sm"
          >
            Send answers
          </Button>
          <p className="m-0 text-xs leading-4 text-muted-foreground">
            Preselected answers are not sent until you click Send.
          </p>
        </div>
      </section>
    </div>
  )
}
