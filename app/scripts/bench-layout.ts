import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildCanvas } from '../../bin/lib/build-canvas.mjs'
import { lintDesign } from '../../bin/lib/lint-design.mjs'
import { type CanvasFile, syncFromDisk } from '../src/lib/canvas-layout'

const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 800, height: 600 },
  { width: 1440, height: 900 },
]
const BUDGET_SAMPLES = 25
const SAMPLE_MS = 700

type Board = { name: string; title: string; width: number; height: number; section: string; x?: number; y?: number }

const SHAPES = { sections: 10, single: Number.POSITIVE_INFINITY, modes: 10, 'single-grid': Number.POSITIVE_INFINITY }
const MODES = [{ mode: 'row' }, { mode: 'grid' }, { mode: 'column' }, { mode: 'wrap', gap: 80 }, { mode: 'flow' }]

const fixture = (count: number, shape: keyof typeof SHAPES) => {
  const perSection = SHAPES[shape]
  const layoutOf = (at: number): { layout?: object } =>
    shape === 'modes' ? { layout: MODES[at % MODES.length] as object } : shape === 'single-grid' ? { layout: { mode: 'grid' } } : {}
  const sections: { id: string; title: string; parent?: string; layout?: object }[] = []
  for (let at = 0; at < Math.max(1, Math.ceil(count / perSection)); at += 1) {
    sections.push({ id: `s${at}`, title: `S${at}`, ...layoutOf(at), ...(at % 3 === 2 ? { parent: `s${at - 1}` } : {}) })
  }
  const boards: Board[] = Array.from({ length: count }, (_, at) => ({
    name: `B${at}`,
    title: `B${at}`,
    ...(SIZES[at % SIZES.length] as { width: number; height: number }),
    section: `s${Math.floor(at / perSection)}`,
  }))
  return { sections, boards }
}

const canvasOf = (sections: unknown[], boards: unknown[]) =>
  ({ version: 1, pages: [{ id: 'p', title: 'P', sections, boards }] }) as unknown as CanvasFile

const writeFolder = (dir: string, boards: Board[], canvas: CanvasFile) => {
  for (const board of boards) {
    writeFileSync(
      join(dir, `${board.name}.html`),
      `<html><head><title>${board.title}</title></head><body><board></board><script type="text/x-board" data-props='${JSON.stringify({ $preview: { width: board.width, height: board.height } })}'></script></body></html>`,
    )
  }
  writeFileSync(join(dir, 'canvas.json'), JSON.stringify(canvas))
}

const time = (run: () => void, setup: () => void = () => {}): string => {
  const samples: number[] = []
  let spent = 0
  while (samples.length < BUDGET_SAMPLES && (samples.length < 1 || spent < SAMPLE_MS)) {
    setup()
    const start = performance.now()
    run()
    const took = performance.now() - start
    samples.push(took)
    spent += took
  }
  samples.sort((a, b) => a - b)
  return (samples[Math.floor(samples.length / 2)] as number).toFixed(1)
}

const counts = (process.argv[2] ?? '20,100,300,1000').split(',').map(Number)
const shapes = (process.argv[3] ?? 'sections,single,modes,single-grid').split(',') as (keyof typeof SHAPES)[]
const only = process.argv[4]?.split(',')

for (const shape of shapes) for (const count of counts) {
  const dir = mkdtempSync(join(tmpdir(), 'irsim-bench-'))
  const { sections, boards } = fixture(count, shape)
  const blank = canvasOf(sections, boards.map(({ width: _w, height: _h, title: _t, ...rest }) => rest))
  writeFolder(dir, boards, blank)
  const canvasFile = join(dir, 'canvas.json')
  const report = (name: string, value: () => string) => {
    if (only && !only.includes(name)) return
    console.log(`${shape}\t${count}\t${name}\t${value()} ms`)
  }
  report('warm-up', () => time(() => buildCanvas(dir), () => writeFileSync(canvasFile, JSON.stringify(blank))))
  report('build-all-new', () => time(() => buildCanvas(dir), () => writeFileSync(canvasFile, JSON.stringify(blank))))
  writeFileSync(canvasFile, JSON.stringify(blank))
  buildCanvas(dir)
  const built = JSON.parse(readFileSync(canvasFile, 'utf8')) as CanvasFile
  const page = built.pages[0] as unknown as { boards: Board[] }
  const extra = { name: 'Extra', title: 'Extra', width: 800, height: 600, section: 's0' }
  writeFolder(dir, [extra], canvasOf(sections, [...page.boards, { name: 'Extra', section: 's0' }]))
  const withExtra = canvasOf(sections, [...page.boards, { name: 'Extra', section: 's0' }])
  report('build-add-one', () => time(() => buildCanvas(dir), () => writeFileSync(canvasFile, JSON.stringify(withExtra))))
  const unplaced = canvasOf(sections, [...page.boards, extra])
  report('sync-add-one', () => time(() => syncFromDisk(built, unplaced)))
  const wider = canvasOf(sections, page.boards.map((b, at) => (at === 0 ? { ...b, width: b.width + 600 } : b)))
  report('sync-resize-one', () => time(() => syncFromDisk(built, wider)))
  const last = sections.at(-1)?.id
  const regrouped = canvasOf(sections, page.boards.map((b, at) => (at === 0 ? { ...b, section: last } : b)))
  report('sync-change-section', () => time(() => syncFromDisk(built, regrouped)))
  report('sync-all-new', () => time(() => syncFromDisk(canvasOf([], []), canvasOf(sections, boards.map((b) => ({ ...b }))))))
  const more = Array.from({ length: Math.ceil(count / 10) }, (_, at) => ({ name: `More${at}`, title: `More${at}`, width: 800, height: 600, section: `s${at % sections.length}` }))
  const withMore = canvasOf(sections, [...page.boards, ...more.map(({ name, section }) => ({ name, section }))])
  writeFolder(dir, more, withMore)
  report('build-add-10pct', () => time(() => buildCanvas(dir), () => writeFileSync(canvasFile, JSON.stringify(withMore))))
  report('sync-add-10pct', () => time(() => syncFromDisk(built, canvasOf(sections, [...page.boards, ...more]))))
  writeFileSync(canvasFile, JSON.stringify(built))
  report('lint', () => time(() => lintDesign(dir)))
  rmSync(dir, { recursive: true, force: true })
}
