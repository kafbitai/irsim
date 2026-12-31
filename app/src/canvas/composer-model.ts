import type { Comment, PromptScope } from '../lib/comments-types'
import type { AskScope } from './page-requests'

export type ComposerScope =
  | { kind: 'none' }
  | { kind: 'page'; title: string }
  | { kind: 'board'; name: string; title: string }
  | { kind: 'boards'; names: string[]; titles: string[] }
  | { kind: 'section'; id: string; title: string }

export const COMPOSER_PLACEHOLDER = 'What should the agent do?'
export const SEND_HINT = 'Enter sends, Shift+Enter adds a line'
export const NO_SESSION_HINT = 'No agent session listening. Run /irsim in your coding agent.'

/** The names a scope shows, with the icon they get. */
export type ScopeNames = { kind: 'page' | 'section' | 'board'; names: string[] }

export const scopeNames = (scope: ComposerScope): ScopeNames => {
  if (scope.kind === 'none') return { kind: 'page', names: ['All pages'] }
  if (scope.kind === 'boards') return { kind: 'board', names: scope.titles }
  return { kind: scope.kind, names: [scope.title] }
}

/** The names of a sent prompt. A board or section that is gone keeps the name it was sent with. */
export const promptNames = (
  prompt: PromptScope,
  titles: {
    page: string
    board: (name: string) => string | undefined
    section: (id: string) => string | undefined
  },
): ScopeNames => {
  if (prompt.boards && prompt.boards.length > 0)
    return { kind: 'board', names: prompt.boards.map((name) => titles.board(name) || name) }
  if (prompt.section)
    return { kind: 'section', names: [titles.section(prompt.section) || prompt.section] }
  return { kind: 'page', names: [titles.page] }
}

export const askScope = (scope: ComposerScope): AskScope => {
  if (scope.kind === 'board') return { scope: 'board', board: scope.name }
  if (scope.kind === 'boards') return { scope: 'boards', boards: scope.names }
  if (scope.kind === 'section') return { scope: 'section', section: scope.id }
  return { scope: 'page' }
}

export const composerScopeFor = ({
  pageTitle,
  selectedNames,
  titleOf,
  board,
  section,
}: {
  pageTitle: string
  selectedNames: string[]
  titleOf: (name: string) => string
  board?: { name: string; title: string } | undefined
  section?: { id: string; title: string } | undefined
}): ComposerScope =>
  section && selectedNames.length > 0
    ? { kind: 'section', id: section.id, title: section.title }
    : selectedNames.length > 1
      ? { kind: 'boards', names: selectedNames, titles: selectedNames.map(titleOf) }
      : board
        ? { kind: 'board', name: board.name, title: board.title }
        : { kind: 'page', title: pageTitle }

export const canSend = (input: {
  text: string
  sessionId: string | null
  uploading: number
  pending: boolean
}): boolean =>
  input.text.trim() !== '' && input.sessionId !== null && input.uploading === 0 && !input.pending

export const canGenerate = (input: {
  sessionId: string | null
  presets: number
  pending: boolean
}): boolean => input.sessionId !== null && input.presets > 0 && !input.pending

export const ALREADY_DELIVERED_MESSAGE =
  'This prompt was already delivered to the agent and can no longer be edited or removed.'

/** True for a prompt sent from the composer that has not been claimed or replied to yet. */
export const isQueuedPrompt = (
  comment: Pick<Comment, 'prompt' | 'status' | 'replies'>,
): boolean =>
  comment.prompt !== undefined && comment.status === 'queued' && comment.replies.length === 0

/** Queued prompts waiting for delivery on `page`, oldest first so the next to send is on top. */
export const queuedPromptsOf = (
  comments: readonly Comment[],
  page?: string,
): Comment[] =>
  comments
    .filter((comment) => isQueuedPrompt(comment) && (page === undefined || comment.page === page))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))

/** Recent sent prompts, newest first, deduplicated by trimmed body text. */
export const recentPromptsOf = (
  comments: readonly Comment[],
  limit = 5,
): Comment[] => {
  const ordered = comments
    .filter(
      (comment) =>
        comment.prompt !== undefined &&
        comment.status !== 'draft' &&
        !isQueuedPrompt(comment) &&
        comment.body.trim() !== '',
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  const seen = new Set<string>()
  const picked: Comment[] = []
  for (const comment of ordered) {
    const key = comment.body.trim()
    if (seen.has(key)) continue
    seen.add(key)
    picked.push(comment)
    if (picked.length >= limit) break
  }
  return picked
}

/** True when a server error message reports that a queued prompt was already delivered. */
export const isAlreadyDeliveredError = (message: string): boolean =>
  message.toLowerCase().includes('already delivered')
