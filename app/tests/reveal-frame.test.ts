import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { type Browser, chromium, type Page } from 'playwright-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { BOARD_POLICY } from '../src/lib/board-access'
import { findBrowser } from '../src/lib/browser-path'
import { frameDocument } from '../src/lib/frame-document'

const RUNTIME = resolve(import.meta.dirname, '../public/runtime')
const rows = (name: string) =>
  Array.from({ length: 40 }, (_, i) => `<div class="row">${name} ${i}</div>`).join('\n')
const board = (body: string, css = '') => `<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>t</title><script src="./support.js"></script></head><body><board><helmet><style>body{margin:0}.row{height:80px}${css}</style></helmet>
${body}
</board><script type="text/x-board" data-props='{}'>class Component extends BoardLogic { renderVals() { return { items: Array.from({ length: 30 }, () => 'Same') } } }</script></body></html>`

const SOURCES: Record<string, string> = {
  Page: board(`<div>\n${rows('Row')}\n</div>`),
  Moved: board(`<div>\n<h1>New title</h1>\n<p>New text</p>\n${rows('Row')}\n</div>`),
  Inner: board(`<main style="height:600px;overflow-y:auto">\n${rows('Row')}\n</main>`),
  List: board(
    `<div>\n<div style="height:1500px">Intro</div>\n<ul style="height:200px;overflow-y:auto;margin:0">\n<sc-for list="{{items}}" as="it"><li class="row">{{it}}</li></sc-for>\n</ul>\n</div>`,
  ),
  Fixed: board(`<div>\n<nav style="position:fixed;left:0;bottom:0;height:40px">Tabs</nav>\n${rows('Row')}\n</div>`),
}

type Picked = { line: number; file: string; element: { tag: string; text: string }; rect: { x: number; y: number; width: number; height: number }; scroll: { x: number; y: number } }
type Answer = { id: string; found: boolean; rect: { x: number; y: number; width: number; height: number }; offset: { x: number; y: number } }

