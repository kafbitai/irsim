import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BOARD_POLICY } from '../src/lib/board-access'
import { checkBoards } from '../src/lib/board-check'
import { resolveDesignRules } from '../src/lib/design-rules.mjs'
import { frameDocument } from '../src/lib/frame-document'
import { pageCheckConfigFrom } from '../src/lib/page-checks'

const RUNTIME_DIR = resolve(__dirname, '../public/runtime')

const MIME: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
}

const serveBoards = async (
  sourceOf: (name: string) => string | undefined,
): Promise<{ base: string; close: () => Promise<void> }> => {
  const boards: Server = createServer((req, res) => {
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
    const source = name && sourceOf(name)
    if (!name || !source) {
      res.writeHead(404)
      res.end('not found')
      return
    }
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
        'test-key',
      ),
    )
  })
  await new Promise<void>((done) => boards.listen(0, '127.0.0.1', () => done()))
  const address = boards.address()
  if (!address || typeof address === 'string') throw new Error('server failed to bind')
  return {
    base: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((done) => boards.close(() => done())),
  }
}

const wrapBoard = (
  body: string,
  opts: { width?: number; height?: number; css?: string } = {},
): string => {
  const width = opts.width ?? 640
  const height = opts.height ?? 320
  return (
    `<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>Sample</title><script src="./support.js"></script></head>` +
    `<body><board><helmet><style>` +
    `*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font:14px/20px system-ui,sans-serif}` +
    `.dark{background:#111;color:#eee}` +
    `${opts.css ?? ''}` +
    `</style></helmet>` +
    `<div dir="ltr" lang="en" class="{{themeClass}}" style="width:${width}px;min-height:${height}px;padding:16px">${body}</div>` +
    `</board>` +
    `<script type="text/x-board" data-props='{"theme":{"editor":"enum","default":"light","options":["light","dark"]},"$preview":{"width":${width},"height":${height}}}'>` +
    `class Component extends BoardLogic { renderVals() { return { themeClass: this.props.theme === 'dark' ? 'dark' : '' } } }` +
    `</script></body></html>`
  )
}

const notesOf = (lines: string[] | undefined, code: string): string[] =>
  (lines ?? []).filter((line) => line.startsWith(`${code}:`))

