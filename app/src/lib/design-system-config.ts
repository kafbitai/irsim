import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { designDir } from './design-dir'

export const CONFIG_NAME = 'design-system.json'

/** `sections` holds `<page>` or `<page>/<section>` keys, and is absent until a person chooses. */
export type DesignSystemConfig = { sections?: string[]; ignoredDuplicates: string[] }

const MALFORMED = `design/${CONFIG_NAME} is not valid. Fix the file, then try again.`

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string' && entry !== '')

export const sectionKey = (page: string, section?: string): string =>
  section ? `${page}/${section}` : page

export const readDesignSystemConfig = (dir: string = designDir()): DesignSystemConfig => {
  const file = join(dir, CONFIG_NAME)
  if (!existsSync(file)) return { ignoredDuplicates: [] }
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error(MALFORMED)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(MALFORMED)
  const { sections, ignoredDuplicates = [] } = parsed as Record<string, unknown>
  if (sections !== undefined && !isTextList(sections)) throw new Error(MALFORMED)
  if (!isTextList(ignoredDuplicates)) throw new Error(MALFORMED)
  return { ...(sections === undefined ? {} : { sections }), ignoredDuplicates }
}

export const writeDesignSystemConfig = (
  config: DesignSystemConfig,
  dir: string = designDir(),
): void => {
  mkdirSync(dir, { recursive: true })
  const tmp = join(dir, `.${CONFIG_NAME}.${process.pid}.${Date.now()}.tmp`)
  writeFileSync(tmp, `${JSON.stringify({ version: 1, ...config }, null, 2)}\n`, 'utf8')
  renameSync(tmp, join(dir, CONFIG_NAME))
}

export const setDuplicateIgnored = (id: string, ignored: boolean, dir: string = designDir()): void => {
  const config = readDesignSystemConfig(dir)
  const rest = config.ignoredDuplicates.filter((entry) => entry !== id)
  writeDesignSystemConfig({ ...config, ignoredDuplicates: ignored ? [...rest, id] : rest }, dir)
}
