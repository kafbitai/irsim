import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bindPointerGesture } from '../src/canvas/pointer-gesture'

type FakeElement = EventTarget & {
  captured: Set<number>
  setPointerCapture: (id: number) => void
  hasPointerCapture: (id: number) => boolean
  releasePointerCapture: (id: number) => void
}

type FakeDocument = EventTarget & {
  visibilityState: DocumentVisibilityState
}

function makeElement(): FakeElement {
  const target = new EventTarget() as FakeElement
  target.captured = new Set<number>()
  target.setPointerCapture = (id: number) => {
    target.captured.add(id)
  }
  target.hasPointerCapture = (id: number) => target.captured.has(id)
  target.releasePointerCapture = (id: number) => {
    target.captured.delete(id)
  }
  return target
}

function pointerEvent(
  type: string,
  init: {
    pointerId?: number
    clientX?: number
    clientY?: number
    pointerType?: string
    buttons?: number
  } = {},
) {
  const event = new Event(type) as PointerEvent
  Object.defineProperties(event, {
    pointerId: { value: init.pointerId ?? 1 },
    clientX: { value: init.clientX ?? 0 },
    clientY: { value: init.clientY ?? 0 },
    pointerType: { value: init.pointerType ?? 'mouse' },
    buttons: { value: init.buttons ?? 1 },
  })
  return event
}

describe('bindPointerGesture', () => {
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  let fakeWindow: EventTarget
  let fakeDocument: FakeDocument

  beforeEach(() => {
    fakeWindow = new EventTarget()
    fakeDocument = Object.assign(new EventTarget(), {
      visibilityState: 'visible' as DocumentVisibilityState,
    })
    globalThis.window = fakeWindow as unknown as Window & typeof globalThis
    globalThis.document = fakeDocument as unknown as Document
  })

  afterEach(() => {
    globalThis.window = originalWindow
    globalThis.document = originalDocument
  })

  it('commits on pointerup for the active pointer', () => {
    const element = makeElement()
    const moves: [number, number][] = []
    const ends: boolean[] = []
    bindPointerGesture({
      element: element as unknown as HTMLElement,
      pointerId: 7,
      onMove: (event) => moves.push([event.clientX, event.clientY]),
      onEnd: (commit) => ends.push(commit),
    })

    expect(element.hasPointerCapture(7)).toBe(true)
    element.dispatchEvent(pointerEvent('pointermove', { pointerId: 7, clientX: 40, clientY: 60 }))
    element.dispatchEvent(pointerEvent('pointerup', { pointerId: 7, clientX: 40, clientY: 60 }))

    expect(moves).toEqual([[40, 60]])
    expect(ends).toEqual([true])
    expect(element.hasPointerCapture(7)).toBe(false)
  })

  it('cancels on window blur mid-drag and ignores subsequent moves after refocus', () => {
    const element = makeElement()
    const moves: [number, number][] = []
    const ends: boolean[] = []
    bindPointerGesture({
      element: element as unknown as HTMLElement,
      pointerId: 1,
      onMove: (event) => moves.push([event.clientX, event.clientY]),
      onEnd: (commit) => ends.push(commit),
    })

    element.dispatchEvent(pointerEvent('pointermove', { pointerId: 1, clientX: 25, clientY: 30 }))
    fakeWindow.dispatchEvent(new Event('blur'))

    // Refocusing and moving or releasing the mouse must not resume or commit the cancelled drag.
    element.dispatchEvent(pointerEvent('pointermove', { pointerId: 1, clientX: 500, clientY: 500 }))
    element.dispatchEvent(pointerEvent('pointerup', { pointerId: 1, clientX: 500, clientY: 500 }))

    expect(moves).toEqual([[25, 30]])
    expect(ends).toEqual([false])
    expect(element.hasPointerCapture(1)).toBe(false)
  })

  it('cancels when document becomes hidden mid-drag', () => {
    const element = makeElement()
    const ends: boolean[] = []
    bindPointerGesture({
      element: element as unknown as HTMLElement,
      pointerId: 1,
      onMove: () => {},
      onEnd: (commit) => ends.push(commit),
    })

    fakeDocument.visibilityState = 'hidden'
    fakeDocument.dispatchEvent(new Event('visibilitychange'))

    expect(ends).toEqual([false])
    expect(element.hasPointerCapture(1)).toBe(false)
  })

  it('cancels on pointercancel and lostpointercapture without double-firing onEnd', () => {
    const element = makeElement()
    const ends: boolean[] = []
    bindPointerGesture({
      element: element as unknown as HTMLElement,
      pointerId: 1,
      onMove: () => {},
      onEnd: (commit) => ends.push(commit),
    })

    element.dispatchEvent(pointerEvent('pointercancel', { pointerId: 1 }))
    element.dispatchEvent(pointerEvent('lostpointercapture', { pointerId: 1 }))
    fakeWindow.dispatchEvent(new Event('blur'))

    expect(ends).toEqual([false])
  })

  it('cancels if pointerup was missed and a mouse move arrives with no primary button pressed', () => {
    const element = makeElement()
    const moves: [number, number][] = []
    const ends: boolean[] = []
    bindPointerGesture({
      element: element as unknown as HTMLElement,
      pointerId: 1,
      onMove: (event) => moves.push([event.clientX, event.clientY]),
      onEnd: (commit) => ends.push(commit),
    })

    element.dispatchEvent(
      pointerEvent('pointermove', { pointerId: 1, clientX: 20, clientY: 20, buttons: 1 }),
    )
    element.dispatchEvent(
      pointerEvent('pointermove', { pointerId: 1, clientX: 300, clientY: 300, buttons: 0 }),
    )

    expect(moves).toEqual([[20, 20]])
    expect(ends).toEqual([false])
  })

  it('ignores non-finite pointer coordinates', () => {
    const element = makeElement()
    const moves: [number, number][] = []
    bindPointerGesture({
      element: element as unknown as HTMLElement,
      pointerId: 1,
      onMove: (event) => moves.push([event.clientX, event.clientY]),
      onEnd: () => {},
    })

    element.dispatchEvent(
      pointerEvent('pointermove', { pointerId: 1, clientX: Number.NaN, clientY: 10 }),
    )
    expect(moves).toEqual([])
  })

  it('cancels cleanly when the returned cleanup function is called', () => {
    const element = makeElement()
    const ends: boolean[] = []
    const cancel = bindPointerGesture({
      element: element as unknown as HTMLElement,
      pointerId: 1,
      onMove: () => {},
      onEnd: (commit) => ends.push(commit),
    })

    cancel()
    expect(ends).toEqual([false])
    expect(element.hasPointerCapture(1)).toBe(false)
  })
})
