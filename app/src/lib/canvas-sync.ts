import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import {
  canvasSnapshot,
  completed,
  invalid,
  locked,
  placedOnly,
  readCanvas,
  recordSections,
  setCanvasSnapshot,
  syncDisk,
  unreadable,
  writeCanvas,
} from './canvas-file'
import type { CanvasFile } from './canvas-layout'
import { designDir } from './design-dir'
import { subscribe } from './events'
import { keepPlacements } from './person-edits'

const run = promisify(execFile)
const GIT_POLL_MS = 100
const GIT_WAIT_MS = 10_000

/** Waits while git holds `index.lock`, at most `GIT_WAIT_MS`. A checkout writes the files first and moves HEAD just after it drops the lock. */
const gitSettled = async (): Promise<void> => {
  try {
    const dir = designDir()
    const { stdout } = await run('git', ['-C', dir, 'rev-parse', '--git-path', 'index.lock'])
    const lock = resolve(dir, stdout.trim())
    const end = Date.now() + GIT_WAIT_MS
    while (existsSync(lock) && Date.now() < end) await sleep(GIT_POLL_MS)
    await sleep(GIT_POLL_MS)
  } catch {
    return
  }
}

const readValid = async (): Promise<CanvasFile | null> => {
  try {
    const file = await completed(await readCanvas())
    return file === null || unreadable(file) ? null : (file as CanvasFile)
  } catch {
    return null
  }
}

/** Lays out and takes over what another program wrote to `canvas.json`. */
export const syncCanvas = async (): Promise<void> => {
  const written = await readValid()
  if (!written || JSON.stringify(written) === JSON.stringify(canvasSnapshot())) return
  await gitSettled()
  await locked(async () => {
    const file = await readValid()
    if (!file) return
    const prev = canvasSnapshot()
    if (!prev && !invalid(file)) return setCanvasSnapshot(file)
    const kept = prev ? await keepPlacements(prev, file) : null
    const canvas = kept?.canvas ?? file
    const next = (await syncDisk(prev ?? placedOnly(file), canvas)) ?? (canvas === file ? null : canvas)
    if (!next) {
      if (invalid(file)) return
      setCanvasSnapshot(file)
      return recordSections(file)
    }
    if (invalid(next)) return
    const reread = await readValid()
    if (!reread || JSON.stringify(reread) !== JSON.stringify(file)) return
    await writeCanvas(next)
    kept?.report(next)
  })
}

/** Starts, once per process, the sync that lays out boards an agent wrote to `canvas.json`. */
export const startCanvasSync = (): void => {
  const holder = globalThis as unknown as { __irsimCanvasSync?: boolean }
  if (holder.__irsimCanvasSync) return
  holder.__irsimCanvasSync = true
  void locked(async () => {
    if (canvasSnapshot()) return
    const file = await readValid()
    if (file && !invalid(file)) setCanvasSnapshot(file)
  }).catch(() => undefined)
  subscribe((event) => {
    if (event.event === 'canvas') void syncCanvas().catch(() => undefined)
  })
}
