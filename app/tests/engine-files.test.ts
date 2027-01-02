import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  boardFileName,
  boardFileNameIn,
  isSafeRelativePath,
  listBoards,
  listBoardsIn,
  textOfFile,
} from '../src/lib/board-file.mjs'
import { closureFromFiles, closureOf } from '../src/lib/closure'
import type { DesignFiles } from '../src/lib/compare-designs.mjs'
import {
  lintDesignRulesFromFiles,
  parseRulesFile,
  parseRulesFromFiles,
  resolveDesignRules,
  resolveDesignRulesFromFiles,
} from '../src/lib/design-rules.mjs'
import { frameDocument } from '../src/lib/frame-document'
import { lintDesign, lintDesignFromFiles } from '../src/lib/lint-design.mjs'
import { readShared, sharedFromFiles } from '../src/lib/shared-folder'

const toMap = (entries: Record<string, string | Uint8Array>): DesignFiles => new Map(Object.entries(entries))

const writeTree = (root: string, entries: Record<string, string | Uint8Array>) => {
  for (const [rel, value] of Object.entries(entries)) {
    const full = join(root, rel)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, value)
  }
}

describe('board-file in-memory helpers', () => {
  let dir = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'engine-files-board-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('rejects unsafe relative paths and accepts plain POSIX paths', () => {
    expect(isSafeRelativePath('Home.html')).toBe(true)
    expect(isSafeRelativePath('shared/sub/tokens.css')).toBe(true)
    expect(isSafeRelativePath('')).toBe(false)
    expect(isSafeRelativePath('/etc/passwd')).toBe(false)
    expect(isSafeRelativePath('../Secret.html')).toBe(false)
    expect(isSafeRelativePath('shared/../Secret.html')).toBe(false)
    expect(isSafeRelativePath('./Home.html')).toBe(false)
    expect(isSafeRelativePath('shared\\a.css')).toBe(false)
    expect(isSafeRelativePath('bad\0path.html')).toBe(false)
    expect(textOfFile(new TextEncoder().encode('<board>hi</board>'))).toBe('<board>hi</board>')
  })

  it('boardFileNameIn and listBoardsIn match disk helpers', () => {
    const entries: Record<string, string | Uint8Array> = {
      'Home.html': '<title>Home</title><board><import name="Leaf"></import></board>',
      'Leaf.dc.html': '<title>Leaf</title><x-dc>leaf</x-dc>',
      'Both.html': new TextEncoder().encode('<title>Both</title><board>modern</board>'),
      'Both.dc.html': '<title>Both</title><x-dc>legacy</x-dc>',
      'Plain.html': '<p>not a board</p>',
      'Fallback.html': '<p>not a board</p>',
      'Fallback.dc.html': '<title>Fallback</title><x-dc>legacy</x-dc>',
    }
    writeTree(dir, entries)
    const files = toMap({
      ...entries,
      '../Evil.html': '<title>Evil</title><board>no</board>',
      '/abs/Evil.html': '<title>Evil</title><board>no</board>',
      './DotSlash.html': '<title>DotSlash</title><board>no</board>',
      'sub\\Slash.html': '<title>Slash</title><board>no</board>',
      'nested/Sub.html': '<title>Sub</title><board>no</board>',
      'shared/ignored.html': '<title>Ignored</title><board>no</board>',
    })

    expect(listBoardsIn(files)).toEqual(listBoards(dir))
    for (const name of ['Home', 'Leaf', 'Both', 'Plain', 'Fallback', 'Missing', '../Evil']) {
      expect(boardFileNameIn(files, name)).toBe(boardFileName(dir, name))
    }
    expect(listBoardsIn(new Map())).toEqual([])
    expect(boardFileNameIn(new Map(), 'Home')).toBeNull()
  })

  it('decodes Uint8Array subarrays with non-zero byteOffset', () => {
    const raw = new TextEncoder().encode('PREFIX<board>slice</board>SUFFIX')
    const view = raw.subarray(6, raw.length - 6)
    expect(textOfFile(view)).toBe('<board>slice</board>')
    expect(boardFileNameIn(toMap({ 'Slice.html': view }), 'Slice')).toBe('Slice.html')
  })
})

