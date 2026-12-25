import { keySharedCss, keySharedStyles } from './shared-css.mjs'
import type { Shared } from './shared-folder'

/** Injected as `window.__CANVAS_ENV__`; the runtime in `public/runtime/` reads it. */
type CanvasEnv = {
  board: string
  source?: string
  props?: Record<string, unknown>
  file: string
  files: Record<string, string>
  locale: 'ar' | 'en'
  rev: number
  tokens: Record<string, unknown>
  strings: Record<string, string>
  values: Record<string, Record<string, string>>
}

const envFor = (
  board: string,
  names: string[],
  source: string,
  fileOf: (name: string) => string,
  props?: Record<string, unknown>,
): CanvasEnv => ({
  board,
  ...(source !== board ? { source } : {}),
  ...(props ? { props } : {}),
  file: fileOf(source),
  files: Object.fromEntries(names.map((name) => [name, fileOf(name === board ? source : name)])),
  locale: 'ar',
  rev: 0,
  tokens: {},
  strings: {},
  values: {},
})

const ZOOM_GUARD =
  "addEventListener('wheel',function(e){if(!(e.ctrlKey||e.metaKey))return;e.preventDefault();" +
  "parent.postMessage({type:'wheel',board:(window.__CANVAS_ENV__||{}).board,details:{deltaX:e.deltaX," +
  "deltaY:e.deltaY,deltaMode:e.deltaMode,ctrlKey:e.ctrlKey,metaKey:e.metaKey,clientX:e.clientX," +
  "clientY:e.clientY}},'*')},{passive:false,capture:true})"

/** What a frame needs, from the folder on disk or from an old version of it. */
export type FrameSource = {
  boards: Record<string, string>
  missing: string[]
  shared: Pick<Shared, 'css' | 'modules'>
  /** The board file the frame renders. */
  source: string
  props?: Record<string, unknown> | undefined
}

/**
 * A board as the frame loads it: the root's head with `./support.js` pointed at our runtime, an
 * empty `<board>` or `<x-dc>` matching the source, the canvas env, the root source once in `<template id="irsim-root">` (`&` and `<`
 * escaped, so no board text can end the template) and every imported board in `#irsim-bundle`, so the
 * frame makes no further request. Tokens reach the source in the runtime, so a colour change also
 * moves hex values inside `<style>` and inside a component's own script.
 */
export const frameDocument = (
  board: string,
  source: string,
  { boards, missing, shared, source: sourceBoard, props }: FrameSource,
  fileOf: (name: string) => string,
  /** Lets the board `fetch` the files of `shared/`, see `sharedHeaders`. */
  key: string,
): string => {
  const escape = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')
  const keyedSource = keySharedStyles(source, key)
  const imports = Object.fromEntries(
    Object.entries(boards)
      .filter(([name]) => name !== board)
      .map(([name, html]) => [name, keySharedStyles(html, key)]),
  )
  const bundle = escape({ root: board, boards: imports, missing, shared: shared.modules })
  const root = /<(x-dc|board)[\s>]/.exec(keyedSource)?.[1] ?? 'board'
  const open = keyedSource.search(/<(?:x-dc|board)[\s>]/)
  const shell = open < 0 ? keyedSource : `${keyedSource.slice(0, open)}<${root}></${root}>\n</body>\n</html>\n`
  const style = shared.css
    ? `<style data-irsim-shared>${keySharedCss(shared.css, key).replace(/<\/style/gi, '<\\/style')}</style>`
    : ''
  // Before every other script of the board.
  const first = `${style}<script src="/runtime/prelude.js" data-key="${key}"></script>`
  const head = /<head(?:\s[^>]*)?>/i.exec(shell)
  return (
    head
      ? `${shell.slice(0, head.index + head[0].length)}${first}${shell.slice(head.index + head[0].length)}`
      : shell
  )
    .replace(
      /<script\s+src="\.\/support\.js"\s*><\/script>/g,
      '<script type="module" src="/runtime/support.js"></script>',
    )
    .replace(
      '</head>',
      () =>
        (head ? '' : first) +
        `<script>window.__CANVAS_ENV__=${escape(envFor(board, Object.keys(boards), sourceBoard, fileOf, props))}</script>` +
        `<script>${ZOOM_GUARD}</script>` +
        `<script type="application/json" id="irsim-bundle">${bundle}</script>` +
        `<template id="irsim-root">${keyedSource.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</template></head>`,
    )
}
