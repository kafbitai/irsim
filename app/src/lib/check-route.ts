import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NO_CHROMIUM, checkBoards, type BoardTarget, type CheckResult, type Theme } from './board-check'
import { boardFileName, currentFormOf } from './board-file.mjs'
import { type CanvasBoard, type CanvasPage, isLucideIcon } from './canvas-pages'
import { currentCheck, forgetChecks, recordCheck, unusedExceptions, versionOf } from './checked-boards'
import { designDir } from './design-dir'
import { type PageCheckConfig, loadPageCheckConfig } from './page-checks'

/** A board that is on disk but not yet in canvas.json gets this size. */
export const DEFAULT_SIZE = { width: 1440, height: 900 }

const decodeEntities = (raw: string): string =>
  raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

type BoardProp = { default?: unknown; options?: unknown } | null | undefined

/**
 * True for a board that only shows other boards in one fixed state: its markup is imports and nothing else, and
 * its one option is the theme.
 */
const isStateBoard = (source: string, props: Record<string, BoardProp>): boolean => {
  if (Object.keys(props).some((name) => name !== 'theme' && !name.startsWith('$'))) return false
  const markup = /<board(?:\s[^>]*)?>([\s\S]*)<\/board>/.exec(currentFormOf(source))?.[1]
  if (markup === undefined) return false
  const own = markup.replace(/<!--[\s\S]*?-->|<helmet[\s>][\s\S]*?<\/helmet>/g, '')
  return (
    /<import\s/.test(own) &&
    own.replace(/<import\s(?:"[^"]*"|'[^']*'|[^>"'])*>\s*<\/import>/g, '').trim() === ''
  )
}

/**
 * The themes to measure a board in, its default first. A board that shows one fixed state is measured in its
 * default theme only, to save time: the board it shows is measured in both, but not in that state.
 */
export const themesOf = (name: string, placed?: CanvasBoard, dir?: string): Theme[] | undefined => {
  const fixed = placed?.props?.theme
  if (fixed === 'light' || fixed === 'dark') return [fixed]
  if (!dir) return undefined
  const sourceName = placed?.board || name
  const file = boardFileName(dir, sourceName)
  if (!file) return undefined
  try {
    const source = readFileSync(join(dir, file), 'utf8')
    const match = /data-props=(?:'([^']*)'|"([^"]*)")/.exec(source)
    const props = JSON.parse(decodeEntities(match?.[1] ?? match?.[2] ?? '{}')) as Record<string, BoardProp>
    const options = props.theme?.options
    if (!Array.isArray(options) || !options.includes('light') || !options.includes('dark')) return undefined
    const first: Theme = props.theme?.default === 'dark' ? 'dark' : 'light'
    const placedState = sourceName !== name && Object.keys(placed?.props ?? {}).length > 0
    if (placedState || isStateBoard(source, props)) return [first]
    return [first, first === 'dark' ? 'light' : 'dark']
  } catch {
    return undefined
  }
}

export const targetOf = (name: string, placed?: CanvasBoard, dir?: string): BoardTarget => {
  const themes = themesOf(name, placed, dir)
  const scroll =
    typeof placed?.scroll === 'number' && Number.isFinite(placed.scroll) && placed.scroll > 0
      ? Math.round(placed.scroll)
      : undefined
  return {
    name,
    width: placed?.width ?? DEFAULT_SIZE.width,
    height: placed?.height ?? DEFAULT_SIZE.height,
    ...(scroll ? { scroll } : {}),
    ...(themes ? { themes } : {}),
  }
}

/**
 * The server checks itself on the port it listens on: `PORT`, which both `next dev --port` and
 * the standalone server set. The request's port is only a fallback, because a forwarded or
 * proxied URL names a port this machine may not serve.
 */
export const selfBase = (request: Request, port = process.env.PORT): string =>
  `http://localhost:${port || new URL(request.url).port}`

/** Checks the boards and records the version of each one that was checked. */
const runChecks = async (request: Request, targets: BoardTarget[], config: PageCheckConfig): Promise<CheckResult[]> => {
  const versions = new Map(
    await Promise.all(targets.map(async (target) => [target.name, await versionOf(target, config)] as const)),
  )
  if (targets.length === 0) return []
  const results = await checkBoards(selfBase(request), targets, config)
  for (const result of results) recordCheck(result, versions.get(result.board) ?? '')
  return results
}

const answer = async (check: () => Promise<CheckResult[]>): Promise<Response> => {
  try {
    return Response.json(await check())
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return Response.json({ error: message }, { status: message === NO_CHROMIUM ? 503 : 500 })
  }
}

export const checkBoardRoute = (request: Request, target: BoardTarget): Promise<Response> =>
  answer(() => runChecks(request, [target], loadPageCheckConfig(designDir())))

const iconWarning = (icon: string | undefined): string | null =>
  icon !== undefined && !isLucideIcon(icon) ? `page icon "${icon}" is not a Lucide icon` : null

const NAMED = 10

const named = (boards: string[]): string =>
  boards.length > NAMED ? `${boards.slice(0, NAMED).join(', ')} and ${boards.length - NAMED} more` : boards.join(', ')

/**
 * Checks the boards of a page. The `rest` parameter is `1` for the boards that have no check of their current
 * version, and `0` for all of them. A client that does not send it cannot ask for the rest, so it gets the names.
 * What is about the page and not about one board is in a last entry with the id of the page.
 */
export const checkPageRoute = (request: Request, page: CanvasPage, pages: CanvasPage[]): Promise<Response> =>
  answer(async () => {
    const rest = new URL(request.url).searchParams.get('rest')
    const dir = designDir()
    const config = loadPageCheckConfig(dir)
    const targets = page.boards.map((board) => targetOf(board.name, board, dir))
    if (rest !== '1') forgetChecks(targets.map((target) => target.name))
    const earlier = await Promise.all(targets.map((target) => currentCheck(target, config)))
    const results = await runChecks(request, targets.filter((_, index) => !earlier[index]), config)

    const icon = iconWarning(page.icon)
    const warnings = icon ? [icon] : []
    const left = results.filter((result) => result.notChecked).map((result) => result.board)
    if (left.length > 0) {
      const next =
        rest === null
          ? `Check them one by one: ${left.join(', ')}`
          : `Next, call design_canvas {action: "check", page: "${page.id}", rest: true} to check only these: ${named(left)}`
      warnings.push(`not checked: ${left.length} of ${targets.length} boards, because the check stopped at its time limit. ${next}`)
    }
    const everyTarget = pages.flatMap((one) => one.boards.map((board) => targetOf(board.name, board, dir)))
    if (targets.length > 0) warnings.push(...(await unusedExceptions(everyTarget, config)))

    const skipped = targets.flatMap((target, index) => {
      const check = earlier[index]
      return check ? [{ name: target.name, ok: check.ok }] : []
    })
    const failed = skipped.filter((one) => !one.ok).map((one) => one.name)
    const again = failed.length > 0 ? `. ${failed.length} of them had errors or warnings: ${failed.join(', ')}` : ''
    const notes =
      skipped.length > 0
        ? [`${skipped.length} of ${targets.length} boards did not change since their last check, so they were not checked again${again}`]
        : []
    const checked = results.filter((result) => !result.notChecked)
    if (warnings.length === 0 && notes.length === 0) return checked
    return [
      ...checked,
      { board: page.id, ok: warnings.length === 0, ms: 0, errors: [], warnings, ...(notes.length > 0 ? { notes } : {}) },
    ]
  })
