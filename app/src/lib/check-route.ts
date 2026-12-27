import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NO_CHROMIUM, checkBoards, type BoardTarget, type Theme } from './board-check'
import { boardFileName, currentFormOf } from './board-file.mjs'
import { type CanvasBoard, isLucideIcon } from './canvas-pages'
import { designDir } from './design-dir'
import { loadPageCheckConfig } from './page-checks'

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
  return {
    name,
    width: placed?.width ?? DEFAULT_SIZE.width,
    height: placed?.height ?? DEFAULT_SIZE.height,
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

export const runChecks = async (request: Request, targets: BoardTarget[]): Promise<Response> => {
  try {
    return Response.json(await checkBoards(selfBase(request), targets, loadPageCheckConfig(designDir())))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return Response.json({ error: message }, { status: message === NO_CHROMIUM ? 503 : 500 })
  }
}

export const iconWarning = (icon: string | undefined): string | null =>
  icon !== undefined && !isLucideIcon(icon) ? `page icon "${icon}" is not a Lucide icon` : null
