import type { PromptScope } from '../lib/comments-types'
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
