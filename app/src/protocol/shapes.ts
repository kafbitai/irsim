import { anyOf, count, flag, type Infer, list, mapOf, nullable, number, object, oneOf, text } from './schema'

const id = () => text({ minLength: 1 })
const area = { x: number(), y: number(), width: number(), height: number() }
const point = object({ x: number(), y: number() })
const element = object({ tag: text(), path: text(), text: text() })
const images = () => list(id(), { maxItems: 4 })
const agent = oneOf('claude-code', 'codex', 'opencode', 'pi', 'command-code', 'antigravity', 'other')
const device = oneOf('phone-small', 'phone', 'phone-large', 'android', 'fold-closed', 'fold-open', 'tablet', 'laptop', 'none')
const turn = oneOf('landscape')
const color = oneOf('gray', 'blue', 'green', 'amber', 'purple', 'red')
const layout = object(
  { mode: oneOf('wrap', 'grid', 'free', 'row', 'column', 'flow') },
  { gap: number(), columns: number() },
)
const scope = oneOf('page', 'board', 'boards', 'section')

export const problem = object(
  { error: text() },
  {
    problem: object({
      file: text(),
      line: count(),
      column: count(),
      reason: text(),
      lines: list(object({ line: count(), text: text() })),
    }),
  },
)
export const done = object({ ok: oneOf(true) })
export const health = object({ ok: oneOf(true), version: count() })

export const pageSummary = object(
  { id: id(), title: text(), boardCount: count(), boards: list(text()) },
  { icon: text(), boardTitles: list(text()) },
)
export const section = object(
  { id: id(), title: text() },
  { ...area, variantOf: text(), parent: text(), color, layout },
)
export const board = object(
  {
    name: id(),
    title: text(),
    ...area,
    hash: id(),
    closure: list(text()),
    interactive: flag(),
    fill: flag(),
  },
  {
    file: text(),
    usedBy: list(text()),
    device,
    deviceFlag: device,
    turn,
    fileSize: object({ width: number(), height: number() }),
    section: text(),
    variantOf: text(),
    variantLabel: text(),
    baseHash: text(),
    unchanged: flag(),
    placed: oneOf('hand'),
    board: text(),
    cluster: text(),
  },
)
export const page = object({ id: id(), title: text(), sections: list(section), boards: list(board) }, { icon: text() })
export const canvasFile = object({
  pages: list(object({ id: id(), boards: list(object({ name: id() })) })),
})

const boardEdit = object(
  { name: id() },
  {
    ...area,
    section: nullable(text()),
    device: nullable(device),
    turn: nullable(turn),
    placed: nullable(oneOf('hand')),
    placedAt: point,
  },
)
const sectionEdit = object(
  { id: id(), title: text() },
  {
    variantOf: text(),
    parent: nullable(text()),
    color: nullable(color),
    x: nullable(number()),
    y: nullable(number()),
    width: nullable(number()),
    height: nullable(number()),
    layout: nullable(layout),
  },
)
export const layoutEdit = anyOf(
  object({ page: id(), board: id(), ...area }),
  object(
    { page: id() },
    {
      boards: list(boardEdit),
      sections: object({}, { set: list(sectionEdit), remove: list(text()) }),
      covers: list(list(anyOf(text(), number()), { minItems: 4, maxItems: 4 })),
      existingOnly: flag(),
      title: text(),
      icon: nullable(text()),
    },
  ),
)
export const layoutEdited = object(
  { ok: oneOf(true) },
  {
    cleared: list(object({ name: id(), x: number(), y: number() }, { wanted: point, from: point })),
    skipped: list(text()),
  },
)
export const arrangeInput = object({ page: id() }, { section: nullable(text()) })
export const arranged = object({
  moves: list(object({ name: id(), before: object(area, { placed: oneOf('hand') }), rect: object(area) })),
  neighbours: count(),
  sections: list(sectionEdit),
  after: object({}, { boards: list(boardEdit) }),
})
const layoutSide = object({ boards: list(boardEdit), sections: list(sectionEdit) })
export const keptInput = object({ page: id(), boards: list(text()) })
export const takenBack = object({
  before: layoutSide,
  after: layoutSide,
  gone: list(text()),
  moved: list(text()),
})

export const boardPlace = object({ page: id(), name: id() })
export const searchData = object({
  boards: list(
    object(
      {
        name: id(),
        title: text(),
        page: id(),
        pageTitle: text(),
        width: number(),
        height: number(),
        usedBy: count(),
        interactive: flag(),
      },
      { section: text(), sectionTitle: text() },
    ),
  ),
  sections: list(object({ id: id(), title: text(), page: id(), pageTitle: text(), boards: count() })),
  pages: list(object({ id: id(), title: text(), boardCount: count() })),
})

