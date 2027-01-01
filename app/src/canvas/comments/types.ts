import type { Rect } from '../geometry'
import type { AgentId } from '../../lib/agents'
import type {
  CommentView,
  PromptScope,
  QuestionAnswer,
  QuestionBatch,
  QuestionItem,
  QuestionOption,
  SessionLimit,
  SessionTry,
  WakeError,
} from '../../lib/comments-types'

export type { CommentView, PromptScope, QuestionAnswer, QuestionBatch, QuestionItem, QuestionOption }

export type CommentStatus = 'draft' | 'queued' | 'delivered' | 'resolved'

export type Reply = {
  author: 'claude' | 'user'
  body: string
  at: string
  seen: boolean
  images?: string[]
  session?: string
  agent?: AgentId
  opId?: string
  questions?: QuestionBatch
}

export type CommentElement = { tag: string; path: string; text: string }

export type Comment = {
  id: string
  page: string
  board: string
  file: string
  line: number
  element: CommentElement
  rect: Rect
  body: string
  images: string[]
  status: CommentStatus
  sessionId: string | null
  agent?: AgentId
  batch: string | null
  replies: Reply[]
  view?: CommentView
  prompt?: PromptScope
  createdAt: string
}

export type Session = {
  id: string
  label: string
  cwd: string
  lastSeen: string
  title: string
  branch?: string
  agent?: AgentId
  limit?: SessionLimit
  tried?: SessionTry | undefined
  working?: string[]
  wakeError?: WakeError | undefined
}

export type PickedElement = {
  board: string
  file: string
  line: number
  element: CommentElement
  rect: Rect
  scroll?: { x: number; y: number }
  view?: CommentView
}

export type NewComment = PickedElement & { page: string; body: string; images?: string[]; opId?: string }
