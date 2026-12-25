import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dataDir } from '../data-dir'
import type { Council } from './council-types'

const ID = /^k_[a-z0-9]+$/

export const councilDir = (id: string): string => join(dataDir(), 'council', id)
export const evidenceDir = (id: string): string => join(councilDir(id), 'evidence')
export const seatLogDir = (id: string, seat: number): string => join(councilDir(id), 'runs', 'review', `seat-${seat + 1}`)

export const newCouncilId = (): string =>
  `k_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`

const fileOf = (id: string): string => join(councilDir(id), 'council.json')

export const saveCouncil = async (council: Council): Promise<void> => {
  await mkdir(councilDir(council.id), { recursive: true })
  const file = fileOf(council.id)
  const temp = `${file}.${process.pid}`
  await writeFile(temp, `${JSON.stringify(council, null, 2)}\n`)
  await rename(temp, file)
}

export const readCouncil = async (id: string): Promise<Council | null> => {
  if (!ID.test(id)) return null
  try {
    return JSON.parse(await readFile(fileOf(id), 'utf8')) as Council
  } catch {
    return null
  }
}

/** The newest council of a board. An id starts with its time, so the names sort by age. */
export const latestCouncil = async (page: string, board: string): Promise<Council | null> => {
  const ids = await readdir(join(dataDir(), 'council')).catch(() => [])
  for (const id of ids.sort().reverse()) {
    const council = await readCouncil(id)
    if (council?.page === page && council.board === board) return council
  }
  return null
}
