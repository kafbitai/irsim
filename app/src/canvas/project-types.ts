import type { Arranged } from '../lib/arrange-canvas'
import type { CanvasEdit, ClearedBoard } from '../lib/canvas-layout'
import type { ApprovalChanges, Changes } from '../lib/changes-types'
import type { Approval, Comment as StoredComment, PageApprovals, Session as StoredSession } from '../lib/comments-types'
import type { CanvasEvent } from '../lib/events'
import type { HeatMap } from '../lib/heat-map'
import type { FileProblem } from '../lib/json-problem'
import type { TakenBack } from '../lib/person-edits'
import type { AnswerOf, BodyOf, EventData, EventName, Infer, OperationName, problem } from '../protocol'
import type { NewComment } from './comments/types'
import type { AskScope } from './page-requests'
import type { SearchData } from './search-dialog'
import type { PageManifest, PageSummary } from './types'

/** Fails the type check when `Ours` is not a value the protocol allows. */
type Fits<Ours extends Theirs, Theirs> = Ours
type Answer<N extends OperationName, Ours extends AnswerOf<N>> = Ours
type Body<N extends OperationName, Ours extends BodyOf<N>> = Ours

/** The types of the app that travel over the protocol. This file has no code: `tsc` checks it. */
export type Checked = [
  Answer<'pages.list', PageSummary[]>,
  Answer<'pages.read', PageManifest>,
  Answer<'search', SearchData>,
  Answer<'layout.edit', { ok: true; cleared?: ClearedBoard[]; skipped?: string[] }>,
  Answer<'layout.arrange', Arranged>,
  Answer<'layout.takeKept', TakenBack>,
  Answer<'comments.list', StoredComment[]>,
  Answer<'sessions.list', StoredSession[]>,
  Answer<'approvals.list', PageApprovals>,
  Answer<'approvals.create', Approval | Approval[]>,
  Answer<'changes', Changes | ApprovalChanges>,
  Answer<'changes.heat', HeatMap>,
  Body<'layout.edit', CanvasEdit & { page: string }>,
  Body<'comments.create', NewComment>,
  Body<'requests.create', AskScope & { kind: 'ask'; sessionId: string; page: string; prompt: string; images?: string[] }>,
  Fits<{ error: string; problem?: FileProblem }, Infer<typeof problem>>,
  Fits<Extract<CanvasEvent, { event: EventName }>, { [N in EventName]: { event: N; data: EventData<N> } }[EventName]>,
]