describe('sharedFromFiles, closureFromFiles and frameDocument', () => {
  const previous = process.env.IRSIM_DESIGN_DIR
  let dir = ''

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'engine-files-closure-'))
    process.env.IRSIM_DESIGN_DIR = dir
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
    if (previous === undefined) delete process.env.IRSIM_DESIGN_DIR
    else process.env.IRSIM_DESIGN_DIR = previous
  })

  it('matches readShared on disk and skips dotfiles and traversal paths', async () => {
    const entries: Record<string, string | Uint8Array> = {
      'shared/base.css': ':root { --brand: #112233; }',
      'shared/sub/extra.css': '.x { color: var(--brand); }',
      'shared/helper.js': 'export const ok = true',
      'shared/mod.mjs': 'export const n = 1',
      'shared/.hidden.css': ':root { --hidden: #000; }',
      'shared/.dotdir/secret.css': ':root { --secret: #fff; }',
    }
    writeTree(dir, entries)
    const files = toMap({
      ...entries,
      'shared/../escape.css': ':root { --escape: #f00; }',
      'shared/sub/../escape2.js': 'export const bad = true',
      'shared/./dotslash.css': ':root { --dotslash: #0f0; }',
      'shared/back\\slash.css': ':root { --backslash: #00f; }',
    })

    const disk = await readShared()
    const mem = sharedFromFiles(files)

    expect(mem.css).toBe(disk.css)
    expect(mem.modules).toEqual(disk.modules)
    expect(mem.content).toBe(disk.content)
    expect(mem.css).not.toContain('--hidden')
    expect(mem.css).not.toContain('--secret')
    expect(mem.css).not.toContain('--escape')
    expect(mem.css).not.toContain('--dotslash')
    expect(mem.css).not.toContain('--backslash')
  })

  it('reads Uint8Array subarrays in sharedFromFiles without leaking surrounding bytes', () => {
    const raw = new TextEncoder().encode('PREFIX:root { --slice: #123456; }SUFFIX')
    const view = raw.subarray(6, raw.length - 6)
    const mem = sharedFromFiles(toMap({ 'shared/slice.css': view }))
    expect(mem.css).toContain('--slice: #123456')
    expect(mem.css).not.toContain('PREFIX')
    expect(mem.css).not.toContain('SUFFIX')
  })

  it('closureFromFiles matches closureOf on disk and feeds frameDocument', async () => {
    const entries: Record<string, string | Uint8Array> = {
      'shared/tokens.css': ':root { --fg: #111111; }',
      'Root.html':
        '<!doctype html><html><head><title>Root</title><script src="./support.js"></script></head><body><board><import name="Mid"></import><import name="Gone"></import></board></body></html>',
      'Mid.html': '<title>Mid</title><board><import name="Leaf"></import><import name="Root"></import></board>',
      'Leaf.dc.html': '<title>Leaf</title><x-dc>leaf</x-dc>',
      'canvas.json': JSON.stringify({
        version: 1,
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
        pages: [
          {
            id: 'main',
            title: 'Main',
            boards: [
              { name: 'Root', title: 'Root', x: 0, y: 0, width: 1200, height: 800 },
              {
                name: 'RootDark',
                board: 'Root',
                title: 'Root Dark',
                props: { theme: 'dark', count: 2 },
                x: 1260,
                y: 0,
                width: 1200,
                height: 800,
              },
            ],
          },
        ],
      }),
    }
    writeTree(dir, entries)
    const files = toMap(entries)

    for (const board of ['Root', 'RootDark', 'MissingBoard']) {
      const disk = await closureOf(board)
      const mem = closureFromFiles(files, board)
      expect(mem.boards).toEqual(disk.boards)
      expect(mem.missing).toEqual(disk.missing)
      expect(mem.content).toBe(disk.content)
      expect(mem.render).toBe(disk.render)
      expect(mem.shared).toEqual(disk.shared)
      expect(mem.source).toBe(disk.source)
      expect(mem.props).toEqual(disk.props)
      expect(mem.hash).toBe(mem.content)
    }

    const memRoot = closureFromFiles(files, 'Root')
    const html = frameDocument('Root', memRoot.boards.Root, memRoot, (name) => `${name}.html`, 'test-key')
    expect(html).toContain('id="irsim-bundle"')
    expect(html).toContain('id="irsim-root"')
    expect(html).toContain('data-irsim-shared')
  })

  it('handles empty designs and malformed canvas.json without throwing', () => {
    const empty = closureFromFiles(new Map(), 'Home')
    expect(empty.boards).toEqual({})
    expect(empty.missing).toEqual(['Home'])
    expect(empty.shared).toEqual({ css: '', modules: [] })

    const broken = closureFromFiles(
      toMap({
        'canvas.json': '{not json',
        'Home.html': '<title>Home</title><board>ok</board>',
      }),
      'Home',
    )
    expect(broken.source).toBe('Home')
    expect(broken.boards.Home).toContain('ok')
    expect(broken.missing).toEqual([])
  })
})

