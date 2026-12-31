import {
  bad,
  hasUnknownImage,
  isText,
  parseImages,
  parseOpId,
  parseQuestionAnswers,
  parseQuestions,
  readBody,
} from '../../../../../lib/comments-input'
import { addReply } from '../../../../../lib/comments-store'
import { cancelResetWake, wakeForQueued } from '../../../../../lib/wake-codex'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const body = await readBody(request)
  if (body instanceof Response) return body
  const { author } = body
  if (author !== 'claude' && author !== 'user') return bad('author must be claude or user')
  const questions = author === 'claude' ? parseQuestions(body.questions) : undefined
  if (typeof questions === 'string') return bad(questions)
  if (author === 'claude' && body.answers !== undefined) {
    return bad('an agent reply cannot submit answers')
  }
  if (author === 'claude' && body.replyAt !== undefined) {
    return bad('an agent reply cannot mark a question batch answered')
  }
  const answers = author === 'user' ? parseQuestionAnswers(body.answers) : undefined
  if (typeof answers === 'string') return bad(answers)
  const replyAt = author === 'user' && isText(body.replyAt) ? body.replyAt.trim() : undefined
  if (answers && !replyAt) return bad('replyAt is required when submitting answers')
  const fallbackBody = questions && questions.length > 0 ? 'Asking questions' : ''
  const replyBody = isText(body.body) ? body.body : fallbackBody
  if (!replyBody) return bad('body must be text')
  const images = author === 'user' ? parseImages(body.images) : []
  if (typeof images === 'string') return bad(images)
  if (await hasUnknownImage(images)) return bad('unknown image')
  const opId = parseOpId(body.opId)
  if (typeof opId === 'object') return bad(opId.error)
  const { id } = await params
  const result = await addReply(id, {
    author,
    body: replyBody,
    ...(images.length > 0 ? { images } : {}),
    ...(author === 'claude' && isText(body.session) ? { session: body.session } : {}),
    ...(opId ? { opId } : {}),
    ...(questions && questions.length > 0 ? { questions } : {}),
    ...(answers && answers.length > 0 ? { answers } : {}),
    ...(replyAt ? { replyAt } : {}),
  })
  if (!result.ok) {
    const refusal = {
      not_found: ['comment not found', 404],
      is_draft: ['a draft is edited, not replied to', 409],
      no_session: ['the comment has no session to receive a reply', 409],
      not_draft: ['the comment is not a draft', 409],
      already_delivered: ['This prompt was already delivered to the agent.', 409],
    } as const
    const [error, status] = refusal[result.reason]
    return Response.json({ error }, { status })
  }
  if (author === 'claude' && isText(body.session)) cancelResetWake(body.session)
  if (author === 'user') void wakeForQueued(result.value.sessionId)
  return Response.json(result.value)
}
