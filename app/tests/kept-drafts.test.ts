import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePastedImages } from '../src/canvas/comments/use-pasted-images'
import { KeepDrafts, hasKeptDrafts, useKept } from '../src/canvas/kept-drafts'
import { hasUnsent } from '../src/canvas/use-update'
import { openEffectsRoot } from './effects-root'

type Shown = { text: string; type: (text: string) => void; pasted: ReturnType<typeof usePastedImages> }

describe('KeepDrafts', () => {
  let root: ReturnType<typeof openEffectsRoot>
  let shown: Shown
  const noFields = { querySelectorAll: () => [] }

  function Box({ name }: { name: string }) {
    const [text, type] = useKept(name, '')
    shown = { text, type, pasted: usePastedImages([], name) }
    return null
  }
  /** `tab` is the key, so another tab removes the box and mounts a new one. */
  const show = (tab: string | null, name = 'prompt') =>
    root.render(createElement(KeepDrafts, null, tab && createElement(Box, { key: tab, name })))

  beforeEach(() => {
    root = openEffectsRoot()
  })
  afterEach(async () => {
    vi.unstubAllGlobals()
    await root.close()
  })

  it('gives the text of a box to the box with the same name in the other tab', () => {
    show('inspector')
    shown.type('Match the spacing')
    show('threads')
    expect(shown.text).toBe('Match the spacing')
    show('threads-reply', 'reply:p_1')
    expect(shown.text).toBe('')
  })

  it('keeps an image whose upload ends after the tab changed', async () => {
    let finish = (_: Response) => {}
    vi.stubGlobal('fetch', () => new Promise<Response>((done) => (finish = done)))
    show('inspector')
    shown.pasted.addFiles([new File(['x'], 'a.png', { type: 'image/png' })])
    show('threads')
    expect(shown.pasted.uploading).toBe(1)
    finish(Response.json({ id: 'image-1' }))
    await new Promise((done) => setTimeout(done, 10))
    expect(shown.pasted).toMatchObject({ images: ['image-1'], uploading: 0 })
  })

  it('counts a draft whose box is out of view as unsent, until the page closes', () => {
    show('inspector')
    shown.type('Match the spacing')
    show(null)
    expect(hasUnsent(noFields)).toBe(true)
    root.render(null)
    expect(hasKeptDrafts()).toBe(false)
  })
})
