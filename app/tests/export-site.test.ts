import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const LAUNCHER = resolve(__dirname, '../../bin/irsim')

type Preview = {
  title: string
  frames: { after: string }
  pages: { id: string; title: string; boards: { name: string; title: string }[] }[]
}

type BoardOptions = {
  size?: { width: number; height: number }
  imports?: string[]
  content?: string
}

const board = (title: string, options: BoardOptions = {}) =>
  `<!doctype html>
<html lang="en" dir="ltr"><head><meta charset="utf-8"><title>${title}</title>
<script src="./support.js"></script></head><body>
<x-dc>${options.content ?? `<div>${title}</div>`}${(options.imports ?? [])
    .map((name) => `<dc-import name="${name}"></dc-import>`)
    .join('')}</x-dc>
<script type="text/x-dc" data-props='${JSON.stringify(options.size ? { $preview: options.size } : {})}'>
class Component extends DCLogic { renderVals() { return {} } }
</script></body></html>`

let dir = ''
let out = ''

const add = (name: string, title: string, options: BoardOptions = {}) =>
  writeFileSync(join(dir, `${name}.dc.html`), board(title, options))

const writeCanvas = (pages: unknown) =>
  writeFileSync(
    join(dir, 'canvas.json'),
    JSON.stringify({ version: 1, pages, overrides: { colors: {}, radius: {}, type: {} }, bindings: {} }),
  )

const page = (name: string, title: string, x = 0, y = 0, width = 800, height = 600) => ({
  name,
  title,
  x,
  y,
  width,
  height,
})

const run = (...args: string[]) =>
  spawnSync('node', [LAUNCHER, 'export', '--design-dir', dir, '--out', out, ...args], {
    encoding: 'utf8',
  })

const read = (path: string) => readFileSync(join(out, path), 'utf8')

const preview = (): Preview => {
  const file = /<script src="(site\/[0-9a-f]{32}\.js)">/.exec(read('index.html'))?.[1] ?? ''
  const json = /^window\.__IRSIM_PREVIEW__ = (.*);\n$/s.exec(read(file))?.[1]
  if (!json) throw new Error('the index names no preview payload')
  return JSON.parse(json) as Preview
}

type Frames = {
  store: string
  boards: Record<string, { src: string; uses?: string[] }>
  frames: Record<string, unknown>
  modules: string[]
  css: string
  runtime: string
}
const framePage = () => preview().frames.after
const frames = () => JSON.parse(/id="irsim-frames">(.*?)<\/script>/s.exec(read(framePage()))?.[1] ?? '') as Frames
const stored = (name: string | undefined) => read(join('store', name ?? ''))

/** What is wrong with the names in `store/`: a host for many sites checks a file against its name. */
const misnamed = () =>
  readdirSync(join(out, 'store')).filter((name) => !name.startsWith(createHash('sha256').update(readFileSync(join(out, 'store', name))).digest('hex').slice(0, 32)))

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'irsim-export-design-'))
  out = mkdtempSync(join(tmpdir(), 'irsim-export-out-'))
  rmSync(out, { recursive: true, force: true })
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  rmSync(out, { recursive: true, force: true })
})

