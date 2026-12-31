import { type Infer, list, type Schema } from './schema'
import * as shapes from './shapes'

/** The version that `health` answers. It grows when an older client or server would stop working. */
export const PROTOCOL_VERSION = 1
/** Set on the answers of `pages.list`, `pages.read` and `changes`, and sent as the `revision` event. */
export const REVISION_HEADER = 'x-irsim-revision'

export type Operation = {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  /** Below the address of the project, with each parameter in braces. */
  path: string
  query?: readonly string[]
  /** The JSON body. */
  body?: Schema<unknown>
  /** The media types of a body that is not JSON. */
  upload?: readonly string[]
  status: number
  /** The JSON answer. */
  answer?: Schema<unknown>
  /** The media type of an answer that is not JSON. */
  media?: string
  /** A server may leave it out and answer 404. */
  optional?: true
}

const image = ['image/png', 'image/jpeg', 'image/webp'] as const

export const OPERATIONS = {
  health: { method: 'GET', path: '/health', status: 200, answer: shapes.health },
  events: { method: 'GET', path: '/events', status: 200, media: 'text/event-stream' },

  'pages.list': { method: 'GET', path: '/pages', status: 200, answer: list(shapes.pageSummary) },
  'pages.read': { method: 'GET', path: '/pages/{page}', status: 200, answer: shapes.page },
  search: { method: 'GET', path: '/search', status: 200, answer: shapes.searchData },

  'boards.find': { method: 'GET', path: '/boards/{board}', status: 200, answer: shapes.boardPlace },
  'boards.source': { method: 'GET', path: '/boards/{board}/source', status: 200, media: 'text/plain' },
  'boards.image': { method: 'GET', path: '/boards/{board}/image', status: 200, media: 'image/png', optional: true },

  'layout.read': { method: 'GET', path: '/canvas', status: 200, answer: shapes.canvasFile },
  'layout.edit': { method: 'PATCH', path: '/canvas', body: shapes.layoutEdit, status: 200, answer: shapes.layoutEdited },
  'layout.arrange': { method: 'POST', path: '/canvas/arrange', body: shapes.arrangeInput, status: 200, answer: shapes.arranged },
  'layout.takeKept': { method: 'POST', path: '/canvas/kept', body: shapes.keptInput, status: 200, answer: shapes.takenBack, optional: true },

  'comments.list': { method: 'GET', path: '/comments', query: ['page', 'board', 'status', 'session'], status: 200, answer: list(shapes.comment) },
  'comments.create': { method: 'POST', path: '/comments', body: shapes.newComment, status: 201, answer: shapes.comment },
  'comments.edit': { method: 'PATCH', path: '/comments/{comment}', body: shapes.commentEdit, status: 200, answer: shapes.comment },
  'comments.delete': { method: 'DELETE', path: '/comments/{comment}', status: 200, answer: shapes.done },
  'comments.reply': { method: 'POST', path: '/comments/{comment}/reply', body: shapes.newReply, status: 200, answer: shapes.comment },
  'comments.send': { method: 'POST', path: '/comments/send', body: shapes.sendInput, status: 200, answer: shapes.sent },
  'images.create': { method: 'POST', path: '/comments/images', upload: image, status: 201, answer: shapes.created },
  'images.read': { method: 'GET', path: '/comments/images/{image}', status: 200, media: 'image/*' },

  'sessions.list': { method: 'GET', path: '/sessions', status: 200, answer: list(shapes.session) },
  'sessions.retry': { method: 'POST', path: '/sessions/{session}/retry', status: 200, answer: shapes.done, optional: true },

  'settings.read': { method: 'GET', path: '/settings', status: 200, answer: shapes.settings, optional: true },
  'settings.update': { method: 'PATCH', path: '/settings', body: shapes.settingsEdit, status: 200, answer: shapes.settings, optional: true },

  'approvals.list': { method: 'GET', path: '/approvals', query: ['page'], status: 200, answer: shapes.pageApprovals },
  'approvals.create': { method: 'POST', path: '/approvals', body: shapes.newApproval, status: 201, answer: shapes.approved },

  'variants.create': { method: 'POST', path: '/variants', body: shapes.newVariants, status: 201, answer: shapes.variants, optional: true },
  'variants.choose': { method: 'POST', path: '/variants/choose', body: shapes.variantChoice, status: 200, answer: shapes.variantKept, optional: true },
  'requests.create': { method: 'POST', path: '/page-requests', body: shapes.pageRequest, status: 200, answer: shapes.created, optional: true },

  'thumbs.read': { method: 'GET', path: '/thumbs/{board}', query: ['h'], status: 200, media: 'image/webp', optional: true },
  'thumbs.queue': { method: 'POST', path: '/thumbs', body: shapes.thumbsInput, status: 200, answer: shapes.thumbsQueued, optional: true },
  changes: { method: 'GET', path: '/changes', query: ['page', 'with'], status: 200, answer: shapes.changes, optional: true },
  'changes.heat': {
    method: 'GET',
    path: '/changes/heat',
    query: ['before', 'after', 'beforeSize', 'afterSize', 'theme'],
    status: 200,
    answer: shapes.heatMap,
    optional: true,
  },
} as const satisfies Record<string, Operation>

export type OperationName = keyof typeof OPERATIONS
type Entry<N extends OperationName> = (typeof OPERATIONS)[N]
type Names<P> = P extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never
export type ParamsOf<N extends OperationName> = Record<Names<Entry<N>['path']>, string>
export type QueryOf<N extends OperationName> =
  Entry<N> extends { query: readonly (infer Q extends string)[] } ? Partial<Record<Q, string | undefined>> : Record<string, never>
export type BodyOf<N extends OperationName> = Entry<N> extends { body: infer S } ? Infer<S> : never
export type AnswerOf<N extends OperationName> = Entry<N> extends { answer: infer S } ? Infer<S> : never

/** What `pathOf` needs after the name: nothing for a fixed path, the parameters, and the query when there is one. */
export type PathArgs<N extends OperationName> = [Names<Entry<N>['path']>] extends [never]
  ? [params?: Record<string, never>, query?: QueryOf<N>]
  : [params: ParamsOf<N>, query?: QueryOf<N>]

export const queryOf = (query: Readonly<Record<string, string | undefined>>): string => {
  const entries = Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined)
  return entries.length === 0 ? '' : `?${new URLSearchParams(entries)}`
}

/** The path of an operation below the address of the project. */
export const pathOf = <N extends OperationName>(name: N, ...[params, query]: PathArgs<N>): string => {
  const values = (params ?? {}) as Record<string, string>
  const path = OPERATIONS[name].path.replace(/\{(\w+)\}/g, (_, key: string) => encodeURIComponent(values[key] ?? ''))
  return path + queryOf(query ?? {})
}

/** What a board frame takes in its query. */
export type FrameQuery = { canvas?: '1'; theme?: string; h?: string }
/** The path of a board frame below the address of the board frames. */
export const framePathOf = (board: string, query: FrameQuery = {}): string => `/${encodeURIComponent(board)}${queryOf(query)}`
