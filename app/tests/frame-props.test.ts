import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildCanvas } from '../../bin/lib/build-canvas.mjs'
import { exportSite } from '../../bin/lib/export-site.mjs'
import { lintDesign } from '../../bin/lib/lint-design.mjs'
import { GET } from '../src/app/b/[board]/route'
import { closureOf } from '../src/lib/closure'
import { readCanvasPages } from '../src/lib/canvas-pages'

const SAMPLE_BOARD = `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<title>Lead detail</title>
<script src="./support.js"></script>
</head>
<body>
<board>
<div data-source="{{source}}" data-count="{{count}}">{{label}}</div>
</board>
<script type="text/x-board" data-props='{"source":{"editor":"enum","default":"manual","options":["manual","import","system"]},"count":{"editor":"number","default":1},"label":{"editor":"text","default":"Default"},"$preview":{"width":480,"height":320}}'>
class Component extends BoardLogic {
  renderVals() {
    return {
      source: this.props.source,
      count: this.props.count,
      label: this.props.label,
    }
  }
}
</script>
</body>
</html>
`

const roots: string[] = []
const prevDesignDir = process.env.IRSIM_DESIGN_DIR

const makeDesignDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'irsim-frame-props-'))
  roots.push(dir)
  writeFileSync(join(dir, 'LeadDetail.html'), SAMPLE_BOARD)
  return dir
}

const framesIn = (outDir: string): Record<string, unknown> => {
  const page = /location\.replace\("\.\.\/([^"]+)"/.exec(readFileSync(join(outDir, 'b', 'index.html'), 'utf8'))?.[1] ?? ''
  return JSON.parse(/id="irsim-frames">(.*?)<\/script>/s.exec(readFileSync(join(outDir, page), 'utf8'))?.[1] ?? '').frames
}

afterEach(() => {
  if (prevDesignDir === undefined) delete process.env.IRSIM_DESIGN_DIR
  else process.env.IRSIM_DESIGN_DIR = prevDesignDir
  while (roots.length > 0) rmSync(roots.pop() as string, { recursive: true, force: true })
})

