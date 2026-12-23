import type { SessionLimit } from '../../lib/comments-types'
import type { Comment, Session } from './types'

const DAY_MS = 24 * 60 * 60 * 1000

const isToday = (time: string, now = Date.now()): boolean =>
  new Date(time).toDateString() === new Date(now).toDateString()

/** `15:45` today, `Mon 15:45` within a week, `5 Jan, 15:45` later. */
export const resetTime = (resetsAt: string, now = Date.now()): string => {
  const at = new Date(resetsAt)
  const time: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: false }
  if (isToday(resetsAt, now)) return at.toLocaleTimeString('en-GB', time)
  if (at.getTime() - now < 6 * DAY_MS) return at.toLocaleString('en-GB', { weekday: 'short', ...time })
  return at.toLocaleString('en-GB', { day: 'numeric', month: 'short', ...time })
}

export const sessionLimitText = ({ resetsAt }: SessionLimit): string =>
  resetsAt ? `Usage limit until ${resetTime(resetsAt)}` : 'Usage limit, reset time unknown'

export const composerLimitText = ({ resetsAt }: SessionLimit): string =>
  resetsAt
    ? `Usage limit reached. The agent gets messages after ${resetTime(resetsAt)}.`
    : 'Usage limit reached. Messages stay queued until the agent can work again.'

export const commentLimitText = ({ resetsAt }: SessionLimit): string =>
  resetsAt
    ? `The agent has not acted on this yet. It reached its usage limit, which resets ${isToday(resetsAt) ? 'at' : 'on'} ${resetTime(resetsAt)}.`
    : 'The agent has not acted on this yet. It reached its usage limit. The reset time is unknown.'

/** The limit that holds up a comment: it waits in the queue, or the agent took it and then stopped. */
export const commentLimit = (
  comment: Pick<Comment, 'id' | 'status' | 'sessionId' | 'replies'>,
  sessions: readonly Session[],
): SessionLimit | null => {
  const limit = sessions.find((session) => session.id === comment.sessionId)?.limit
  if (!limit) return null
  if (comment.status === 'queued') return limit
  const answered = comment.replies.at(-1)?.author === 'claude'
  return comment.status === 'delivered' && !answered && limit.comments.includes(comment.id) ? limit : null
}

/** What a comment or a prompt waits for after Try now: the agent, a message of the user, or nothing. */
export const commentTryText = (
  comment: Pick<Comment, 'id' | 'status' | 'sessionId' | 'replies' | 'prompt'>,
  sessions: readonly Session[],
): string | null => {
  const session = sessions.find((one) => one.id === comment.sessionId)
  if (!session?.tried) return null
  const isHeld =
    comment.status === 'delivered' &&
    comment.replies.at(-1)?.author !== 'claude' &&
    session.tried.comments.includes(comment.id)
  if (comment.status !== 'queued' && !isHeld) return null
  const held = `The agent already has this ${comment.prompt ? 'prompt' : 'comment'}. Ask it to continue in its session.`
  if (session.tried.by === 'prompt') {
    if (isHeld) return held
    return comment.prompt
      ? 'This prompt goes with your next message in Codex.'
      : 'This comment goes with your next prompt in Codex.'
  }
  // Only Codex gets a prompt from Try now. The others take queued comments and nothing else.
  return isHeld && session.agent !== 'codex' ? held : 'Trying the agent again.'
}
