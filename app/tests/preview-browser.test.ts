import { spawnSync } from 'node:child_process'
import {
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import type { Browser } from 'playwright-core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findBrowser } from '../src/lib/browser-path'

const LAUNCHER = resolve(__dirname, '../../bin/irsim')
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

let dir = ''
let outRoot = ''
let out = ''
let server: Server | undefined
let browser: Browser | undefined

const board = (title: string, content: string) => `<!doctype html>
<html lang="en" dir="ltr"><head><meta charset="utf-8"><title>${title}</title>
<script src="./support.js"></script></head><body>
<x-dc>${content}</x-dc>
<script type="text/x-dc" data-props='{}'>
class Component extends DCLogic { renderVals() { return {} } }
</script></body></html>`

const start = async (root: string, headers: Record<string, string> = {}): Promise<string> => {
  const created = createServer((request, response) => {
    const pathname = decodeURIComponent((request.url || '/').split('?')[0] || '/')
    const file = join(root, pathname === '/' ? '/index.html' : pathname)
    if (!file.startsWith(`${root}/`) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404, headers).end('not found')
      return
    }
    response.writeHead(200, { ...(pathname === '/' ? {} : headers), 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' })
    createReadStream(file).pipe(response)
  })
  server = created
  await new Promise<void>((done) => created.listen(0, '127.0.0.1', () => done()))
  const address = created.address()
  if (!address || typeof address === 'string') throw new Error('the server has no port')
  return `http://127.0.0.1:${address.port}`
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'irsim-preview-design-'))
  outRoot = mkdtempSync(join(tmpdir(), 'irsim-preview-out-'))
  out = join(outRoot, 'site')
})

afterEach(async () => {
  await browser?.close()
  browser = undefined
  if (server) {
    const closed = server
    server = undefined
    await new Promise<void>((done) => closed.close(() => done()))
  }
  rmSync(dir, { recursive: true, force: true })
  rmSync(outRoot, { recursive: true, force: true })
})

describe('preview viewer', () => {
  it('renders the board frames and follows a link between boards', async () => {
    const executablePath = findBrowser()
    if (!executablePath) return

    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'A.dc.html'),
      board('Board A', '<div>Board A <a id="go" href="B.dc.html">Go to B</a></div>'),
    )
    writeFileSync(
      join(dir, 'B.dc.html'),
      board('Board B', '<div>Board B <a id="back" href="A.dc.html">Back</a></div>'),
    )
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'main',
            title: 'Main',
            boards: [
              { name: 'A', title: 'Board A', x: 0, y: 0, width: 400, height: 300 },
              { name: 'B', title: 'Board B', x: 480, y: 0, width: 400, height: 300 },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    const exported = spawnSync(
      'node',
      [LAUNCHER, 'export', '--design-dir', dir, '--out', out, '--title', 'Viewer'],
      { encoding: 'utf8' },
    )
    expect(exported.status, exported.stderr).toBe(0)
    const url = await start(out)

    const { chromium } = await import('playwright-core')
    try {
      browser = await chromium.launch({ executablePath })
    } catch {
      return
    }
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))

    await page.goto(url, { waitUntil: 'load' })
    await page.waitForFunction(
      () => document.querySelectorAll('.pv-frame').length === 2,
      undefined,
      { timeout: 5000 },
    )
    await page.waitForTimeout(700)

    const frameA = page.frames().find((frame) => frame.url().endsWith('?board=A'))
    if (!frameA) throw new Error('the viewer did not mount board A')
    await frameA.click('#go', { timeout: 5000 })

    await page.waitForFunction(() => location.hash === '#/board/main/B', undefined, {
      timeout: 5000,
    })
    expect(await page.locator('.pv-bar h1').innerText()).toBe('Board B')

    let frameB = page.frames().find((frame) => frame.url().endsWith('?board=B'))
    for (let attempt = 0; !frameB && attempt < 50; attempt++) {
      await page.waitForTimeout(100)
      frameB = page.frames().find((frame) => frame.url().endsWith('?board=B'))
    }
    if (!frameB) throw new Error('the board view did not mount board B')
    await frameB.click('#back', { timeout: 5000 })
    await page.waitForFunction(() => location.hash === '#/board/main/A', undefined, {
      timeout: 5000,
    })
    expect(await page.locator('.pv-bar h1').innerText()).toBe('Board A')
    expect(errors).toEqual([])
  }, 30_000)

  it('loads a board again that a browser kept as missing, and says when a board is not there', async () => {
    const executablePath = findBrowser()
    if (!executablePath) return

    const git = (...args: string[]) => spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args])
    writeFileSync(join(dir, 'A.html'), board('Board A', '<div>old</div>'))
    git('init', '-q')
    git('add', '-A')
    git('commit', '-qm', 'base')
    writeFileSync(join(dir, 'A.html'), board('Board A', '<div>new</div>'))
    const exported = spawnSync('node', [LAUNCHER, 'export', '--design-dir', dir, '--out', out, '--base', 'HEAD'], { encoding: 'utf8' })
    expect(exported.status, exported.stderr).toBe(0)
    // Cloudflare sends the header of a path also when the file is not there.
    const url = await start(out, { 'Cache-Control': 'private, max-age=31536000, immutable' })
    const { chromium } = await import('playwright-core')
    try {
      browser = await chromium.launch({ executablePath })
    } catch {
      return
    }
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
    const ready = () => page.locator('.hr-veil').evaluateAll((veils) => veils.filter((veil) => (veil as HTMLElement).hidden).length)

    renameSync(join(out, 'site'), join(out, 'gone'))
    mkdirSync(join(out, 'site'))
    for (const name of readdirSync(join(out, 'gone')).filter((entry) => /\.js(?:on)?$/.test(entry))) cpSync(join(out, 'gone', name), join(out, 'site', name))
    await page.goto(url)
    await page.getByRole('button', { name: 'Reload' }).nth(1).waitFor({ timeout: 10_000 })
    expect(await ready()).toBe(0)

    rmSync(join(out, 'site'), { recursive: true })
    renameSync(join(out, 'gone'), join(out, 'site'))
    await page.reload()
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLElement>('.hr-veil')].filter((veil) => veil.hidden).length === 2, undefined, { timeout: 10_000 })
  }, 60_000)
})
