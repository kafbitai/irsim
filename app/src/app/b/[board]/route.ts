import { BOARD_NAME, boardNameOf } from '../../../lib/board-name'
import { boardFileName } from '../../../lib/board-file.mjs'
import { closureOf } from '../../../lib/closure'
import { designDir } from '../../../lib/design-dir'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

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

const fileOf = (name: string): string => boardFileName(designDir(), name) ?? `${name}.html`

const envFor = (
  board: string,
  names: string[],
  source: string,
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

// Bump when the frame document's shape changes: the closure hash covers the boards, not this
// route, and a stale 304 hands the new runtime a document it cannot read.
const FORMAT = 'f7'

const ZOOM_GUARD =
  "addEventListener('wheel',function(e){if(!(e.ctrlKey||e.metaKey))return;e.preventDefault();" +
  "parent.postMessage({type:'wheel',board:(window.__CANVAS_ENV__||{}).board,details:{deltaX:e.deltaX," +
  "deltaY:e.deltaY,deltaMode:e.deltaMode,ctrlKey:e.ctrlKey,metaKey:e.metaKey,clientX:e.clientX," +
  "clientY:e.clientY}},'*')},{passive:false,capture:true})"

const matches = (header: string | null, etag: string): boolean =>
  header !== null &&
  header
    .split(',')
    .map((part) => part.trim().replace(/^W\//, ''))
    .some((part) => part === etag || part === '*')

/**
 * A board as the frame loads it: the root's head with `./support.js` pointed at our runtime, an
 * empty `<board>` or `<x-dc>` matching the source, the canvas env, the root source once in `<template id="irsim-root">` (`&` and `<`
 * escaped, so no board text can end the template) and every imported board in `#irsim-bundle`, so the
 * frame makes no further request. Tokens reach the source in the runtime, so a colour change also
 * moves hex values inside `<style>` and inside a component's own script.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ board: string }> },
): Promise<Response> {
  // Boards link to each other as `X.html` (or the legacy `X.dc.html`), and a click loads that URL into the frame.
  const board = boardNameOf((await params).board)
  if (!BOARD_NAME.test(board)) {
    return new Response('invalid board name', { status: 400 })
  }
  const { boards, missing, hash, shared, source: sourceBoard, props: frameProps } = await closureOf(board)
  const source = boards[board]
  if (source === undefined) {
    return new Response(`no board named ${board}`, { status: 404 })
  }
  if (new URL(request.url).searchParams.get('raw') === '1') {
    return new Response(source, {
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' },
    })
  }
  const theme = new URL(request.url).searchParams.get('theme')
  const props = theme === 'dark' || theme === 'light' ? { theme, ...frameProps } : frameProps
  const etag = `"${FORMAT}-${hash}${props === frameProps ? '' : `-${theme}`}"`
  const headers = { 'Cache-Control': 'no-cache', ETag: etag }
  if (matches(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers })
  }
  const escape = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')
  const imports = Object.fromEntries(Object.entries(boards).filter(([name]) => name !== board))
  const bundle = escape({ root: board, boards: imports, missing, shared: shared.modules })
  const root = /<(x-dc|board)[\s>]/.exec(source)?.[1] ?? 'board'
  const open = source.search(/<(?:x-dc|board)[\s>]/)
  const shell = open < 0 ? source : `${source.slice(0, open)}<${root}></${root}>\n</body>\n</html>\n`
  const style = shared.css
    ? `<style data-irsim-shared>${shared.css.replace(/<\/style/gi, '<\\/style')}</style>`
    : ''
  const head = /<head(?:\s[^>]*)?>/i.exec(shell)
  const html = (
    head && style
      ? `${shell.slice(0, head.index + head[0].length)}${style}${shell.slice(head.index + head[0].length)}`
      : shell
  )
    .replace(
      /<script\s+src="\.\/support\.js"\s*><\/script>/g,
      '<script type="module" src="/runtime/support.js"></script>',
    )
    .replace(
      '</head>',
      () =>
        (head ? '' : style) +
        `<script>window.__CANVAS_ENV__=${escape(envFor(board, Object.keys(boards), sourceBoard, props))}</script>` +
        `<script>${ZOOM_GUARD}</script>` +
        `<script type="application/json" id="irsim-bundle">${bundle}</script>` +
        `<template id="irsim-root">${source.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</template></head>`,
    )
  return new Response(html, {
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  })
}
