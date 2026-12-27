/**
 * Measures an arrange of whole pages: `bun scripts/bench-clusters.ts [engine.mjs] [design folder]`. Pass the
 * `layout-engine.mjs` of another checkout to compare with it.
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { linksOf } from '../../bin/lib/build-canvas.mjs'
import { clustersOf } from '../src/lib/clusters.mjs'

type Board = { name: string; board?: string; width: number; height: number; x: number; y: number; section?: string }
type Section = { id: string; title: string; parent?: string; layout?: object }
type Page = { boards: Board[]; sections: Section[]; edges: [string, string][] }

const { arrangeContent, createSpace, drawnRect, hull, overlaps, sectionTree } = (await import(
  resolve(process.argv[2] ?? 'src/lib/layout-engine.mjs')
)) as typeof import('../src/lib/layout-engine.mjs')
const design = resolve(process.argv[3] ?? '../design')

/** The width of the view that shows the whole page, and the height of a cluster name above its boards, in screen pixels. */
const VIEW = 1100
const NAME = 21

const WIDE = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
const SIZES = [WIDE, PHONE, { width: 800, height: 600 }, { width: 2560, height: 1440 }, { width: 820, height: 1180 }]
const SUBJECTS = ['Login', 'Cart', 'Order', 'Profile', 'Search', 'Invoice', 'Report', 'Team', 'Message', 'Product', 'Billing', 'Calendar']
const PARTS = ['List', 'Detail', 'Form', 'Menu', 'Dialog', 'Summary', 'History', 'Filter']
const STATES = ['', 'Dark', 'Phone', 'Empty', 'Error', 'Loading', 'Tablet']

const letters = (at: number): string => (at < 26 ? '' : letters(Math.floor(at / 26) - 1)) + String.fromCharCode(97 + (at % 26))
const only = (at: number) => `Q${letters(at)}x`
const page = (names: string[], sizeOf: (at: number) => { width: number; height: number } = () => WIDE): Page => ({
  sections: [],
  edges: [],
  boards: names.map((name, at) => ({ name, ...sizeOf(at), x: (at % 40) * 3000, y: Math.floor(at / 40) * 2000 })),
})
const named = (count: number, prefix = ''): string[] =>
  Array.from({ length: count }, (_, at) => {
    const screen = Math.floor(at / STATES.length)
    const subject = SUBJECTS[screen % SUBJECTS.length]
    const round = Math.floor(screen / SUBJECTS.length)
    return `${prefix}${subject}${PARTS[round % PARTS.length]}${round >= PARTS.length ? round : ''}${STATES[at % STATES.length]}`
  })

const canvas = JSON.parse(readFileSync(join(design, 'canvas.json'), 'utf8')) as { pages: { id: string; boards: Board[]; sections?: Section[] }[] }
const pageOf = (boards: Board[], sections: Section[]): Page => {
  const sourceOf = new Map(boards.map((board) => [board.name, board.board ?? board.name]))
  return { boards, sections, edges: linksOf(design, boards, (name: string) => sourceOf.get(name)) as [string, string][] }
}
const withoutSection = ({ section: _section, ...board }: Board): Board => board

const sets: Record<string, Page> = {
  ...Object.fromEntries(canvas.pages.map(({ id, boards, sections }) => [`page ${id}`, pageOf(boards, sections ?? [])])),
  'all boards, no sections': pageOf(canvas.pages.flatMap(({ boards }) => boards.map(withoutSection)), []),
  '300, one prefix': page(named(300, 'App')),
  '300, one prefix and nothing else shared': page(Array.from({ length: 300 }, (_, at) => `App${only(at)}`)),
  '300, no shared prefix': page(Array.from({ length: 300 }, (_, at) => only(at))),
  '300, names over 150 characters': page(named(300, 'TheVeryLongNameOfAProductThatNobodyShortened'.repeat(3))),
  '300, mixed sizes': page(named(300), (at) => SIZES[(at * 7) % SIZES.length] as typeof WIDE),
  '300, phones only': page(named(300), () => PHONE),
  '1000 boards': page(named(1000), (at) => SIZES[(at * 7) % SIZES.length] as typeof WIDE),
}

const distance = (a: Board, b: Board) =>
  Math.max(Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width), Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height))
const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0

