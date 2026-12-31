import { IMAGE_ID, imagePath } from './comment-images'
import type { NewComment } from './comments-store'
import type { CommentView, QuestionAnswer, QuestionItem } from './comments-types'

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== ''

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isLine = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0

export const bad = (message: string): Response => Response.json({ error: message }, { status: 400 })

export const readBody = async (request: Request): Promise<Record<string, unknown> | Response> => {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return bad('body is not valid JSON')
  }
  return isRecord(body) ? body : bad('body must be an object')
}

export const MAX_IMAGES = 4

export const parseImages = (value: unknown): string[] | string => {
  if (value === undefined) return []
  if (
    !Array.isArray(value) ||
    value.length > MAX_IMAGES ||
    !value.every((id) => typeof id === 'string' && IMAGE_ID.test(id))
  ) {
    return `images must be up to ${MAX_IMAGES} image ids`
  }
  return [...new Set(value as string[])]
}

export const hasUnknownImage = async (ids: string[]): Promise<boolean> =>
  (await Promise.all(ids.map(imagePath))).some((path) => path === null)

const MAX_PRESET = 32
const OP_ID = /^[A-Za-z0-9._:-]{1,128}$/

export const parseOpId = (value: unknown): string | undefined | { error: string } => {
  if (value === undefined) return undefined
  if (typeof value === 'string' && OP_ID.test(value)) return value
  return { error: 'opId must be a short identifier' }
}

const parseView = (value: unknown): CommentView | string | undefined => {
  if (value === undefined) return undefined
  if (
    !isRecord(value) ||
    !isNumber(value.width) ||
    !isNumber(value.height) ||
    !isNumber(value.scrollX) ||
    !isNumber(value.scrollY) ||
    value.width <= 0 ||
    value.height <= 0 ||
    value.scrollY < 0 ||
    typeof value.preset !== 'string' ||
    value.preset === '' ||
    value.preset.length > MAX_PRESET
  ) {
    return 'view must hold width, height, preset, scrollX and scrollY'
  }
  return {
    width: Math.round(value.width),
    height: Math.round(value.height),
    preset: value.preset,
    scrollX: Math.round(value.scrollX),
    scrollY: Math.round(value.scrollY),
  }
}

export const MAX_QUESTIONS = 12
const MAX_OPTIONS = 8
const MAX_QUESTION_TEXT = 500
const MAX_OPTION_LABEL = 160
const MAX_ANSWER_TEXT = 1000

/** Parses a list of structured questions sent by an agent. Always normalized without answers/status. */
export const parseQuestions = (value: unknown): QuestionItem[] | string | undefined => {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_QUESTIONS) {
    return `questions must be an array of 1 to ${MAX_QUESTIONS} items`
  }
  const seenIds = new Set<string>()
  const parsed: QuestionItem[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return 'each question must be an object'
    const { id, prompt, options, allowFreeText } = entry
    if (!isText(id) || id.length > 64) return 'each question needs a short id'
    const trimmedId = id.trim()
    if (seenIds.has(trimmedId)) return `duplicate question id: ${trimmedId}`
    seenIds.add(trimmedId)
    if (!isText(prompt) || prompt.length > MAX_QUESTION_TEXT) {
      return `each question needs a prompt of up to ${MAX_QUESTION_TEXT} characters`
    }
    if (!Array.isArray(options) || options.length > MAX_OPTIONS) {
      return `question options must be an array of up to ${MAX_OPTIONS} items`
    }
    const seenOpts = new Set<string>()
    const parsedOpts: QuestionItem['options'] = []
    let recommendedCount = 0
    for (const opt of options) {
      if (!isRecord(opt)) return 'each option must be an object'
      if (!isText(opt.id) || opt.id.length > 64) return 'each option needs a short id'
      const trimmedOptId = opt.id.trim()
      if (seenOpts.has(trimmedOptId)) return `duplicate option id: ${trimmedOptId}`
      seenOpts.add(trimmedOptId)
      if (!isText(opt.label) || opt.label.length > MAX_OPTION_LABEL) {
        return `each option needs a label of up to ${MAX_OPTION_LABEL} characters`
      }
      if (opt.recommended !== undefined && typeof opt.recommended !== 'boolean') {
        return 'option recommended must be a boolean'
      }
      if (opt.recommended) recommendedCount += 1
      if (recommendedCount > 1) return 'a question can have at most one recommended option'
      parsedOpts.push({
        id: trimmedOptId,
        label: opt.label.trim(),
        ...(opt.recommended ? { recommended: true } : {}),
      })
    }
    if (allowFreeText !== undefined && typeof allowFreeText !== 'boolean') {
      return 'allowFreeText must be a boolean'
    }
    parsed.push({
      id: trimmedId,
      prompt: prompt.trim(),
      options: parsedOpts,
      ...(allowFreeText !== undefined ? { allowFreeText } : {}),
    })
  }
  return parsed
}

/** Parses user answers submitted for a waiting question batch. */
export const parseQuestionAnswers = (value: unknown): QuestionAnswer[] | string | undefined => {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_QUESTIONS) {
    return `answers must be an array of 1 to ${MAX_QUESTIONS} items`
  }
  const seen = new Set<string>()
  const parsed: QuestionAnswer[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return 'each answer must be an object'
    const { questionId, optionId, text, skipped } = entry
    if (!isText(questionId) || questionId.length > 64) return 'each answer needs a questionId'
    const trimmedQuestionId = questionId.trim()
    if (seen.has(trimmedQuestionId)) return `duplicate answer for question: ${trimmedQuestionId}`
    seen.add(trimmedQuestionId)
    if (optionId !== undefined && (!isText(optionId) || optionId.length > 64)) {
      return 'optionId must be text'
    }
    if (text !== undefined && (typeof text !== 'string' || text.length > MAX_ANSWER_TEXT)) {
      return `answer text must be up to ${MAX_ANSWER_TEXT} characters`
    }
    if (skipped !== undefined && typeof skipped !== 'boolean') {
      return 'skipped must be a boolean'
    }
    parsed.push({
      questionId: trimmedQuestionId,
      ...(optionId !== undefined ? { optionId: optionId.trim() } : {}),
      ...(text !== undefined && text.trim() !== '' ? { text: text.trim() } : {}),
      ...(skipped ? { skipped: true } : {}),
    })
  }
  return parsed
}

export const parseNewComment = (body: Record<string, unknown>): NewComment | string => {
  const { page, board, file, line, element, rect } = body
  if (!isText(page) || !isText(board) || !isText(file)) return 'page, board and file must be text'
  if (!isLine(line)) return 'line must be an integer of 0 or more'
  if (!isText(body.body)) return 'body must be text'
  if (
    !isRecord(element) ||
    typeof element.tag !== 'string' ||
    typeof element.path !== 'string' ||
    typeof element.text !== 'string'
  ) {
    return 'element must hold tag, path and text'
  }
  if (
    !isRecord(rect) ||
    !isNumber(rect.x) ||
    !isNumber(rect.y) ||
    !isNumber(rect.width) ||
    !isNumber(rect.height)
  ) {
    return 'rect must hold x, y, width and height'
  }
  const images = parseImages(body.images)
  if (typeof images === 'string') return images
  const view = parseView(body.view)
  if (typeof view === 'string') return view
  const opId = parseOpId(body.opId)
  if (typeof opId === 'object') return opId.error
  return {
    page,
    board,
    file,
    line,
    element: { tag: element.tag, path: element.path, text: element.text },
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    body: body.body,
    images,
    ...(view ? { view } : {}),
    ...(opId ? { opId } : {}),
  }
}
