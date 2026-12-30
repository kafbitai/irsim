import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createTab, withBrowser } from '../board-check'

const PHONE = { width: 390, height: 844 }
const THEMES = ['light', 'dark'] as const

/**
 * Renders the board at its own width and at 390 px, light and dark, into `dir`, and returns the file names. A picture
 * that is the same as an earlier one is left out, so a board without a dark theme costs the judges nothing extra.
 * The clock of the board stands at `at`, so two versions differ only where the design does.
 */
export const captureBoard = async (
  base: string,
  board: { name: string; width: number; height: number },
  dir: string,
  at: number,
): Promise<string[]> => {
  await mkdir(dir, { recursive: true })
  const sizes = board.width > PHONE.width ? [{ width: board.width, height: board.height }, PHONE] : [{ width: board.width, height: board.height }]
  return withBrowser(async (browser) => {
    const tab = createTab(browser, { at })
    const seen = new Set<string>()
    const files: string[] = []
    try {
      for (const size of sizes) {
        for (const theme of THEMES) {
          const { fatal, png } = await tab.inspect(base, { name: `${board.name}?theme=${theme}`, ...size })
          if (fatal || !png) throw new Error(fatal ?? 'The board gave no picture.')
          const hash = createHash('sha256').update(png).digest('hex')
          if (seen.has(hash)) continue
          seen.add(hash)
          const file = `${theme}-${size.width}.png`
          await writeFile(join(dir, file), png)
          files.push(file)
        }
      }
    } finally {
      await tab.close()
    }
    return files
  })
}
