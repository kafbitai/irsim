import { describe, expect, it, mock } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ComposerScope } from '../src/canvas/composer-model'

mock.module('../src/canvas/comments/use-session', () => ({
  useSession: () => ({ sessions: [], loaded: true, sessionId: null, pick: () => {} }),
}))
const { AgentComposer } = await import('../src/canvas/composer')

const html = (scope: ComposerScope, narrow = false) =>
  renderToStaticMarkup(<AgentComposer page="sales" scope={scope} narrow={narrow} onClearScope={() => {}} />)

const board: ComposerScope = { kind: 'board', name: 'Invoice', title: 'Invoice' }

describe('composer context chip', () => {
  it('can be removed for a selection and not for the page', () => {
    expect(html(board)).toContain('aria-label="Remove context"')
    expect(html({ kind: 'page', title: 'Sales' })).not.toContain('aria-label="Remove context"')
  })

  it('keeps an accessible name on every icon button of a narrow composer', () => {
    for (const name of ['Attach images', 'Options', 'Send'])
      expect(html(board, true)).toContain(`aria-label="${name}"`)
  })
})
