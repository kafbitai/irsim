import { formatNumber } from '../../lib/format-number'
import { isWholeBoard } from '../../lib/place-text'
import type { Rect, Size, View } from '../geometry'
import { CHROME_FORMAT } from '../chrome-format'
import type { Comment, PickedElement, Session } from './types'

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isLine = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0

const isRect = (value: unknown): value is Rect => {
  if (typeof value !== 'object' || value === null) return false
  const { x, y, width, height } = value as Record<string, unknown>
  return [x, y, width, height].every(isNumber)
}

const isScroll = (value: unknown): value is { x: number; y: number } => {
  if (typeof value !== 'object' || value === null) return false
  const { x, y } = value as Record<string, unknown>
  return isNumber(x) && isNumber(y)
}

/** Reads a frame's `pick` message. Returns null for anything that lacks a board, a file, a line, an element or a rect. */
export function parsePick(data: unknown): PickedElement | null {
  if (typeof data !== 'object' || data === null) return null
  const { type, board, details } = data as Record<string, unknown>
  if (type !== 'pick' || typeof board !== 'string' || typeof details !== 'object' || !details) {
    return null
  }
  const { file, line, element, rect, scroll } = details as Record<string, unknown>
  if (typeof file !== 'string' || !isLine(line) || !isRect(rect)) return null
  if (typeof element !== 'object' || element === null) return null
  const { tag, path, text } = element as Record<string, unknown>
  if (typeof tag !== 'string' || typeof path !== 'string') return null
  return {
    board,
    file,
    line,
    rect,
    element: { tag, path, text: typeof text === 'string' ? text : '' },
    ...(isScroll(scroll) ? { scroll: { x: scroll.x, y: scroll.y } } : {}),
  }
}

/** The pick for a comment on a whole board: line 0, the board title as text and the whole frame as rect. */
export function boardPick(board: {
  name: string
  file?: string | undefined
  title: string
  width: number
  height: number
}): PickedElement {
  return {
    board: board.name,
    file: `design/${board.file ?? `${board.name}.html`}`,
    line: 0,
    element: { tag: 'board', path: '', text: board.title || board.name },
    rect: { x: 0, y: 0, width: board.width, height: board.height },
  }
}

/** The rect a comment is placed by: a whole-board comment follows the board's current size, an element comment keeps its stored rect. */
export function placedRect(frame: Size, comment: { line: number; rect: Rect }): Rect {
  return isWholeBoard(comment) ? { x: 0, y: 0, width: frame.width, height: frame.height } : comment.rect
}

/** Where a picked element is in its frame now: its rect counts from the top of the scrolled content. */
export const pickedRect = (frame: Size, pick: PickedElement): Rect => {
  const rect = placedRect(frame, pick)
  return pick.scroll ? { ...rect, x: rect.x - pick.scroll.x, y: rect.y - pick.scroll.y } : rect
}

/** Asks a frame to scroll to the element of a comment, see `public/runtime/support.js`. */
export const revealMessage = ({ id, file, line, element, rect }: Comment) => ({
  type: 'reveal',
  id,
  anchor: { file, line, tag: element.tag, text: element.text },
  rect,
})

export type Revealed = {
  id: string
  found: boolean
  rtl: boolean
  rect: Rect
  offset: { x: number; y: number }
  screen: Size
}

/** Reads the answer of a frame to `revealMessage`, or null for any other message. */
export function parseRevealed(data: unknown): Revealed | null {
  if (typeof data !== 'object' || data === null) return null
  const { type, details } = data as Record<string, unknown>
  if (type !== 'revealed' || typeof details !== 'object' || !details) return null
  const { id, found, rtl, rect, offset, screen } = details as Record<string, unknown>
  if (typeof id !== 'string' || !isRect(rect) || !isScroll(offset)) return null
  if (typeof screen !== 'object' || screen === null) return null
  const { width, height } = screen as Record<string, unknown>
  if (!isNumber(width) || !isNumber(height) || width <= 0 || height <= 0) return null
  return { id, found: found === true, rtl: rtl === true, rect, offset, screen: { width, height } }
}

const within = (start: number, size: number, room: number): [start: number, size: number] => {
  const from = Math.min(Math.max(start, 0), room)
  const to = Math.min(Math.max(start + size, 0), room)
  return [Math.min(from, Math.max(0, room - 1)), Math.max(1, to - from)]
}

