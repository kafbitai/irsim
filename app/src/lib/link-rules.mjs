import { boardOfHref, isAppRoute } from './board-href.mjs'
import { listed, splitBoard } from './design-rules.mjs'

const TAG = /<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi
const ATTRIBUTE = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const CLICK_LISTENER = /\.addEventListener\(\s*["'`]click["'`]|\.onclick\s*=/

/**
 * The `href` of each `<a>` whose click nothing in the board handles. A click handler on the link,
 * around it or inside it counts, because the click bubbles through all three.
 */
const plainLinks = (markup) => {
  const links = []
  const open = []
  for (const [, close, name, text] of markup.matchAll(TAG)) {
    const tag = name.toLowerCase()
    if (close) {
      const at = open.findLastIndex((one) => one.tag === tag)
      if (at >= 0) open.length = at
      continue
    }
    const attributes = new Map()
    for (const [, key, double, single, bare] of text.matchAll(ATTRIBUTE)) {
      if (!attributes.has(key.toLowerCase())) attributes.set(key.toLowerCase(), double ?? single ?? bare ?? '')
    }
    const element = { tag, handled: attributes.has('onclick') || open.at(-1)?.handled === true, href: undefined }
    if (tag === 'a') element.href = attributes.get('href')
    if (attributes.has('onclick')) for (const one of open) one.inside = true
    if (element.href !== undefined) links.push(element)
    if (!VOID.has(tag) && !text.endsWith('/')) open.push(element)
  }
  return links.filter((link) => !link.handled && !link.inside).map((link) => link.href.trim())
}

/**
 * Warns once per board about links that open no board in Play. `names` holds every board and state
 * frame of the folder. A link with a `{{value}}` is not reported: its target is known only when the
 * board runs. A board whose script listens for clicks itself is not reported either.
 */
export const lintBoardLinks = (boards, names, add) => {
  for (const { file, source } of boards) {
    const { markup, script } = splitBoard(source)
    if (CLICK_LISTENER.test(script)) continue
    const dead = plainLinks(markup).filter((href) => {
      if (href.includes('{{')) return false
      const board = boardOfHref(href)
      return board === null ? isAppRoute(href) : !names.has(board)
    })
    if (dead.length === 0) continue
    add(
      'warning',
      file,
      '',
      'board-dead-link',
      `${file} has links that open no board in Play mode: ${listed([...new Set(dead)])}`,
      'link to a board with href="BoardName.html", or handle the click in the board with onClick="{{handler}}" and call event.preventDefault() in the handler',
    )
  }
}