describe('lintDesignFromFiles and design rules from files', () => {
  let dir = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'engine-files-lint-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('matches lintDesign, parseRulesFile and resolveDesignRules on disk', () => {
    const entries: Record<string, string> = {
      'shared/tokens.css': ':root { --brand: #112233; }\nhtml[data-theme="dark"] { --brand: #445566; }\n',
      'rules.json': JSON.stringify({
        checks: {
          'board-raw-value': 'warning',
          'board-theme': 'warning',
        },
        exceptions: [],
      }),
      'Home.html':
        '<!doctype html><html lang="en" dir="ltr"><head><title>Home</title></head><body><board><style>.a { color: #112233; }</style><import name="Missing"></import><script type="text/x-board" data-props=\'{"$preview":{"width":800,"height":600}}\'></script></board></body></html>',
      'canvas.json': JSON.stringify({
        version: 1,
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
        pages: [
          {
            id: 'main',
            title: 'Main',
            boards: [
              { name: 'Home', title: 'Home', x: 0, y: 0, width: 800, height: 600 },
              { name: 'Ghost', title: 'Ghost', x: 860, y: 0, width: 400, height: 300 },
            ],
          },
        ],
      }),
    }
    writeTree(dir, entries)
    const files = toMap({
      ...entries,
      '../Ignored.html': '<title>Ignored</title><board>x</board>',
    })

    expect(parseRulesFromFiles(files)).toEqual(parseRulesFile(dir))
    expect(resolveDesignRulesFromFiles(files)).toEqual(resolveDesignRules(dir))
    expect(lintDesignFromFiles(files)).toEqual(lintDesign(dir))

    const rulesProblems: string[] = []
    lintDesignRulesFromFiles(
      files,
      [
        {
          name: 'Home',
          file: 'Home.html',
          source: entries['Home.html'],
          props: { $preview: { width: 800, height: 600 } },
        },
      ],
      (_sev, _file, _path, rule) => rulesProblems.push(rule),
    )
    expect(rulesProblems).toContain('board-raw-value')
  })

  it('handles empty designs, missing canvas.json and boardLanguage option', () => {
    expect(lintDesignFromFiles(new Map())).toEqual({ ok: true, problems: [] })

    const noCanvas = lintDesignFromFiles(
      toMap({
        'Home.html': '<!doctype html><html><head><title>Home</title></head><body><board>ok</board></body></html>',
      }),
      { boardLanguage: 'en' },
    )
    const rules = noCanvas.problems.map((p) => p.rule)
    expect(rules).toContain('canvas-json-missing')
    expect(rules).toContain('board-root-lang')
  })

  it('reads Uint8Array rules.json, canvas.json and shared CSS in lintDesignFromFiles', () => {
    const encoder = new TextEncoder()
    const files = toMap({
      'rules.json': encoder.encode(JSON.stringify({ checks: { 'board-raw-value': 'warning' }, exceptions: [] })),
      'shared/tokens.css': encoder.encode(':root { --brand: #112233; }\n'),
      'Home.html': encoder.encode(
        '<!doctype html><html lang="en" dir="ltr"><head><title>Home</title></head><body><board><style>.a { color: #112233; }</style><script type="text/x-board" data-props=\'{"$preview":{"width":800,"height":600}}\'></script></board></body></html>',
      ),
      'canvas.json': encoder.encode(
        JSON.stringify({
          version: 1,
          overrides: { colors: {}, radius: {}, type: {} },
          bindings: {},
          pages: [{ id: 'main', title: 'Main', boards: [{ name: 'Home', title: 'Home', x: 0, y: 0, width: 800, height: 600 }] }],
        }),
      ),
    })

    const result = lintDesignFromFiles(files)
    expect(result.ok).toBe(true)
    expect(result.problems.map((p) => p.rule)).toContain('board-raw-value')
  })
})
