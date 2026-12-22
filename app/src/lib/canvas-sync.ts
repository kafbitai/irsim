import {
  canvasSnapshot,
  completed,
  invalid,
  linksOfUnplaced,
  locked,
  placedOnly,
  readCanvas,
  setCanvasSnapshot,
  unreadable,
  writeCanvas,
} from './canvas-file'
import { type CanvasFile, syncFromDisk } from './canvas-layout'
import { subscribe } from './events'
import { keepPlacements } from './person-edits'

const readValid = async (): Promise<CanvasFile | null> => {
  try {
    const file = await completed(await readCanvas())
    return file === null || unreadable(file) ? null : (file as CanvasFile)
  } catch {
    return null
  }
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
    if (event.event !== 'canvas') return
    void locked(async () => {
      const file = await readValid()
      if (!file) return
      const prev = canvasSnapshot()
      if (!prev && !invalid(file)) return setCanvasSnapshot(file)
      const before = prev ?? placedOnly(file)
      const kept = prev ? await keepPlacements(prev, file) : file
      const next = syncFromDisk(before, kept, await linksOfUnplaced(kept)) ?? (kept === file ? null : kept)
      if (!next) return invalid(file) ? undefined : setCanvasSnapshot(file)
      if (invalid(next)) return
      const reread = await readValid()
      if (!reread || JSON.stringify(reread) !== JSON.stringify(file)) return
      await writeCanvas(next)
    }).catch(() => undefined)
  })
}
