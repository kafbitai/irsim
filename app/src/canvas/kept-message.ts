import type { KeptBoard } from '../lib/events'
import type { TakenBack } from '../lib/person-edits'

export type KeptEvent = { page: string; boards: KeptBoard[] }

/**
 * The open message. `turn` changes when its time starts again, and `spoken` is what a screen reader gets.
 * `titleOf` gives the title each board had when it came into the message, since the canvas can lose the board later.
 */
export type OpenKept = { boards: KeptBoard[]; tries: number; turn: number; spoken: string; titleOf: (name: string) => string }
/** `quiet` holds the edit of each board whose message has closed, by page and name. */
export type KeptState = { open: OpenKept | null; quiet: ReadonlyMap<string, number> }

export type KeptText = { message: string; detail: string; accept: string }

const quietKey = (page: string, name: string) => `${page}\0${name}`

const nameOf = (names: string[], titleOf: (name: string) => string) => {
  const [only] = names
  return names.length === 1 && only !== undefined ? titleOf(only) : `${names.length} boards`
}

export function keptText({ boards, tries }: { boards: KeptBoard[]; tries: number }, titleOf: (name: string) => string): KeptText {
  const who = nameOf(boards.map((board) => board.name), titleOf)
  const them = boards.length === 1 ? 'it' : 'them'
  const tried = tries > 1 ? `A program tried ${tries} times to` : 'A program tried to'
  if (boards.every((board) => board.place && !board.size)) {
    const isArranged = boards.every((board) => board.arranged)
    return {
      message: isArranged ? `Kept your arrange of ${who}` : `Kept ${who} where you put ${them}`,
      detail: `${tried} move ${them} back`,
      accept: 'Move back',
    }
  }
  if (boards.every((board) => board.size && !board.place)) {
    return {
      message: `Kept the ${boards.length === 1 ? 'size' : 'sizes'} you gave ${who}`,
      detail: `${tried} change ${them} back`,
      accept: 'Change back',
    }
  }
  return { message: `Kept your changes to ${who}`, detail: `${tried} undo them`, accept: 'Change back' }
}

const spokenOf = (boards: KeptBoard[], titleOf: (name: string) => string) => {
  const { message, detail } = keptText({ boards, tries: 1 }, titleOf)
  return `${message}. ${detail}.`
}

/** `state` after the server kept boards. The same refusal again only counts up, and a board whose message closed stays quiet until a person edits it. */
export function keptState(state: KeptState, { page, boards }: KeptEvent, titleOf: (name: string) => string): KeptState {
  const loud = boards.filter((board) => state.quiet.get(quietKey(page, board.name)) !== board.edit)
  if (loud.length === 0) return state
  const { open } = state
  const known = new Map(open?.boards.map((board) => [board.name, board.edit]))
  if (open && loud.every((board) => known.get(board.name) === board.edit)) {
    return { ...state, open: { ...open, tries: open.tries + 1 } }
  }
  const joined = [...new Map([...(open?.boards ?? []), ...loud].map((board) => [board.name, board])).values()]
  const heldTitle = titlesNow(
    joined.map((board) => board.name),
    (name) => (open && known.has(name) ? open.titleOf(name) : titleOf(name)),
  )
  return { ...state, open: { boards: joined, tries: 1, turn: (open?.turn ?? 0) + 1, spoken: spokenOf(joined, heldTitle), titleOf: heldTitle } }
}

/** `state` without the boards `names`, which no longer stand where the server kept them. */
export function releasedState(state: KeptState, names: string[]): KeptState {
  const { open } = state
  const boards = open?.boards.filter((board) => !names.includes(board.name)) ?? []
  if (!open || boards.length === open.boards.length) return state
  return { ...state, open: boards.length === 0 ? null : { ...open, boards } }
}

/** `state` after the message closed: its boards stay quiet until a person edits them again. */
export function closedState(state: KeptState, page: string): KeptState {
  if (!state.open) return state
  const closed = state.open.boards.map((board) => [quietKey(page, board.name), board.edit] as const)
  return { open: null, quiet: new Map([...state.quiet, ...closed]) }
}

/** The titles of `names` as they are now, for a text that can come after a board is gone. */
export function titlesNow(names: string[], titleOf: (name: string) => string): (name: string) => string {
  const titles = new Map(names.map((name) => [name, titleOf(name)]))
  return (name) => titles.get(name) ?? name
}

/** What Move back did, or why it did nothing. */
export function takenMessage({ after, gone, moved }: TakenBack, accept: string, titleOf: (name: string) => string): string {
  const done = after.boards.map((board) => board.name)
  const left = [...gone, ...moved]
  const isOne = left.length === 1
  const why =
    moved.length === 0
      ? `no longer ${isOne ? 'exists' : 'exist'}`
      : gone.length === 0
        ? `changed since, so ${isOne ? 'it stays' : 'they stay'}`
        : 'changed or were deleted since'
  if (done.length === 0) return `${nameOf(left, titleOf)} ${why}`
  const verb = accept === 'Move back' ? 'Moved' : 'Changed'
  return `${verb} ${nameOf(done, titleOf)} back${left.length > 0 ? `. ${nameOf(left, titleOf)} ${why}` : ''}`
}