/** The part of `rect` that a frame of `shown` size shows, in the coordinates of the page. A rect outside gives the nearest edge. */
export const shownPart = (rect: Rect, frame: Rect, shown: Size = frame): Rect => {
  const [x, width] = within(rect.x, rect.width, shown.width)
  const [y, height] = within(rect.y, rect.height, shown.height)
  return { x: frame.x + x, y: frame.y + y, width, height }
}

/** Where a comment will probably be once its frame, which is not loaded yet, has scrolled to it. */
export const storedPart = (rect: Rect, frame: Rect): Rect => {
  const below = rect.y + rect.height > frame.height
  return shownPart(below ? { ...rect, y: Math.max(0, (frame.height - rect.height) / 2) } : rect, frame)
}

/** The screen rectangle (relative to the viewport) of `rect`, which is in the coordinates of the board placed at `frame`. */
export function toScreen(frame: Rect, rect: Rect, view: View): Rect {
  return {
    x: (frame.x + rect.x) * view.k + view.x,
    y: (frame.y + rect.y) * view.k + view.y,
    width: rect.width * view.k,
    height: rect.height * view.k,
  }
}

const GAP = 8
const EDGE = 8

const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))

/** The free space between two rects, in whole pixels. 0 when they touch. */
const gapBetween = (a: Rect, b: Rect) =>
  Math.round(
    Math.hypot(
      Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width),
      Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height),
    ),
  )

/**
 * Puts a panel below `anchor`, flipped above when it does not fit, then clamped inside the viewport.
 * A panel that would cover `avoid` goes to a place that is clear of it, above the anchor or beside
 * or above `avoid`: the one that covers least of the anchor, then the closest to it. It keeps its
 * first place when the viewport has no clear one.
 */
export function placePanel(
  anchor: Rect,
  viewport: Size,
  panel: Size,
  avoid: Rect | null = null,
): { x: number; y: number } {
  const below = anchor.y + anchor.height + GAP
  const above = anchor.y - GAP - panel.height
  const y = below + panel.height <= viewport.height - EDGE || above < EDGE ? below : above
  const clamp = (value: number, size: number, space: number) =>
    Math.max(EDGE, Math.min(value, space - size - EDGE))
  const at = {
    x: clamp(anchor.x, panel.width, viewport.width),
    y: clamp(y, panel.height, viewport.height),
  }
  if (!avoid || overlap({ ...at, ...panel }, avoid) === 0) return at
  const cost = (place: { x: number; y: number }) => ({
    place,
    hidden: overlap({ ...place, ...panel }, anchor),
    gap: gapBetween({ ...place, ...panel }, anchor),
    distance: Math.hypot(place.x - at.x, place.y - at.y),
  })
  const clear = [at.x, avoid.x - GAP - panel.width]
    .flatMap((x) => [at.y, above, avoid.y - GAP - panel.height].map((y) => ({ x, y })))
    .filter(
      (place) =>
        place.x >= EDGE &&
        place.y >= EDGE &&
        place.y + panel.height <= viewport.height - EDGE &&
        overlap({ ...place, ...panel }, avoid) === 0,
    )
    .map(cost)
    .sort((a, b) => a.hidden - b.hidden || a.gap - b.gap || a.distance - b.distance)
  return clear[0]?.place ?? at
}

type Choice = {
  sessions: readonly Session[]
  fromUrl: string | null
  stored: string | null
  picked: string | null
}

/**
 * The session a send goes to. A pick made in this tab wins while its session is live (or came from
 * the URL), then the `?session=` id, then the remembered one if live, then the only live session.
 */
export function chooseSession({ sessions, fromUrl, stored, picked }: Choice): string | null {
  const live = (id: string | null) => id !== null && sessions.some((session) => session.id === id)
  if (picked && (picked === fromUrl || live(picked))) return picked
  if (fromUrl) return fromUrl
  if (live(stored)) return stored
  return sessions.length === 1 ? (sessions[0]?.id ?? null) : null
}

/**
 * Numbers every comment of a page by creation time, oldest first, so a pin keeps its number when
 * others resolve. Prompts have a count of their own (P1, P2), so they leave no gap between pins.
 */
