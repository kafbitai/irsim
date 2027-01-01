import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PlacedBoard } from '../src/canvas/geometry'
import { type Tool, Toolbar } from '../src/canvas/toolbar'

const board: PlacedBoard = { name: 'A', title: 'A', hash: '', x: 0, y: 0, width: 400, height: 300 }
const buttons = (tool: Tool, boards: PlacedBoard[] = [board]) =>
  renderToStaticMarkup(
    <Toolbar tool={tool} onTool={() => {}} boards={boards} onPlay={() => {}} layoutMode="phone" />,
  ).match(/<button[^>]*>/g) ?? []
const named = (list: string[], name: string) => list.find((tag) => tag.includes(`aria-label="${name}"`)) ?? ''

describe('Toolbar', () => {
  it('names every tool without its tooltip, and marks only the active one as pressed', () => {
    const list = buttons('comment')
    expect(named(list, 'Move (V)')).toContain('aria-pressed="false"')
    expect(named(list, 'Hand (H)')).toContain('aria-pressed="false"')
    expect(named(list, 'Comment (C)')).toContain('aria-pressed="true"')
    expect(named(list, 'Play an artboard')).not.toBe('')
  })

  it('disables Play on a page with no boards', () => {
    expect(named(buttons('move', []), 'Play an artboard')).toContain('disabled=""')
    expect(named(buttons('move'), 'Play an artboard')).not.toContain('disabled=""')
  })
})
