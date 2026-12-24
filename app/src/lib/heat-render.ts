import type { Browser } from 'playwright-core'
import sharp from 'sharp'
import { isVersionRef } from './approved-versions'
import { inspectBoard, withBrowser } from './board-check'
import { closureOf } from './closure'
import { designDir } from './design-dir'
import { type HeatMap, heatMap, type Pixels } from './heat-map'

/** One version to render: a board of the design folder, or of an older version, as `/b/at/<ref>/` names it. */
export type HeatSide = { board: string; at: string | null; width: number; height: number }

const ADDRESS = /^\/b\/(?:at\/([^/?]+)\/)?([A-Za-z][A-Za-z0-9]*)(?:\?.*)?$/
const MOST_PIXELS = 40_000_000

/** Reads the address of a frame, as `ChangeSide.src` holds it. Only the frames of this server are accepted. */
export const heatSideOf = (src: string | null, width: number, height: number): HeatSide | null => {
  const [, at, board] = ADDRESS.exec(src ?? '') ?? []
  if (!board || (at !== undefined && !isVersionRef(at))) return null
  if (![width, height].every((side) => Number.isInteger(side) && side > 0) || width * height > MOST_PIXELS) return null
  return { board, at: at ?? null, width, height }
}

const contentOf = async ({ board, at }: HeatSide): Promise<string> => (at === null ? (await closureOf(board)).render : at)

const render = async (browser: Browser, base: string, side: HeatSide, theme: string, now: number): Promise<Pixels> => {
  const { board, at, width, height } = side
  const which = at === null ? 'new' : 'old'
  const path = `${at === null ? '' : `at/${at}/`}${board}?theme=${theme}`
  const { png, fatal } = await inspectBoard(browser, base, { name: path, width, height }, now)
  if (!png) throw new Error(`The ${which} version did not render: ${fatal ?? 'no picture'}`)
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

const KEPT = 500
const done = new Map<string, HeatMap>()
const running = new Map<string, Promise<HeatMap>>()
let turn: Promise<unknown> = Promise.resolve()

/**
 * The heat map of two versions in one theme. A pair is rendered once, and one pair at a time, because
 * the list of a page asks for many.
 */
export const heatOf = async (base: string, before: HeatSide, after: HeatSide, theme: string): Promise<HeatMap> => {
  const keyOf = async () =>
    JSON.stringify([designDir(), theme, before, after, await contentOf(before), await contentOf(after)])
  const key = await keyOf()
  const known = done.get(key) ?? running.get(key)
  if (known) return known
  const work = turn.then(async () => {
    const heat = await withBrowser(async (browser) => {
      // Both versions see the same clock, so a board that shows the time does not look changed.
      const now = Date.now()
      return heatMap(await render(browser, base, before, theme, now), await render(browser, base, after, theme, now))
    })
    // A save during the render would store the new picture under the old content.
    if ((await keyOf()) === key) done.set(key, heat)
    for (const old of done.keys()) {
      if (done.size <= KEPT) break
      done.delete(old)
    }
    return heat
  })
  turn = work.catch(() => {})
  running.set(key, work)
  try {
    return await work
  } finally {
    running.delete(key)
  }
}
