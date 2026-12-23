import { type Root, createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { ReactNode } from 'react'

/** Runs components that draw nothing, with the least of a document that React needs for that. */
export const openEffectsRoot = (getElementById: (id: string) => unknown = () => null) => {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    HTMLIFrameElement: globalThis.HTMLIFrameElement,
  }
  const page = Object.assign(new EventTarget(), { nodeType: 9, activeElement: null, getElementById })
  const container = Object.assign(new EventTarget(), {
    nodeType: 1,
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument: page,
    textContent: '',
  })
  Object.assign(globalThis, { document: page, window: globalThis, HTMLIFrameElement: class {} })
  const root: Root = createRoot(container as unknown as Element)
  return {
    render: (node: ReactNode) => flushSync(() => root.render(node)),
    close: async () => {
      flushSync(() => root.unmount())
      // React reads `window` once more in a task of its own.
      await new Promise((done) => setTimeout(done, 0))
      Object.assign(globalThis, saved)
    },
  }
}