describe('irsim export', () => {
  it('writes the index, the viewer assets, the runtime and a frame per board', () => {
    add('Root', 'Root screen')
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])

    const result = run('--title', 'Review build')

    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain(`wrote ${out}: 1 pages, 1 boards`)
    expect(read('index.html')).toContain('<title>Review build</title>')
    const loaded = [...read('index.html').matchAll(/(?:src|href)="((?:site|store)\/[^"]+)"/g), ...read(framePage()).matchAll(/"\.\.\/\.\.\/(store\/[^"]+)"/g)].map(([, path]) => path ?? '')
    expect(loaded.length).toBeGreaterThan(15)
    expect(loaded.filter((path) => !existsSync(join(out, path)))).toEqual([])
    expect(misnamed()).toEqual([])
    expect(read('b/index.html')).toContain(framePage())
  })

  it('lists the canvas pages in data.js', () => {
    add('Root', 'Root screen')
    add('Other', 'Other screen')
    writeCanvas([
      {
        id: 'main',
        title: 'Main page',
        boards: [page('Root', 'Root screen'), page('Other', 'Other screen', 900, 0)],
      },
    ])

    expect(run().status).toBe(0)
    const data = preview()
    expect(data.title).toBe('irsim preview')
    expect(data.pages.map((entry) => [entry.id, entry.title])).toEqual([['main', 'Main page']])
    expect(data.pages[0]?.boards.map((entry) => entry.name)).toEqual(['Root', 'Other'])
  })

  it('names the sources of a board and of the boards it imports, and stores the same source once', () => {
    add('Leaf', 'Leaf part')
    add('Root', 'Root screen', { imports: ['Leaf'] })
    add('Copy', 'Root screen', { imports: ['Leaf'] })
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])

    expect(run().status).toBe(0)
    const { boards } = frames()
    expect(boards.Root?.uses).toEqual(['Leaf'])
    expect(boards.Leaf?.uses).toBeUndefined()
    expect(stored(boards.Leaf?.src)).toBe(board('Leaf part'))
    expect(boards.Copy?.src).toBe(boards.Root?.src)
  })

  it('keeps the files of shared/ together, and names what the stylesheet uses by its content', () => {
    add('Root', 'Root screen')
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])
    mkdirSync(join(dir, 'shared', 'ui'), { recursive: true })
    writeFileSync(join(dir, 'shared', 'base.css'), '.a{background:url(ui/logo.svg#a)}.b{background:url(./shared/ui/logo.svg)}.c{background:url(https://example.com/x.svg)}')
    writeFileSync(join(dir, 'shared', 'ui', 'format.js'), 'export const money = (n) => n')
    writeFileSync(join(dir, 'shared', 'ui', 'logo.svg'), '<svg></svg>')

    expect(run().status).toBe(0)
    const { css, modules } = frames()
    const logo = `${createHash('sha256').update('<svg></svg>').digest('hex').slice(0, 32)}.svg`
    expect(stored(css)).toBe(`/* base.css */\n.a{background:url("${logo}#a")}.b{background:url("${logo}")}.c{background:url(https://example.com/x.svg)}\n`)
    expect(stored(logo)).toBe('<svg></svg>')
    expect(modules).toEqual(['ui/format.js'])
    expect(readFileSync(join(out, framePage(), '../shared/ui/logo.svg'), 'utf8')).toBe('<svg></svg>')
    expect(existsSync(join(out, framePage(), '../shared/ui/format.js'))).toBe(true)
  })

  it('keeps the stylesheet next to shared/ when it uses @import without url() or references an SVG with relative paths', () => {
    add('Root', 'Root screen')
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])
    mkdirSync(join(dir, 'shared', 'ui'), { recursive: true })
    writeFileSync(join(dir, 'shared', 'base.css'), '@import "shared/other.css";\n.icon{background:url("./ui/icon.svg")}\n')
    writeFileSync(join(dir, 'shared', 'other.css'), '.o{color:green}\n')
    writeFileSync(join(dir, 'shared', 'ui', 'dot.png'), 'PNG')
    writeFileSync(join(dir, 'shared', 'ui', 'icon.svg'), '<svg><image href="dot.png"/></svg>')

    expect(run().status).toBe(0)
    const { css } = frames()
    expect(css).toMatch(/^\.\/[0-9a-f]{32}\.css$/)
    const cssPath = join(out, framePage(), '..', css)
    expect(existsSync(cssPath)).toBe(true)
    expect(readFileSync(cssPath, 'utf8')).toContain('@import "shared/other.css";')
    expect(readFileSync(join(out, framePage(), '../shared/other.css'), 'utf8')).toBe('.o{color:green}\n')
    expect(readFileSync(join(out, framePage(), '../shared/ui/icon.svg'), 'utf8')).toContain('href="dot.png"')
    expect(existsSync(join(out, framePage(), '../shared/ui/dot.png'))).toBe(true)
  })

  it('changes only the files that depend on an edit', () => {
    add('One', 'One')
    add('Two', 'Two')
    mkdirSync(join(dir, 'shared'))
    writeFileSync(join(dir, 'shared', 'base.css'), '.a{color:red}')
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('One', 'One'), page('Two', 'Two', 900)] }])
    const files = () => {
      expect(run().status).toBe(0)
      return new Set(readdirSync(out, { recursive: true, encoding: 'utf8' }).filter((path) => /\.\w+$/.test(path)))
    }
    const first = files()
    expect(files()).toEqual(first)

    add('One', 'One edited')
    const second = files()
    expect([...second].filter((path) => path.startsWith('store/') && !first.has(path))).toEqual([join('store', frames().boards.One?.src ?? '')])

    writeFileSync(join(dir, 'shared', 'base.css'), '.a{color:blue}')
    expect([...files()].filter((path) => path.startsWith('store/') && !second.has(path))).toEqual([join('store', frames().css)])
  })

  it('loads the files of store/ from another address with --store, adds a trailing slash, and keeps the boards on its own', () => {
    add('Root', 'Root screen')
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])

    expect(run('--store', 'https://files.example.com/a').status).toBe(0)
    expect(read('index.html')).not.toMatch(/"store\//)
    expect(framePage()).toMatch(/^site\//)
    expect(frames().store).toBe('https://files.example.com/a/')
    expect(readdirSync(join(out, 'store')).filter((name) => /\.html?$/.test(name))).toEqual([])
    expect(misnamed()).toEqual([])
    expect(read('.assetsignore')).toBe('store\n')

    expect(run('--store', 'http://files.example.com/a').status).toBe(0)
    expect(frames().store).toBe('http://files.example.com/a/')

    expect(run('--store', '/cdn/store').status).toBe(0)
    expect(frames().store).toBe('/cdn/store/')

    expect(run('--store', '../shared-store').status).toBe(0)
    expect(read('index.html')).toContain('../shared-store/')
    expect(frames().store).toBe('../../../shared-store/')

    for (const bad of ['ftp://files.example.com/', 'javascript:alert(1)', 'data:text/plain,x', '//evil.com/store', '']) {
      const result = run('--store', bad)
      expect(result.status, bad).toBe(2)
      expect(result.stderr, bad).toContain('--store needs')
    }
  })

  it('adds a board that canvas.json does not list to an Unsorted page', () => {
    add('Root', 'Root screen')
    add('Loose', 'Loose screen', { size: { width: 640, height: 480 } })
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])

    expect(run().status).toBe(0)
    const data = preview()
    expect(data.pages.map((entry) => entry.id)).toEqual(['main', 'unsorted'])
    expect(data.pages[1]?.boards.map((entry) => entry.name)).toEqual(['Loose'])
    expect(frames().boards.Loose).toBeDefined()
  })

  it('builds canvas.json when the design folder has none', () => {
    add('Root', 'Root screen')

    expect(run().status).toBe(0)
    expect(existsSync(join(dir, 'canvas.json'))).toBe(true)
    expect(preview().pages.map((entry) => entry.id)).toEqual(['unsorted'])
  })

  it('drops the files of boards removed since the last export', () => {
    add('Root', 'Root screen')
    add('Temp', 'Temp screen')
    writeCanvas([
      {
        id: 'main',
        title: 'Main',
        boards: [page('Root', 'Root screen'), page('Temp', 'Temp screen')],
      },
    ])
    expect(run().status).toBe(0)
    const source = join(out, 'store', frames().boards.Temp?.src ?? '')
    expect(existsSync(source)).toBe(true)

    rmSync(join(dir, 'Temp.dc.html'))
    expect(run().status).toBe(0)
    expect(existsSync(source)).toBe(false)
    expect(frames().boards.Temp).toBeUndefined()
  })

  it('reports a missing import but still writes the frame', () => {
    add('Root', 'Root screen', { imports: ['Gone'] })
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])

    const result = run()

    expect(result.status).toBe(0)
    expect(result.stderr).toContain('Root imports missing Gone')
    expect(frames().boards.Root?.uses).toEqual(['Gone'])
    expect(frames().boards.Gone).toBeUndefined()
  })

  it('refuses to write the preview into the design folder', () => {
    add('Root', 'Root screen')
    const result = spawnSync('node', [LAUNCHER, 'export', '--design-dir', dir, '--out', dir], {
      encoding: 'utf8',
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('refusing to write')
  })

  it('refuses an out folder that holds the design folder', () => {
    const parent = mkdtempSync(join(tmpdir(), 'irsim-export-parent-'))
    try {
      const design = join(parent, 'design')
      mkdirSync(design)
      writeFileSync(join(design, 'Root.dc.html'), board('Root screen'))
      const result = spawnSync('node', [LAUNCHER, 'export', '--design-dir', design, '--out', parent], {
        encoding: 'utf8',
      })
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('overlaps the design folder')
    } finally {
      rmSync(parent, { recursive: true, force: true })
    }
  })

  it('refuses an existing out folder that irsim export did not write, and overwrites one it did', () => {
    add('Root', 'Root screen')
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])
    mkdirSync(join(out, 'site'), { recursive: true })
    mkdirSync(join(out, 'store'), { recursive: true })
    writeFileSync(join(out, 'site', 'keep.txt'), 'mine')
    writeFileSync(join(out, 'store', 'keep.txt'), 'also mine')

    const refused = run()
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('did not write')
    expect(read('site/keep.txt')).toBe('mine')
    expect(read('store/keep.txt')).toBe('also mine')

    // A folder written by the version on main has generator="irsim" and data.js.
    rmSync(out, { recursive: true, force: true })
    mkdirSync(join(out, 'b'), { recursive: true })
    writeFileSync(join(out, 'index.html'), '<!doctype html><html><head><meta name="generator" content="irsim"></head><body><div id="pv-app"></div><script src="data.js"></script></body></html>')
    writeFileSync(join(out, 'data.js'), 'window.__IRSIM_PREVIEW__ = {};\n')
    expect(run().status).toBe(0)
    expect(existsSync(join(out, 'data.js'))).toBe(false)
    expect(existsSync(join(out, '_headers'))).toBe(true)

    // A repeated export to the same folder also works.
    expect(run().status).toBe(0)
  })

  it('skips a file whose name cannot be a board', () => {
    add('Root', 'Root screen')
    writeFileSync(join(dir, 'bad-name.dc.html'), board('Bad name'))
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])

    expect(run().status).toBe(0)
    expect(preview().pages.flatMap((entry) => entry.boards.map((b) => b.name))).toEqual(['Root'])
    expect(Object.keys(frames().boards)).toEqual(['Root'])
  })

  it('escapes the title and keeps crawlers away', () => {
    add('Root', 'Root screen')
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])

    expect(run('--title', '<Review & "build">').status).toBe(0)
    const index = read('index.html')
    expect(index).toContain('<title>&lt;Review &amp; &quot;build&quot;&gt;</title>')
    expect(index).toContain('name="robots" content="noindex, nofollow"')
  })

  it('keeps the pages of canvas.json even when the only board is unlisted', () => {
    add('Loose', 'Loose screen')
    writeCanvas([{ id: 'main', title: 'Main', boards: [] }])

    expect(run().status).toBe(0)
    const data = preview()
    expect(data.pages.map((entry) => entry.id)).toEqual(['main', 'unsorted'])
  })

  it('runs without app dependencies installed', () => {
    add('Root', 'Root screen')
    writeCanvas([{ id: 'main', title: 'Main', boards: [page('Root', 'Root screen')] }])
    mkdirSync(out, { recursive: true })
    const result = spawnSync('node', [LAUNCHER, 'export', '--design-dir', dir, '--out', out], {
      encoding: 'utf8',
      env: { ...process.env, NODE_PATH: '' },
    })
    expect(result.status, result.stderr).toBe(0)
  })
})