const commentStatus = oneOf('draft', 'queued', 'delivered', 'resolved')
const view = object({ width: number(), height: number(), preset: text({ minLength: 1, maxLength: 32 }), scrollX: number(), scrollY: number() })
const questionOption = object({ id: id(), label: id() }, { recommended: flag() })
const questionItem = object({ id: id(), prompt: id(), options: list(questionOption) }, { allowFreeText: flag() })
const questionAnswer = object({ questionId: id() }, { optionId: id(), text: text(), skipped: flag() })
const questionBatch = object(
  { status: oneOf('waiting', 'answered'), questions: list(questionItem) },
  { answers: list(questionAnswer), answeredAt: text() },
)
export const settings = object({ questionMode: oneOf('auto', 'interview') })
export const settingsEdit = object({}, { questionMode: oneOf('auto', 'interview') })
export const reply = object(
  { author: oneOf('claude', 'user'), body: text(), at: text(), seen: flag() },
  { images: list(text()), session: text(), agent, questions: questionBatch },
)
export const comment = object(
  {
    id: id(),
    page: text(),
    board: text(),
    file: text(),
    line: count(),
    element,
    rect: object(area),
    body: text(),
    images: list(text()),
    status: commentStatus,
    sessionId: nullable(text()),
    batch: nullable(text()),
    replies: list(reply),
    createdAt: text(),
  },
  { agent, reopened: flag(), view, prompt: object({ scope }, { boards: list(text()), section: text() }) },
)
export const newComment = object(
  { page: id(), board: id(), file: id(), line: count(), element, rect: object(area), body: id() },
  { images: images(), view },
)
export const commentEdit = object({}, { body: id(), status: oneOf('resolved'), images: images(), sessionId: id() })
export const newReply = object(
  { author: oneOf('user'), body: id() },
  { images: images(), answers: list(questionAnswer), replyAt: id() },
)
export const sendInput = object({ sessionId: id() }, { page: id(), ids: list(id(), { minItems: 1 }) })
export const sent = object({ batch: nullable(text()), count: count() })
export const created = object({ id: id() })

export const session = object(
  { id: id(), label: text(), cwd: text(), lastSeen: text() },
  {
    title: text(),
    branch: text(),
    agent,
    limit: object({ at: text(), comments: list(text()) }, { resetsAt: text(), queued: count() }),
    working: list(text()),
    tried: object({ by: oneOf('agent', 'prompt'), comments: list(text()) }),
    wakeError: object({ at: text(), message: text() }),
  },
)

const delivery = oneOf('queued', 'delivered')
export const pageApprovals = object(
  {
    hashes: mapOf(text()),
    approvals: list(object({ board: id(), at: text(), current: flag(), status: delivery })),
  },
  { status: mapOf(oneOf('new', 'changed', 'approved', 'none')) },
)
const note = () => text({ maxLength: 2000 })
export const newApproval = anyOf(
  object({ page: id(), board: id(), hash: id(), sessionId: id() }, { note: note() }),
  object(
    { page: id(), boards: list(object({ board: id(), hash: id() }), { minItems: 1 }), sessionId: id() },
    { note: note() },
  ),
)
export const approval = object(
  { id: id(), page: id(), board: id(), hash: id(), note: text(), sessionId: text(), status: delivery, createdAt: text() },
  { batch: text() },
)
export const approved = anyOf(approval, list(approval))

export const newVariants = anyOf(
  object(
    { page: id(), board: id(), presets: list(text(), { minItems: 1 }), sessionId: id() },
    { note: note(), images: images() },
  ),
  object(
    { page: id(), board: id(), count: oneOf(2, 3), note: id(), sessionId: id() },
    { pick: object({ file: text(), line: count(), element }), images: images() },
  ),
)
export const variants = object({ boards: list(object({ name: id() })) })
export const variantChoice = object({ page: id(), base: id(), pick: id() })
export const variantKept = object({ kept: id() })
export const pageRequest = anyOf(
  object({ page: id(), kind: oneOf('reorganize', 'icon'), sessionId: id() }),
  object(
    { kind: oneOf('ask'), sessionId: id(), prompt: text({ minLength: 1, maxLength: 8000 }), scope },
    { page: text(), board: text(), boards: list(text(), { maxItems: 50 }), section: text(), images: images() },
  ),
)

export const thumbsInput = object({}, { page: id(), board: id(), force: flag() })
export const thumbsQueued = object({ queued: count(), present: count(), failed: count() })

const side = object({ name: id(), title: text(), src: id(), width: number(), height: number() })
const named = object({ name: id(), title: text() })
export const changes = object(
  {
    base: nullable(object({ label: text() }, { detail: text(), text: text() })),
    boards: list(
      object(
        {
          name: id(),
          title: text(),
          status: oneOf('changed', 'renamed', 'new', 'removed', 'pair'),
          before: nullable(side),
          after: nullable(side),
          changes: list(object({ kind: text() }, { name: text(), path: text() })),
        },
        { labels: object({ before: text(), after: text() }), about: text() },
      ),
    ),
    unchanged: list(named),
  },
  { heading: text(), without: list(named), approvedAt: mapOf(text()) },
)
export const heatMap = object({
  width: count(),
  height: count(),
  cells: list(count()),
  areas: list(object(area, { what: text(), how: text() })),
  more: count(),
  share: number(),
})

const nothing = object({})
export const EVENTS = {
  revision: object({ revision: id() }),
  ping: nothing,
  canvas: nothing,
  shared: nothing,
  board: object({ board: id() }),
  comments: object({ ids: list(text()) }),
  approvals: object({ ids: list(text()) }),
  thumb: object({ board: id(), ok: flag() }),
  kept: object({
    page: id(),
    boards: list(object({ name: id(), edit: count(), place: flag(), size: flag(), arranged: flag() })),
  }),
  released: object({ page: id(), boards: list(text()) }),
} as const
export type EventName = keyof typeof EVENTS
export type EventData<N extends EventName> = Infer<(typeof EVENTS)[N]>
