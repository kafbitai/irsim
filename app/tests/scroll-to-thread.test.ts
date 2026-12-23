import { createElement } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useScrollToThread } from '../src/canvas/comments/use-scroll-to-thread'

type Props = { activeId: string | null; ids: string[] }

/** Has a card in the document for each listed thread, as the panel does, and draws nothing itself. */
function Panel({ activeId, ids }: Props) {
  useScrollToThread(
    activeId,
    ids.map((id) => ({ id })),
  )
  return null
}

describe('useScrollToThread', () => {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    HTMLIFrameElement: globalThis.HTMLIFrameElement,
  }
  let cards: string[] = []
  let scrolled: string[] = []
  let root: Root

  /** The least of a document that React needs for a component that draws nothing. */
  beforeEach(() => {
    cards = []
    scrolled = []
    const page = Object.assign(new EventTarget(), {
      nodeType: 9,
      activeElement: null,
      getElementById: (id: string) =>
        cards.includes(id.replace('comment-', ''))
          ? { scrollIntoView: () => scrolled.push(id.replace('comment-', '')) }
          : null,
    })
    const container = Object.assign(new EventTarget(), {
      nodeType: 1,
      tagName: 'DIV',
      namespaceURI: 'http://www.w3.org/1999/xhtml',
      ownerDocument: page,
      textContent: '',
    })
    Object.assign(globalThis, { document: page, window: globalThis, HTMLIFrameElement: class {} })
    root = createRoot(container as unknown as Element)
  })
  afterEach(async () => {
    flushSync(() => root.unmount())
    // React reads `window` once more in a task of its own.
    await new Promise((done) => setTimeout(done, 0))
    Object.assign(globalThis, saved)
  })

  const show = (props: Props) => {
    cards = props.ids
    flushSync(() => root.render(createElement(Panel, props)))
  }

  it('scrolls to a sent prompt when the list gets it after its id', () => {
    show({ activeId: null, ids: ['c_1'] })
    show({ activeId: 'p_1', ids: ['c_1'] })
    expect(scrolled).toEqual([])
    show({ activeId: 'p_1', ids: ['c_1', 'p_1'] })
    expect(scrolled).toEqual(['p_1'])
  })

  it('leaves the list where the user scrolled it when other threads arrive', () => {
    show({ activeId: 'c_1', ids: ['c_1'] })
    show({ activeId: 'c_1', ids: ['c_1', 'c_2'] })
    expect(scrolled).toEqual(['c_1'])
  })
})
