export type JsonProblem = {
  line: number
  column: number
  reason: string
  /** Up to three lines around the problem, cut around its column. */
  lines: { line: number; text: string }[]
}

/** What `/api/pages` and `/api/pages/<id>` answer when `canvas.json` is not valid JSON. */
export type FileProblem = JsonProblem & { file: string }

const CUT = 64
const SPACE = /[ \t\n\r]/
const LITERAL = /true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
// JSON does not allow a control character in a text.
// oxlint-disable-next-line no-control-regex
const STRING = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y

const ITEMS: Record<string, string> = { pages: 'a page', boards: 'a board', sections: 'a section' }

class Found extends Error {
  constructor(
    readonly at: number,
    readonly reason: string,
  ) {
    super(reason)
  }
}

/** The first place where `text` stops being JSON. The error of `JSON.parse` does not always have one. */
function scan(text: string): Found | null {
  let at = 0
  const skip = () => {
    while (at < text.length && SPACE.test(text[at] ?? '')) at += 1
  }
  const stop = (reason: string, where = at): never => {
    throw where >= text.length
      ? new Found(text.length, 'The file ends before the JSON is complete.')
      : new Found(where, reason)
  }
  const match = (pattern: RegExp) => {
    pattern.lastIndex = at
    const found = pattern.exec(text)?.[0]
    if (found !== undefined) at += found.length
    return found
  }
  const string = (reason: string): string => {
    if (text[at] !== '"') stop(reason)
    return match(STRING) ?? stop('This text has no closing quote, or a character that JSON does not allow.')
  }
  const list = (close: string, key: string, item: () => void) => {
    const open = at
    at += 1
    skip()
    if (text[at] === close) return void (at += 1)
    for (;;) {
      if (text[at] === ',') stop(`A comma stands where ${ITEMS[key] ?? 'a value'} should be.`)
      item()
      skip()
      if (text[at] === close) return void (at += 1)
      if (text[at] !== ',') {
        stop(
          text[at] === ']' || text[at] === '}'
            ? `This does not close the "${text[open]}" that is open.`
            : 'A comma is missing before this.',
        )
      }
      const comma = at
      at += 1
      skip()
      if (text[at] === close) stop('The last item has a comma after it.', comma)
    }
  }
  const value = (key: string): void => {
    skip()
    if (text[at] === '{') {
      return list('}', '', () => {
        const name = string('A name in double quotes should be here.').slice(1, -1)
        skip()
        if (text[at] !== ':') stop('A colon is missing before this.')
        at += 1
        value(name)
      })
    }
    if (text[at] === '[') return list(']', key, () => value(''))
    if (text[at] === '"') return void string('')
    if (match(LITERAL) === undefined) stop('This is not a JSON value.')
  }
  try {
    value('')
    skip()
    if (at < text.length) stop('There is more text after the end of the JSON.')
    return null
  } catch (error) {
    if (error instanceof Found) return error
    throw error
  }
}

export function jsonProblem(text: string): JsonProblem | null {
  const found = scan(text)
  if (!found) return null
  const before = text.slice(0, found.at).split('\n')
  const line = before.length
  const column = (before.at(-1)?.length ?? 0) + 1
  const from = Math.max(0, column - CUT / 2)
  const cut = (source: string) => {
    if (source.length <= CUT) return source
    const start = Math.min(from, Math.max(0, source.length - CUT))
    return `${start > 0 ? '…' : ''}${source.slice(start, start + CUT)}${start + CUT < source.length ? '…' : ''}`
  }
  const all = text.split('\n').map((source) => source.replace(/\r$/, ''))
  const lines = [line - 1, line, line + 1]
    .filter((number) => number >= 1 && number <= all.length)
    .map((number) => ({ line: number, text: cut(all[number - 1] ?? '') }))
  return { line, column, reason: found.reason, lines }
}
