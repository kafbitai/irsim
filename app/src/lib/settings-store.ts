import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dataDir } from './data-dir'

export type QuestionMode = 'auto' | 'interview'

export type ProjectSettings = {
  questionMode: QuestionMode
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  questionMode: 'auto',
}

export const isQuestionMode = (value: unknown): value is QuestionMode =>
  value === 'auto' || value === 'interview'

const SETTINGS_FILE = 'settings.json'

/** Reads per-project local settings from `.irsim/settings.json`. Defaults to `{ questionMode: 'auto' }`. */
export const readSettings = async (): Promise<ProjectSettings> => {
  try {
    const raw = JSON.parse(await readFile(join(dataDir(), SETTINGS_FILE), 'utf8')) as unknown
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ...DEFAULT_SETTINGS }
    const mode = (raw as Record<string, unknown>).questionMode
    return {
      questionMode: isQuestionMode(mode) ? mode : DEFAULT_SETTINGS.questionMode,
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ...DEFAULT_SETTINGS }
    return { ...DEFAULT_SETTINGS }
  }
}

/** Updates per-project local settings in `.irsim/settings.json` atomically. */
export const updateSettings = async (patch: Partial<ProjectSettings>): Promise<ProjectSettings> => {
  const current = await readSettings()
  const next: ProjectSettings = {
    questionMode:
      patch.questionMode !== undefined && isQuestionMode(patch.questionMode)
        ? patch.questionMode
        : current.questionMode,
  }
  const dir = dataDir()
  await mkdir(dir, { recursive: true })
  const file = join(dir, SETTINGS_FILE)
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  await rename(temp, file)
  return next
}