describe('live-state-name, motion-tempo, motion-sync, and tabular-numbers checks', () => {
  const boards = new Map<string, string>()
  let server: { base: string; close: () => Promise<void> }

  beforeAll(async () => {
    server = await serveBoards((name) => boards.get(name))
  })

  afterAll(async () => {
    await server?.close()
  })

  const checkBoard = async (name: string, width = 640, height = 320) => {
    const resolved = resolveDesignRules('/nonexistent-design-dir')
    const config = pageCheckConfigFrom(resolved)
    const results = await checkBoards(
      server.base,
      [{ name, width, height, themes: ['light'] }],
      config,
    )
    return results[0]!
  }

  it('defaults all four checks to note level', () => {
    const resolved = resolveDesignRules('/nonexistent-design-dir')
    expect(resolved.checks['live-state-name']?.level).toBe('note')
    expect(resolved.checks['motion-tempo']?.level).toBe('note')
    expect(resolved.checks['motion-sync']?.level).toBe('note')
    expect(resolved.checks['tabular-numbers']?.level).toBe('note')
  })

  it('live-state-name flags empty live regions and unnamed animated indicators, and passes named ones', async () => {
    boards.set(
      'LiveNameBad',
      wrapBoard(
        `<div role="status" style="width:20px;height:20px"></div>` +
          `<div class="pulse" style="width:16px;height:16px;border-radius:50%;background:#111"></div>`,
        {
          css: `.pulse{animation:p 1.8s ease-in-out infinite}@keyframes p{0%,100%{opacity:.4}50%{opacity:1}}`,
        },
      ),
    )
    const bad = await checkBoard('LiveNameBad')
    const badNotes = notesOf(bad.notes, 'live-state-name')
    expect(badNotes.some((l) => l.includes('role="status"'))).toBe(true)
    expect(badNotes.some((l) => l.includes('animated indicator'))).toBe(true)

    boards.set(
      'LiveNameGood',
      wrapBoard(
        `<div role="status"><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Syncing files</span><span class="pulse" aria-hidden="true" style="display:inline-block;width:12px;height:12px;background:#111"></span></div>` +
          `<div style="display:none"><div role="status"></div></div>` +
          `<div role="status" style="display:none"></div>` +
          `<button type="button"><span class="spin" aria-hidden="true" style="display:inline-block;width:12px;height:12px;border:2px solid #111;border-top-color:transparent;border-radius:50%"></span> Saving</button>` +
          `<div class="pulse" aria-hidden="true" style="width:12px;height:12px;background:#111"></div>`,
        {
          css:
            `.pulse{animation:p 1.8s ease-in-out infinite}@keyframes p{0%,100%{opacity:.4}50%{opacity:1}}` +
            `.spin{animation:s 0.9s linear infinite}@keyframes s{to{transform:rotate(360deg)}}`,
        },
      ),
    )
    const good = await checkBoard('LiveNameGood')
    expect(notesOf(good.notes, 'live-state-name')).toEqual([])
  }, 30_000)

  it('motion-tempo flags overly fast spinners and pulse loops, and passes calm durations', async () => {
    boards.set(
      'TempoBad',
      wrapBoard(
        `<div role="status" aria-label="Loading"><span class="fast-spin" style="display:inline-block;width:16px;height:16px;border:2px solid #111;border-top-color:transparent;border-radius:50%"></span></div>` +
          `<div role="status" aria-label="Active"><span class="fast-pulse" style="display:inline-block;width:16px;height:16px;background:#111"></span></div>`,
        {
          css:
            `.fast-spin{animation:fs 0.3s linear infinite}@keyframes fs{to{transform:rotate(360deg)}}` +
            `.fast-pulse{animation:fp 0.5s ease-in-out infinite}@keyframes fp{0%,100%{opacity:.2}50%{opacity:1}}`,
        },
      ),
    )
    const bad = await checkBoard('TempoBad')
    const badNotes = notesOf(bad.notes, 'motion-tempo')
    expect(badNotes.some((l) => l.includes('spinner'))).toBe(true)
    expect(badNotes.some((l) => l.includes('pulse/loop'))).toBe(true)

    boards.set(
      'TempoGood',
      wrapBoard(
        `<div role="status" aria-label="Loading"><span class="ok-spin" style="display:inline-block;width:16px;height:16px;border:2px solid #111;border-top-color:transparent;border-radius:50%"></span></div>` +
          `<div role="status" aria-label="Syncing"><span class="ok-ind-spin" style="display:inline-block;width:16px;height:16px;border:2px solid #111;border-top-color:transparent;border-radius:50%"></span></div>` +
          `<div role="status" aria-label="Active"><span class="ok-pulse" style="display:inline-block;width:16px;height:16px;background:#111"></span></div>`,
        {
          css:
            `.ok-spin{animation:os 0.9s linear infinite}@keyframes os{to{transform:rotate(360deg)}}` +
            `.ok-ind-spin{animation:wheel 0.65s linear infinite}@keyframes wheel{to{rotate:360deg}}` +
            `.ok-pulse{animation:op 1.8s ease-in-out infinite}@keyframes op{0%,100%{opacity:.3}50%{opacity:1}}`,
        },
      ),
    )
    const good = await checkBoard('TempoGood')
    expect(notesOf(good.notes, 'motion-tempo')).toEqual([])
  }, 30_000)

  it('motion-sync flags mismatched durations and irregular delays, and passes synced or uniform stagger', async () => {
    boards.set(
      'SyncBadDuration',
      wrapBoard(
        `<div role="status" aria-label="Loading rows" style="display:flex;flex-direction:column;gap:8px">` +
          `<div class="sk" style="width:120px;height:12px;background:#999;animation-duration:1.4s"></div>` +
          `<div class="sk" style="width:120px;height:12px;background:#999;animation-duration:2.1s"></div>` +
          `</div>`,
        {
          css: `.sk{animation:sk 1.8s ease-in-out infinite}@keyframes sk{0%,100%{opacity:.4}50%{opacity:1}}`,
        },
      ),
    )
    const badDur = await checkBoard('SyncBadDuration')
    expect(notesOf(badDur.notes, 'motion-sync').some((l) => l.includes('mismatched durations'))).toBe(true)

    boards.set(
      'SyncBadDelay',
      wrapBoard(
        `<div role="status" aria-label="Loading items" style="display:flex;flex-direction:column;gap:8px">` +
          `<div class="sk" style="width:120px;height:12px;background:#999;animation-delay:0ms"></div>` +
          `<div class="sk" style="width:120px;height:12px;background:#999;animation-delay:120ms"></div>` +
          `<div class="sk" style="width:120px;height:12px;background:#999;animation-delay:640ms"></div>` +
          `</div>`,
        {
          css: `.sk{animation:sk 1.8s ease-in-out infinite}@keyframes sk{0%,100%{opacity:.4}50%{opacity:1}}`,
        },
      ),
    )
    const badDelay = await checkBoard('SyncBadDelay')
    expect(notesOf(badDelay.notes, 'motion-sync').some((l) => l.includes('irregular delays'))).toBe(true)

    boards.set(
      'SyncGood',
      wrapBoard(
        `<div role="status" aria-label="Loading synced" style="display:flex;flex-direction:column;gap:8px">` +
          `<div class="sk" style="width:120px;height:12px;background:#999;animation-delay:0ms"></div>` +
          `<div class="sk" style="width:120px;height:12px;background:#999;animation-delay:100ms"></div>` +
          `<div class="sk" style="width:120px;height:12px;background:#999;animation-delay:200ms"></div>` +
          `</div>`,
        {
          css: `.sk{animation:sk 1.8s ease-in-out infinite}@keyframes sk{0%,100%{opacity:.4}50%{opacity:1}}`,
        },
      ),
    )
    const good = await checkBoard('SyncGood')
    expect(notesOf(good.notes, 'motion-sync')).toEqual([])
  }, 30_000)

  it('tabular-numbers flags timers and numeric table columns without tabular-nums, and passes compliant ones', async () => {
    boards.set(
      'TabularBad',
      wrapBoard(
        `<div role="status"><span>Elapsed</span> <span>01:42</span></div>` +
          `<table style="margin-top:12px;border-collapse:collapse">` +
          `<tr><th>Item</th><th>Amount</th></tr>` +
          `<tr><td>Plan A</td><td>$120.00</td></tr>` +
          `<tr><td>Plan B</td><td>$1,480.50</td></tr>` +
          `</table>`,
      ),
    )
    const bad = await checkBoard('TabularBad')
    const badNotes = notesOf(bad.notes, 'tabular-numbers')
    expect(badNotes.some((l) => l.includes('01:42'))).toBe(true)
    expect(badNotes.some((l) => l.includes('numeric table column'))).toBe(true)

    boards.set(
      'TabularGood',
      wrapBoard(
        `<div role="status"><span>Elapsed</span> <span style="font-variant-numeric:tabular-nums">01:42</span></div>` +
          `<table style="margin-top:12px;border-collapse:collapse">` +
          `<tr><th>Item</th><th>Amount</th></tr>` +
          `<tr><td>Plan A</td><td style="font-variant-numeric:tabular-nums">$120.00</td></tr>` +
          `<tr><td>Plan B</td><td style="font-variant-numeric:tabular-nums">$1,480.50</td></tr>` +
          `</table>`,
      ),
    )
    const good = await checkBoard('TabularGood')
    expect(notesOf(good.notes, 'tabular-numbers')).toEqual([])
  }, 30_000)
})