export function numberComments(comments: readonly Comment[]): Map<string, number> {
  const ordered = [...comments].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  )
  const count = { pin: 0, prompt: 0 }
  return new Map(ordered.map((comment) => [comment.id, ++count[comment.prompt ? 'prompt' : 'pin']]))
}

export type Groups = { draft: Comment[]; sent: Comment[]; resolved: Comment[] }

/** Draft, Sent (queued and delivered) and Resolved, each keeping the order it came in. */
export function groupComments(comments: readonly Comment[]): Groups {
  const groups: Groups = { draft: [], sent: [], resolved: [] }
  for (const comment of comments) {
    if (comment.status === 'draft') groups.draft.push(comment)
    else if (comment.status === 'resolved') groups.resolved.push(comment)
    else groups.sent.push(comment)
  }
  return groups
}

/** The collapsed header of the resolved comments, or null when there are none to show. */
export const resolvedHeading = (count: number): string | null =>
  count > 0 ? `Resolved (${formatNumber(count, CHROME_FORMAT)})` : null

/** True when clamped text is taller than the box that shows it, so a "Show more" button is needed. */
export const isClamped = (scrollHeight: number, clientHeight: number): boolean =>
  scrollHeight - clientHeight > 1

export const sendLabel = (count: number) => `Send ${count} ${count === 1 ? 'comment' : 'comments'}`

/** Boards whose frame must reload when `changed` is edited: those whose reported import closure contains it. */
export function boardsToReload(
  closures: ReadonlyMap<string, readonly string[]>,
  changed: string,
): string[] {
  const names: string[] = []
  for (const [board, closure] of closures) {
    if (board === changed || closure.includes(changed)) names.push(board)
  }
  return names
}

/** True when the agent has replied last on an open delivered thread, so the inline Resolve button is shown. */
export const isReadyToResolve = (comment: Pick<Comment, 'status' | 'replies'>): boolean =>
  comment.status === 'delivered' && comment.replies.at(-1)?.author === 'claude'

export type DisplayStatus = Comment['status'] | 'answered'

/** The status shown on a card: derived from stored status and replies, never persisted. */
export const displayStatusOf = (
  comment: Pick<Comment, 'status' | 'replies'>,
): DisplayStatus => (isReadyToResolve(comment) ? 'answered' : comment.status)

const TAG_NOUNS: Record<string, string> = {
  button: 'Button',
  a: 'Link',
  input: 'Field',
  textarea: 'Field',
  select: 'Field',
  img: 'Image',
  h1: 'Heading',
  h2: 'Heading',
  h3: 'Heading',
  h4: 'Heading',
  h5: 'Heading',
  h6: 'Heading',
  p: 'Text',
  span: 'Text',
  label: 'Label',
  nav: 'Navigation',
  header: 'Header',
  footer: 'Footer',
  section: 'Section',
}

/** Plain-language description of the element a comment targets, e.g. `Button "OK"` or `The whole board`. */
export const elementLabel = (comment: Pick<Comment, 'line' | 'element'>): string => {
  if (isWholeBoard(comment)) return 'The whole board'
  const tag = comment.element.tag.toLowerCase()
  const text = comment.element.text.trim()
  const noun =
    TAG_NOUNS[tag] ?? (tag && tag !== 'div' ? `${tag[0]?.toUpperCase()}${tag.slice(1)}` : '')
  if (text) return noun ? `${noun} "${text}"` : `"${text}"`
  return noun || comment.element.path || 'Element'
}

/** True for a sent thread that waits for a session that is gone: no agent will receive it as it is. */
export const waitsForEndedSession = (
  comment: Pick<Comment, 'status' | 'sessionId'>,
  { sessions, loaded }: { sessions: readonly Pick<Session, 'id'>[]; loaded: boolean },
): boolean =>
  loaded &&
  comment.status === 'queued' &&
  comment.sessionId !== null &&
  !sessions.some((live) => live.id === comment.sessionId)

/** The approval note for Approve and build on a comment: the agent builds the change it asked for. */
export const buildNote = (comment: Pick<Comment, 'id' | 'body' | 'prompt'>): string =>
  `The user accepted the board change for ${comment.prompt ? 'prompt' : 'comment'} ${comment.id}: "${comment.body}". Implement it in the app.`