const measure = ({ boards, sections, edges }: Page) => {
  const times: number[] = []
  let result = { boards, sections }
  for (let run = 0; run < 7; run += 1) {
    const start = performance.now()
    result = arrangeContent(boards, sections, { edges })!
    times.push(performance.now() - start)
  }
  const out = result.boards
  const again = arrangeContent(out, result.sections, { edges })!.boards
  const groups = new Map<string, Board[]>()
  for (const board of out) groups.set(board.section ?? '', [...(groups.get(board.section ?? '') ?? []), board])
  const clusterOf = new Map<Board, string>()
  let clusters = 0
  for (const [section, members] of groups) {
    const isManual = sections.some((entry) => entry.id === section && entry.layout)
    const found = isManual ? [{ name: '', boards: members }] : clustersOf(members)
    clusters += found.length
    for (const cluster of found) for (const board of cluster.boards) clusterOf.set(board, `${section}/${cluster.name}`)
  }
  const [inner, between, apart]: number[][] = [[], [], []] as unknown as number[][]
  let covered = 0
  for (const board of out) {
    let [own, other, away] = [Infinity, Infinity, Infinity]
    for (const next of out) {
      if (next === board) continue
      if (overlaps(drawnRect(board), drawnRect(next))) covered += 0.5
      const gap = distance(board, next)
      if (next.section !== board.section) away = Math.min(away, gap)
      else if (clusterOf.get(next) !== clusterOf.get(board)) other = Math.min(other, gap)
      else own = Math.min(own, gap)
    }
    if (own < Infinity) inner!.push(own)
    if (other < Infinity) between!.push(other)
    if (away < Infinity) apart!.push(away)
  }
  const space = createSpace(sectionTree(result.sections), out)
  for (const container of [null, ...sections.map(({ id }) => id)]) {
    const units = space.units(container).filter((unit) => unit.section !== null)
    units.forEach((a, at) => units.slice(at + 1).forEach((b) => overlaps(a, b) && (covered += 1)))
  }
  const box = hull([...out.map(drawnRect), ...sections.flatMap(({ id }) => space.area(id) ?? [])])
  const pixel = Math.max(box.width, box.height * 1.6) / VIEW
  const named = new Map<string, Board[][]>()
  for (const [section, members] of groups) {
    const found = sections.some((entry) => entry.id === section && entry.layout) ? [] : clustersOf(members)
    if (found.length > 1) named.set(section, found.map((cluster) => cluster.boards))
  }
  const [rows, tops]: number[][] = [[], []] as unknown as number[][]
  for (const [section, found] of named) {
    const boxes = found.map((members) => hull(members))
    for (const a of boxes)
      for (const b of boxes) if (b.y >= a.y + a.height && a.x < b.x + b.width && b.x < a.x + a.width) rows!.push(b.y - a.y - a.height)
    const area = section === '' ? null : space.area(section)
    if (area) tops!.push(Math.min(...boxes.map((rect) => rect.y)) - area.y)
  }
  const pixels = (values: number[], used = 0) => (values.length > 0 ? (Math.min(...values) / pixel - used).toFixed(0) : '-')
  const least = (values: number[]) => (values.length > 0 ? Math.min(...values) : 0)
  const small = median(inner!)
  return {
    clusters,
    size: `${box.width} x ${box.height}`,
    shape: (box.width / box.height).toFixed(2),
    zoom: `${(Math.min(1440 / box.width, 900 / box.height) * 100).toFixed(1)}%`,
    inner: small,
    between: least(between!) || '-',
    ratio: between!.length > 0 ? (least(between!) / small).toFixed(1) : '-',
    sections: least(apart!) || '-',
    columns: pixels(between!),
    rows: pixels(rows!, NAME),
    top: pixels(tops!),
    overlaps: covered,
    stable: again.every((board, at) => board.x === out[at]!.x && board.y === out[at]!.y),
    ms: median(times).toFixed(1),
  }
}

console.log('| Set | Boards | Clusters | Area | Width / height | Zoom to fit 1440 x 900 | Inner gap | Gap between clusters | Ratio | Gap between boards of two sections | Columns, px | Rows below the name, px | Top of a section, px | Overlaps | Same when repeated | ms |')
console.log(`|${' --- |'.repeat(16)}`)
for (const [name, set] of Object.entries(sets)) {
  console.log(`| ${name} | ${set.boards.length} | ${Object.values(measure(set)).join(' | ')} |`)
}