describe('frame props in canvas.json', () => {
  test('buildCanvas preserves board, props, custom title and does not list source as unsorted', () => {
    const dir = makeDesignDir()
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify(
        {
          version: 1,
          pages: [
            {
              id: 'leads',
              title: 'Leads',
              boards: [
                {
                  name: 'LeadDetailManual',
                  board: 'LeadDetail',
                  title: 'Lead detail: manual',
                  props: { source: 'manual', count: 3 },
                },
                {
                  name: 'LeadDetailImport',
                  board: 'LeadDetail',
                  title: 'Lead detail: import',
                  props: { source: 'import', count: 12 },
                },
              ],
            },
          ],
          overrides: { colors: {}, radius: {}, type: {} },
          bindings: {},
        },
        null,
        2,
      ),
    )

    const result = buildCanvas(dir)
    expect(result.pages).toBe(1)
    expect(result.boards).toBe(2)

    const built = JSON.parse(readFileSync(join(dir, 'canvas.json'), 'utf8'))
    expect(built.pages).toHaveLength(1)
    expect(built.pages[0].boards[0]).toMatchObject({
      name: 'LeadDetailManual',
      board: 'LeadDetail',
      title: 'Lead detail: manual',
      props: { source: 'manual', count: 3 },
      width: 480,
      height: 320,
    })
    expect(built.pages[0].boards[1]).toMatchObject({
      name: 'LeadDetailImport',
      board: 'LeadDetail',
      title: 'Lead detail: import',
      props: { source: 'import', count: 12 },
      width: 480,
      height: 320,
    })
  })

  test('lintDesign accepts valid prop-backed frames and rejects bad board/props', () => {
    const dir = makeDesignDir()
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'leads',
            title: 'Leads',
            boards: [
              {
                name: 'LeadDetailManual',
                board: 'LeadDetail',
                title: 'Lead detail: manual',
                props: { source: 'manual' },
                x: 0,
                y: 0,
                width: 480,
                height: 320,
              },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )

    expect(lintDesign(dir).problems).toEqual([])

    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'leads',
            title: 'Leads',
            boards: [
              {
                name: 'LeadDetailBroken',
                board: 'DoesNotExist',
                title: 'Broken',
                props: ['not-an-object'],
                x: 0,
                y: 0,
                width: 480,
                height: 320,
              },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )

    const problems = lintDesign(dir).problems
    expect(problems.some((p) => p.rule === 'board-file-missing' && p.path.endsWith('.board'))).toBe(true)
    expect(problems.some((p) => p.rule === 'board-props')).toBe(true)
  })

  test('closureOf, readCanvasPages, and /b/[board] resolve source board and props with distinct hashes', async () => {
    const dir = makeDesignDir()
    process.env.IRSIM_DESIGN_DIR = dir
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'leads',
            title: 'Leads',
            boards: [
              {
                name: 'LeadDetailManual',
                board: 'LeadDetail',
                title: 'Lead detail: manual',
                props: { source: 'manual', count: 3 },
                x: 0,
                y: 0,
                width: 480,
                height: 320,
              },
              {
                name: 'LeadDetailImport',
                board: 'LeadDetail',
                title: 'Lead detail: import',
                props: { source: 'import', count: 12 },
                x: 560,
                y: 0,
                width: 480,
                height: 320,
              },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )

    const pages = await readCanvasPages()
    expect(pages).toHaveLength(1)
    expect(pages[0]?.boards.map((b) => b.name)).toEqual(['LeadDetailManual', 'LeadDetailImport'])

    const manual = await closureOf('LeadDetailManual')
    const imported = await closureOf('LeadDetailImport')
    expect(manual.source).toBe('LeadDetail')
    expect(manual.props).toEqual({ source: 'manual', count: 3 })
    expect(manual.boards.LeadDetailManual).toBe(SAMPLE_BOARD)
    expect(manual.render).not.toBe(imported.render)
    expect(manual.content).not.toBe(imported.content)
    expect(manual.hash).not.toBe(imported.hash)

    const res = await GET(new Request('http://localhost/b/LeadDetailImport'), {
      params: Promise.resolve({ board: 'LeadDetailImport' }),
    })
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('"board":"LeadDetailImport"')
    expect(html).toContain('"source":"LeadDetail"')
    expect(html).toContain('"props":{"source":"import","count":12}')
  })

  test('exportSite writes the board file and the props of a prop-backed frame', () => {
    const dir = makeDesignDir()
    const outDir = mkdtempSync(join(tmpdir(), 'irsim-frame-props-out-'))
    roots.push(outDir)
    const runtimeDir = join(import.meta.dir, '..', 'public', 'runtime')
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'leads',
            title: 'Leads',
            boards: [
              {
                name: 'LeadDetailManual',
                board: 'LeadDetail',
                title: 'Lead detail: manual',
                props: { source: 'manual', count: 3 },
                x: 0,
                y: 0,
                width: 480,
                height: 320,
              },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )

    mkdirSync(outDir, { recursive: true })
    exportSite({ designDir: dir, outDir, runtimeDir })
    expect(framesIn(outDir)).toEqual({ LeadDetailManual: { file: 'LeadDetail', props: { source: 'manual', count: 3 } } })
  })

  test('closureOf and /b/[board] reject traversal entry.board values', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'irsim-traversal-'))
    roots.push(parent)
    const dir = join(parent, 'design')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'LeadDetail.html'), SAMPLE_BOARD)
    writeFileSync(join(parent, 'secret.html'), '<board>TOP_SECRET</board>')
    process.env.IRSIM_DESIGN_DIR = dir
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'leads',
            title: 'Leads',
            boards: [
              {
                name: 'LeadDetailTraversal',
                board: '../secret',
                title: 'Traversal',
                x: 0,
                y: 0,
                width: 480,
                height: 320,
              },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )

    const closure = await closureOf('LeadDetailTraversal')
    expect(closure.source).toBe('LeadDetailTraversal')
    expect(closure.boards.LeadDetailTraversal).toBeUndefined()
    expect(closure.missing).toContain('LeadDetailTraversal')

    const res = await GET(new Request('http://localhost/b/LeadDetailTraversal'), {
      params: Promise.resolve({ board: 'LeadDetailTraversal' }),
    })
    expect(res.status).toBe(404)
  })

  test('exportSite skips boards with invalid board.name values', () => {
    const dir = makeDesignDir()
    const outDir = mkdtempSync(join(tmpdir(), 'irsim-frame-props-out-'))
    roots.push(outDir)
    const runtimeDir = join(import.meta.dir, '..', 'public', 'runtime')
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'leads',
            title: 'Leads',
            boards: [
              {
                name: '../escape',
                board: 'LeadDetail',
                title: 'Escape',
                x: 0,
                y: 0,
                width: 480,
                height: 320,
              },
              {
                name: 'LeadDetailManual',
                board: 'LeadDetail',
                title: 'Lead detail: manual',
                props: { source: 'manual' },
                x: 560,
                y: 0,
                width: 480,
                height: 320,
              },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )

    exportSite({ designDir: dir, outDir, runtimeDir })
    expect(existsSync(join(outDir, 'escape.html'))).toBe(false)
    expect(Object.keys(framesIn(outDir))).toEqual(['LeadDetailManual'])
  })
})