describe.skipIf(!findBrowser())('a frame that is asked to show the element of a comment', () => {
  let server: Server
  let browser: Browser
  let page: Page
  let base = ''

  beforeAll(async () => {
    server = createServer((request, response) => {
      const { pathname } = new URL(request.url ?? '/', 'http://x')
      if (pathname.startsWith('/runtime/')) {
        const type = extname(pathname) === '.js' ? 'text/javascript' : 'text/plain'
        response.writeHead(200, { 'content-type': type, 'access-control-allow-origin': '*' })
        return response.end(readFileSync(join(RUNTIME, pathname.slice('/runtime/'.length))))
      }
      const name = pathname.slice(3)
      const source = pathname.startsWith('/b/') ? SOURCES[name] : undefined
      if (!source) {
        response.writeHead(200, { 'content-type': 'text/html' })
        return response.end('<!doctype html><body style="margin:0;height:3000px">')
      }
      response.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': BOARD_POLICY })
      response.end(
        frameDocument(name, source, { boards: { [name]: source }, missing: [], shared: { css: '', modules: [] }, source: name, props: undefined }, (one) => `${one}.html`, 'key'),
      )
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('no port')
    base = `http://127.0.0.1:${address.port}`
    const executablePath = findBrowser()
    browser = await chromium.launch(executablePath ? { executablePath } : {})
  }, 30_000)
  afterEach(() => page?.close())
  afterAll(async () => {
    await browser?.close()
    await new Promise((done) => server.close(done))
  })

  const open = async (name: string) => {
    page = await browser.newPage({ viewport: { width: 900, height: 700 }, reducedMotion: 'reduce' })
    await page.goto(base)
    await page.evaluate(
      (src) =>
        new Promise<void>((done) => {
          const heard: unknown[] = []
          Object.assign(window, { heard })
          addEventListener('message', (event) => {
            heard.push(event.data)
            if (event.data?.type === 'ready') done()
          })
          const frame = document.createElement('iframe')
          frame.sandbox.add('allow-scripts')
          frame.style.cssText = 'width:800px;height:600px;border:0'
          frame.src = src
          document.body.append(frame)
        }),
      `${base}/b/${name}?canvas=1`,
    )
  }
  const send = (message: object, answer: string) =>
    page.evaluate(
      ([message, answer]) =>
        new Promise((done) => {
          addEventListener('message', function hear(event) {
            if (event.data?.type !== answer) return
            removeEventListener('message', hear)
            done(event.data.details)
          })
          document.querySelector('iframe')?.contentWindow?.postMessage(message, '*')
        }),
      [message, answer] as const,
    )
  const frame = () => {
    const found = page.frames()[1]
    if (!found) throw new Error('no frame')
    return found
  }
  const scroll = (selector: string | null, top: number) =>
    frame().evaluate(([selector, top]) => {
      const node = selector ? document.querySelector(selector) : document.scrollingElement
      if (node) node.scrollTop = top
    }, [selector, top] as const)
  /** Comments on the element the pointer is over, as comment mode does. */
  const pickAt = async (x: number, y: number) => {
    await page.evaluate(() =>
      document.querySelector('iframe')?.contentWindow?.postMessage({ type: 'comment-mode', on: true, forward: true }, '*'),
    )
    await frame().evaluate(() => new Promise((done) => setTimeout(done, 50)))
    await page.mouse.click(x, y)
    await page.waitForFunction(() => (window as unknown as { heard: { type: string }[] }).heard.some((one) => one.type === 'pick'))
    return page.evaluate(
      () => (window as unknown as { heard: { type: string; details: unknown }[] }).heard.findLast((one) => one.type === 'pick')?.details,
    ) as Promise<Picked>
  }
  const reveal = (pick: Picked) =>
    send(
      { type: 'reveal', id: 'c_1', rect: pick.rect, anchor: { file: pick.file, line: pick.line, tag: pick.element.tag, text: pick.element.text } },
      'revealed',
    ) as Promise<Answer>
  const textAt = (answer: Answer) =>
    frame().evaluate(
      ({ x, y, width, height }) => document.elementFromPoint(x + width / 2, y + height / 2)?.textContent,
      answer.rect,
    )

  it('scrolls back to an element that was commented on in a scrolled page', async () => {
    await open('Page')
    await scroll(null, 1400)
    const pick = await pickAt(100, 240)
    expect(pick.element.text).toBe('Row 20')
    await scroll(null, 0)
    const answer = await reveal(pick)
    expect(answer.found).toBe(true)
    expect(await textAt(answer)).toBe('Row 20')
    expect(answer.rect.y + answer.offset.y).toBe(1600)
    expect(await page.evaluate(() => scrollY)).toBe(0)
  }, 20_000)

  it('leaves the scroll alone when the element shows', async () => {
    await open('Page')
    await scroll(null, 1400)
    const pick = await pickAt(100, 240)
    const answer = await reveal(pick)
    expect(answer.offset.y).toBe(1400)
    expect(await textAt(answer)).toBe('Row 20')
  }, 20_000)

  it('scrolls the element that holds the content of a board', async () => {
    await open('Inner')
    await scroll('main', 1600)
    const pick = await pickAt(100, 200)
    expect(pick.element.text).toBe('Row 22')
    expect(pick.rect.y).toBe(1760)
    await scroll('main', 0)
    expect(await textAt(await reveal(pick))).toBe('Row 22')
  }, 20_000)

  it('scrolls a list and the page around it, and takes the repeated row nearest to the comment', async () => {
    await open('List')
    await scroll(null, 1100)
    await scroll('ul', 800)
    const pick = await pickAt(100, 520)
    expect(pick.element.tag).toBe('li')
    await scroll(null, 0)
    const answer = await reveal(pick)
    expect(await textAt(answer)).toBe('Same')
    expect(answer.rect.y).toBeGreaterThanOrEqual(0)
    expect(answer.rect.y + answer.rect.height).toBeLessThanOrEqual(600)
  }, 20_000)

  it('finds an element after an edit moved its line', async () => {
    await open('Page')
    await scroll(null, 1400)
    const pick = await pickAt(100, 240)
    await page.close()
    await open('Moved')
    expect(await textAt(await reveal({ ...pick, file: 'design/Moved.html' }))).toBe('Row 20')
  }, 20_000)

  it('goes to the stored place when the element is gone', async () => {
    await open('Page')
    const answer = await reveal({
      file: 'design/Page.html', line: 900, element: { tag: 'button', text: 'Gone' },
      rect: { x: 0, y: 2000, width: 100, height: 40 }, scroll: { x: 0, y: 0 },
    })
    expect(answer.found).toBe(false)
    expect(answer.rect.y).toBeGreaterThanOrEqual(0)
    expect(answer.rect.y + 40).toBeLessThanOrEqual(600)
    expect(answer.rect.y + answer.offset.y).toBe(2000)
  }, 20_000)

  it('does not scroll the page for an element that is fixed to the screen', async () => {
    await open('Fixed')
    await scroll(null, 500)
    const pick = await pickAt(10, 580)
    expect(pick.element.text).toBe('Tabs')
    await scroll(null, 900)
    expect((await reveal(pick)).offset.y).toBe(900)
  }, 20_000)
})
