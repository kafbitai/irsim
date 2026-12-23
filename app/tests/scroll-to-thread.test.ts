import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useScrollToThread } from '../src/canvas/comments/use-scroll-to-thread'
import { openEffectsRoot } from './effects-root'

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
  let cards: string[] = []
  let scrolled: string[] = []
  let root: ReturnType<typeof openEffectsRoot>

  beforeEach(() => {
    cards = []
    scrolled = []
    root = openEffectsRoot((cardId) => {
      const id = cardId.replace('comment-', '')
      return cards.includes(id) ? { scrollIntoView: () => scrolled.push(id) } : null
    })
  })
  afterEach(() => root.close())

  const show = (props: Props) => {
    cards = props.ids
    root.render(createElement(Panel, props))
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
