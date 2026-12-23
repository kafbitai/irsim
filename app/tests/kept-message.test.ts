import { describe, expect, it } from 'vitest'
import { applyEdit, type CanvasFile } from '../src/lib/canvas-layout'
import type { KeptBoard } from '../src/lib/events'
import { takenEdits } from '../src/canvas/kept-edits'
import { closedState, type KeptState, keptState, keptText, releasedState, takenMessage } from '../src/canvas/kept-message'
import { bindPointerGesture, isGesturing, onGesturesEnd } from '../src/canvas/pointer-gesture'

const empty: KeptState = { open: null, quiet: new Map() }
const board = (name: string, more: Partial<KeptBoard> = {}): KeptBoard => ({ name, edit: 1, place: true, size: false, arranged: false, ...more })
const titleOf = (name: string) => `Title ${name}`
const on = (state: KeptState, ...boards: KeptBoard[]) => keptState(state, { page: 'p', boards }, titleOf)
const textOf = (...boards: KeptBoard[]) => keptText({ boards, tries: 1 }, titleOf)

describe('the message for kept boards', () => {
  it('counts a repeat without new time and without new words for a screen reader', () => {
    const first = on(empty, board('A'), board('B')).open!
    const second = on({ ...empty, open: first }, board('A'), board('B')).open!
    expect(second).toEqual({ ...first, tries: 2 })
    expect(keptText(second, titleOf).detail).toBe('A program tried 2 times to move them back')
  })

  it('takes another board into the open message', () => {
    const open = on(on(empty, board('A')), board('B')).open!
    expect(keptText(open, titleOf).message).toBe('Kept 2 boards where you put them')
    expect(open.spoken).toContain('Kept 2 boards')
  })

  it('stays quiet after it closes, for each board until a person edits that board', () => {
    const closed = closedState(on(empty, board('A'), board('B')), 'p')
    expect(on(closed, board('A'), board('B'))).toBe(closed)
    expect(on(closed, board('A'), board('B', { edit: 2 })).open!.boards.map(({ name }) => name)).toEqual(['B'])
    expect(keptState(closed, { page: 'other', boards: [board('A')] }, titleOf).open).not.toBeNull()
  })

  it('drops a released board, and closes with the last one', () => {
    const open = on(empty, board('A'), board('B'))
    const one = releasedState(open, ['A'])
    expect(one.open!.boards.map(({ name }) => name)).toEqual(['B'])
    expect(releasedState(one, ['B']).open).toBeNull()
  })

  it('says what was kept: place, size, an arrange or several changes', () => {
    expect(textOf(board('A'))).toEqual({ message: 'Kept Title A where you put it', detail: 'A program tried to move it back', accept: 'Move back' })
    expect(textOf(board('A', { place: false, size: true })).message).toBe('Kept the size you gave Title A')
    expect(textOf(board('A', { arranged: true }), board('B', { arranged: true })).message).toBe('Kept your arrange of 2 boards')
    expect(textOf(board('A', { arranged: true }), board('B')).message).toBe('Kept 2 boards where you put them')
    expect(textOf(board('A', { size: true }))).toEqual({ message: 'Kept your changes to Title A', detail: 'A program tried to undo them', accept: 'Change back' })
  })

  it('says why Move back did nothing', () => {
    const none = { boards: [], sections: [] }
    const taken = { before: none, after: none, gone: [] as string[], moved: [] as string[] }
    expect(takenMessage({ ...taken, gone: ['A'] }, 'Move back', titleOf)).toBe('Title A no longer exists')
    expect(takenMessage({ ...taken, moved: ['A'] }, 'Move back', titleOf)).toBe('Title A changed since, so it stays')
    const one = { boards: [{ name: 'B', x: 0, y: 0, width: 400, height: 300 }], sections: [] }
    expect(takenMessage({ ...taken, after: one, gone: ['A'] }, 'Move back', titleOf)).toBe('Moved Title B back. Title A no longer exists')
  })
})

describe('the titles in the message', () => {
  it('stay when the canvas loses a board before the click on Move back', () => {
    const titles = new Map([['Card', 'Payment card'], ['Form', 'Payment form']])
    const loaded = (name: string) => titles.get(name) ?? name
    const event = (name: string) => ({ page: 'p', boards: [board(name)] })
    const first = keptState(empty, event('Card'), loaded)
    titles.delete('Card')
    expect(keptText(first.open!, first.open!.titleOf).message).toBe('Kept Payment card where you put it')

    const { open } = keptState(first, event('Form'), loaded)
    titles.delete('Form')
    const none = { boards: [], sections: [] }
    const text = (gone: string[]) => takenMessage({ before: none, after: none, gone, moved: [] }, 'Move back', open!.titleOf)
    expect(text(['Card'])).toBe('Payment card no longer exists')
    expect(text(['Form'])).toBe('Payment form no longer exists')
  })
})

describe('takenEdits', () => {
  it('undoes and repeats Move back with the mark and the section of each side', () => {
    const own = { name: 'A', x: 40, y: 2000, width: 640, height: 300, placed: 'hand' as const, section: 't' }
    const asked = { name: 'A', x: 0, y: 0, width: 400, height: 300, section: 's' }
    const canvas = (entry: object): CanvasFile => ({ pages: [{ id: 'p', sections: [{ id: 's', title: 'S' }, { id: 't', title: 'T' }], boards: [{ title: 'A', ...entry } as never] }] })
    const { before, after } = takenEdits({ before: { boards: [own], sections: [] }, after: { boards: [asked], sections: [] }, gone: [], moved: [] }, [own])
    expect(applyEdit(canvas(asked), 'p', before)).toMatchObject({ canvas: canvas(own) })
    const redone = applyEdit(canvas(own), 'p', after)
    expect('canvas' in redone && redone.canvas).toEqual(canvas(asked))
  })
})

describe('onGesturesEnd', () => {
  it('runs after the drag committed, so a message that waited sees its edit', () => {
    const calls: string[] = []
    const target = Object.assign(new EventTarget(), {}) as unknown as HTMLElement
    const globals = globalThis as unknown as Record<string, unknown>
    const saved = { window: globals.window, document: globals.document }
    Object.assign(globals, { window: new EventTarget(), document: new EventTarget() })
    const stop = onGesturesEnd(() => calls.push(`end ${isGesturing()}`))
    const cancel = bindPointerGesture({ element: target, pointerId: 1, onMove: () => {}, onEnd: () => calls.push('commit') })
    expect(isGesturing()).toBe(true)
    cancel()
    cancel()
    stop()
    Object.assign(globals, saved)
    expect(calls).toEqual(['commit', 'end false'])
  })
})
