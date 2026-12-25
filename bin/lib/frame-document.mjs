/** Runs in Node for the frames of the export, and in the browser for the old versions (`old-frame.js`). */

export const jsonForScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

export const NOINDEX = '<meta name="robots" content="noindex, nofollow">'

/**
 * What a frame needs from its viewer: Ctrl and the wheel zoom the viewer, not the browser page. A
 * frame opened in its own tab has no viewer, so it follows the links of the board itself.
 */
const VIEWER = `addEventListener('wheel', (e) => {
  if (parent === window || !(e.ctrlKey || e.metaKey)) return
  e.preventDefault()
  parent.postMessage({ type: 'wheel', details: { deltaY: e.deltaY, deltaMode: e.deltaMode, clientX: e.clientX, clientY: e.clientY } }, '*')
}, { passive: false, capture: true })
if (parent === window) addEventListener('message', ({ source, data }) => {
  if (source !== window) return
  // The old frames are one page, so they have no address by board name.
  if (data?.type === 'navigate' && !location.search) location.href = './' + data.details.target + '.html'
  if (data?.type === 'open-url') open(data.details.href, '_blank', 'noopener')
})`

/**
 * One board as a frame the runtime can boot: the board's own head (with `./support.js` pointed at
 * the exported runtime), an empty `<board>` or `<x-dc>` matching the source, the canvas env, the
 * root source in `<template id="irsim-root">`, and in `#irsim-bundle` the URL of the source of every
 * board it imports. Mirrors `app/src/app/b/[board]/route.ts`, which embeds those sources.
 */
export const frameDocument = ({ source, board, file = board, props, imports, missing, modules, css, runtime }) => {
  const bundle = jsonForScript({ root: board, boards: {}, sources: imports, missing, shared: modules })
  const env = {
    board,
    ...(file !== board ? { source: file } : {}),
    ...(props && typeof props === 'object' && !Array.isArray(props) ? { props } : {}),
    locale: 'ar',
    rev: 0,
    tokens: {},
    strings: {},
    values: {},
  }
  const root = /<(x-dc|board)[\s>]/.exec(source)?.[1] ?? 'board'
  const open = source.search(/<(?:x-dc|board)[\s>]/)
  const shell = open < 0 ? source : `${source.slice(0, open)}<${root}></${root}>\n</body>\n</html>\n`
  // Next to the frame, so a URL in it resolves as in a <style> of the frame.
  const style = css ? '<link rel="stylesheet" href="./shared.css" data-irsim-shared>' : ''
  const head = /<head(?:\s[^>]*)?>/i.exec(shell)
  const styled =
    head && style
      ? `${shell.slice(0, head.index + head[0].length)}${style}${shell.slice(head.index + head[0].length)}`
      : shell
  const document = styled.replace(
    /<script\s+src="\.\/support\.js"\s*><\/script>/g,
    () => `<script type="module" src="${runtime}"></script>`,
  )
  const injected =
    (head ? '' : style) +
    `<script>window.__CANVAS_ENV__=${jsonForScript(env)}</script>` +
    `<script>${VIEWER}</script>` +
    `<script type="application/json" id="irsim-bundle">${bundle}</script>` +
    `<template id="irsim-root">${source.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</template>` +
    NOINDEX
  return document.includes('</head>') ? document.replace('</head>', () => `${injected}</head>`) : document
}
