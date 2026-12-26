import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NO_CHROMIUM, checkBoards, type BoardTarget } from './board-check'
import { boardFileName } from './board-file.mjs'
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

const hasThemeOption = (sourceName: string, dir: string): boolean => {
  const file = boardFileName(dir, sourceName)
  if (!file) return false
  try {
    const source = readFileSync(join(dir, file), 'utf8')
    const match = /data-props=(?:'([^']*)'|"([^"]*)")/.exec(source)
    const raw = match?.[1] ?? match?.[2]
    if (!raw) return false
    const props = JSON.parse(decodeEntities(raw)) as Record<string, { options?: unknown } | undefined>
    return Object.values(props).some(
      (prop) => Array.isArray(prop?.options) && prop.options.includes('light') && prop.options.includes('dark'),
    )
  } catch {
    return false
  }
}

export const themesOf = (name: string, placed?: CanvasBoard, dir?: string): Array<'light' | 'dark'> | undefined => {
  const fixed = placed?.props?.theme
  if (fixed === 'light' || fixed === 'dark') return [fixed]
  if (!dir) return undefined
  return hasThemeOption(placed?.board || name, dir) ? ['light', 'dark'] : undefined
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
    const dir = designDir()
    const withThemes = targets.map((t) =>
      t.themes ? t : { ...t, ...(hasThemeOption(t.name, dir) ? { themes: ['light', 'dark'] as Array<'light' | 'dark'> } : {}) },
    )
    return Response.json(await checkBoards(selfBase(request), withThemes, loadPageCheckConfig(dir)))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return Response.json({ error: message }, { status: message === NO_CHROMIUM ? 503 : 500 })
  }
}

export const iconWarning = (icon: string | undefined): string | null =>
  icon !== undefined && !isLucideIcon(icon) ? `page icon "${icon}" is not a Lucide icon` : null
