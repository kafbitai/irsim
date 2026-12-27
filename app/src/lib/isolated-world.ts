import type { Page } from 'playwright-core'

/**
 * A JavaScript world of its own on a page: it shares the document with the board and none of its globals or
 * patched prototypes, and the content security policy of the board does not apply to it.
 */
export type IsolatedWorld = {
  load: (script: string) => Promise<void>
  /** Runs `fn` with a copy of `arg` and returns a copy of the result. `fn` cannot use its closure. */
  run: <A, R>(fn: (arg: A) => R | Promise<R>, arg: A) => Promise<R>
  close: () => Promise<void>
}

export const openIsolatedWorld = async (page: Page): Promise<IsolatedWorld> => {
  const session = await page.context().newCDPSession(page)
  const { frameTree } = await session.send('Page.getFrameTree')
  const { executionContextId } = await session.send('Page.createIsolatedWorld', {
    frameId: frameTree.frame.id,
    worldName: 'irsim-checks',
  })
  const evaluate = async (expression: string): Promise<unknown> => {
    const { result, exceptionDetails } = await session.send('Runtime.evaluate', {
      expression,
      contextId: executionContextId,
      awaitPromise: true,
      returnByValue: true,
    })
    if (exceptionDetails)
      throw new Error(exceptionDetails.exception?.description?.split('\n')[0] ?? exceptionDetails.text)
    return result.value
  }
  return {
    load: async (script) => {
      await evaluate(`${script};undefined`)
    },
    run: async <A, R>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R> =>
      (await evaluate(`(${fn.toString()})(${JSON.stringify(arg)})`)) as R,
    close: () => session.detach(),
  }
}
