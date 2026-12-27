import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BOARD_POLICY } from '../src/lib/board-access'
import { withBrowser } from '../src/lib/board-check'
import { frameDocument } from '../src/lib/frame-document'

const FIXTURE_DIR = resolve(__dirname, 'fixtures/design-review')
const RUNTIME_DIR = resolve(__dirname, '../public/runtime')

const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
}

const BOARDS = [
  { name: 'CrowdedList', width: 390, height: 844 },
  { name: 'CalmList', width: 390, height: 844 },
  { name: 'LandingSection', width: 1280, height: 520 },
  { name: 'MotionPanel', width: 640, height: 400 },
] as const

const readBoard = (name: string) => readFileSync(join(FIXTURE_DIR, `${name}.html`), 'utf8')

const serveBoards = async (): Promise<{ base: string; close: () => Promise<void> }> => {
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname.startsWith('/runtime/')) {
      const file = join(RUNTIME_DIR, url.pathname.slice('/runtime/'.length))
      res.writeHead(200, {
        'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
        'Access-Control-Allow-Origin': '*',
      })
      res.end(readFileSync(file))
      return
    }
    const name = /^\/b\/([A-Za-z][A-Za-z0-9]*)$/.exec(url.pathname)?.[1]
    if (!name || !BOARDS.some((b) => b.name === name)) {
      res.writeHead(404)
      res.end('not found')
      return
    }
    const source = readBoard(name)
    const theme = url.searchParams.get('theme')
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': BOARD_POLICY,
    })
    res.end(
      frameDocument(
        name,
        source,
        {
          boards: { [name]: source },
          missing: [],
          shared: { css: '', modules: [] },
          source: name,
          props: theme === 'light' || theme === 'dark' ? { theme } : undefined,
        },
        (board) => `${board}.html`,
        'review-key',
      ),
    )
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('server failed to bind')
  return {
    base: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((done) => server.close(() => done())),
  }
}

describe('design-review sample boards', () => {
  let server: Awaited<ReturnType<typeof serveBoards>>

  beforeAll(async () => {
    server = await serveBoards()
  })

  afterAll(async () => {
    await server?.close()
  })

  it('renders all four boards in light and dark and keeps planted measurements', async () => {
    await withBrowser(async (browser) => {
      for (const board of BOARDS) {
        for (const theme of ['light', 'dark'] as const) {
          const context = await browser.newContext({
            viewport: { width: board.width, height: board.height },
          })
          const page = await context.newPage()
          const errors: string[] = []
          page.on('pageerror', (err) => errors.push(err.message))
          await page.goto(`${server.base}/b/${board.name}?theme=${theme}`, {
            waitUntil: 'networkidle',
          })
          await page.waitForSelector('.card, .panel', { timeout: 10000 })
          expect(errors).toEqual([])

          if (board.name === 'CrowdedList' && theme === 'light') {
            const measured = await page.evaluate(() => {
              const cards = [...document.querySelectorAll('.card')]
              const note = document.querySelector('.note')
              return {
                cardCount: cards.length,
                fieldCounts: cards.map((c) => c.querySelectorAll('.field').length),
                cardHeights: cards.map((c) => Math.round(c.getBoundingClientRect().height)),
                noteSize: note ? getComputedStyle(note).fontSize : '',
              }
            })
            expect(measured.cardCount).toBe(3)
            expect(measured.fieldCounts).toEqual([13, 13, 13])
            expect(measured.cardHeights).toEqual([451, 451, 451])
            expect(measured.noteSize).toBe('11px')
          }

          if (board.name === 'CalmList' && theme === 'light') {
            const measured = await page.evaluate(() => {
              const cards = [...document.querySelectorAll('.card')]
              const buttons = [...document.querySelectorAll('button')]
              const links = [...document.querySelectorAll('.card-link')]
              return {
                cardCount: cards.length,
                buttonTexts: buttons.map((b) => b.textContent?.trim()),
                buttonHeight: buttons[0] ? Math.round(buttons[0].getBoundingClientRect().height) : 0,
                linkCount: links.length,
                chevronCount: document.querySelectorAll('.chevron').length,
                cardHeights: cards.map((c) => Math.round(c.getBoundingClientRect().height)),
              }
            })
            expect(measured.cardCount).toBe(3)
            expect(measured.buttonTexts).toEqual(['Call borrower'])
            expect(measured.buttonHeight).toBeGreaterThanOrEqual(44)
            expect(measured.linkCount).toBe(3)
            expect(measured.chevronCount).toBe(3)
            expect(measured.cardHeights[0]).toBeGreaterThan(measured.cardHeights[1]!)
            expect(measured.cardHeights[1]).toBe(measured.cardHeights[2])
          }

          if (board.name === 'LandingSection' && theme === 'light') {
            const measured = await page.evaluate(() => {
              const mark = document.querySelector('.mark')
              const markStyle = mark ? getComputedStyle(mark) : null
              const heights = ['.card-a', '.card-b', '.card-c'].map((sel) =>
                Math.round(document.querySelector(sel)?.getBoundingClientRect().height ?? 0),
              )
              return {
                paddingLeft: markStyle?.paddingLeft ?? '',
                paddingRight: markStyle?.paddingRight ?? '',
                heights,
              }
            })
            expect(measured.paddingLeft).toBe('0px')
            expect(measured.paddingRight).toBe('0px')
            expect(measured.heights).toEqual([140, 167, 221])
          }

          await context.close()
        }
      }
    })

    const motionSource = readBoard('MotionPanel')
    expect(motionSource).toContain('this.state.running')
    expect(motionSource).not.toContain('prefers-reduced-motion')
  }, 60000)
})
