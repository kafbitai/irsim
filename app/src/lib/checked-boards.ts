import { createHash } from 'node:crypto'
import type { BoardTarget, CheckResult } from './board-check'
import { BOARD_NAME, boardExists, boardNameOf } from './board-name'
import { closureOf } from './closure'
import { designDir } from './design-dir'
import { PAGE_CHECK_CODES, type PageCheckConfig } from './page-checks'

/** `exceptions` holds the index of each exception that hid a finding. It is missing when the page checks did not finish. */
type Checked = { version: string; ok: boolean; exceptions?: number[] | undefined }

/** What the server checked since it started, kept on globalThis so the routes share it. */
const records = (): Map<string, Checked> => {
  const holder = globalThis as unknown as { __irsimCheckedBoards?: Map<string, Checked> }
  holder.__irsimCheckedBoards ??= new Map()
  return holder.__irsimCheckedBoards
}

const keyOf = (board: string): string => `${designDir()}\n${board}`

/** Changes with the board, a board it imports, the shared files, its size and props, and the checks and exceptions. */
export const versionOf = async (target: BoardTarget, config: PageCheckConfig): Promise<string> => {
  const { content, missing } = await closureOf(target.name)
  return createHash('sha1').update(JSON.stringify([content, missing, target, config])).digest('hex')
}

export const forgetChecks = (boards: string[]): void => {
  for (const board of boards) records().delete(keyOf(board))
}

/** `version` is the one from before the check, so a board that changed during it is checked again. */
export const recordCheck = (result: CheckResult, version: string): void => {
  if (result.notChecked) return
  records().set(keyOf(result.board), { version, ok: result.ok, exceptions: result.exceptions })
}

/** The check of the board as it is now, or undefined when there is none. */
export const currentCheck = async (target: BoardTarget, config: PageCheckConfig): Promise<Checked | undefined> => {
  const record = records().get(keyOf(target.name))
  return record && record.version === (await versionOf(target, config)) ? record : undefined
}

/** The board of a match such as `Dialog:12`, which names a source line. */
const sourceBoardOf = (match: unknown): string | undefined => {
  const name = typeof match === 'string' ? /^([A-Za-z][A-Za-z0-9]*):\d+$/.exec(match.trim())?.[1] : undefined
  return name && boardExists(name) ? name : undefined
}

/**
 * A warning for each exception that hides nothing. An exception is reported only when every board it can apply to
 * has a finished check of its current version, because until then one of them may still need it.
 */
export const unusedExceptions = async (targets: BoardTarget[], config: PageCheckConfig): Promise<string[]> => {
  const codes: readonly string[] = PAGE_CHECK_CODES
  const candidates = config.exceptions
    .map((exception, index) => ({ exception, index }))
    .filter(({ exception }) => codes.includes(exception.check) && config.levels[exception.check as (typeof PAGE_CHECK_CODES)[number]] !== 'off')
  if (candidates.length === 0) return []
  const boards = await Promise.all(
    targets
      .filter((target) => BOARD_NAME.test(target.name))
      .map(async (target) => {
        const { boards: sources, source } = await closureOf(target.name)
        return { name: target.name, sources: new Set([...Object.keys(sources), source]), check: await currentCheck(target, config) }
      }),
  )
  return candidates.flatMap(({ exception, index }) => {
    const { check, board, match } = exception
    const only = typeof board === 'string' && board !== '' && board !== '*' ? boardNameOf(board) : undefined
    const drawnIn = sourceBoardOf(match)
    const needed = boards.some(
      (one) =>
        (only === undefined || one.name === only) &&
        (drawnIn === undefined || one.sources.has(drawnIn)) &&
        (one.check?.exceptions === undefined || one.check.exceptions.includes(index)),
    )
    if (needed) return []
    const scope = [board ? ` on ${board}` : '', match ? ` matching "${match}"` : ''].join('')
    return [
      `rules.json exceptions[${index}]: exception for ${check}${scope} matches nothing (fix: remove this exception from design/rules.json, or correct it)`,
    ]
  })
}
