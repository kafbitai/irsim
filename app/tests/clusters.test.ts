import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { lintDesign } from '../../bin/lib/lint-design.mjs'
import { clustersOf, wordsOf } from '../src/lib/clusters.mjs'
import { arrangeContent, createSpace, drawnRect, hull, overlaps, sectionTree } from '../src/lib/layout-engine.mjs'

type Board = { name: string; width: number; height: number; x: number; y: number; cluster?: string; section?: string }

const named = (names: string[]) => names.map((name) => ({ name }))
const summary = (boards: { name: string; board?: string; cluster?: string }[]) =>
  clustersOf(boards).map(({ name, boards: members }) => [name, members.map((board) => board.name)])
const sizes = (boards: { name: string }[]) => Object.fromEntries(clustersOf(boards).map(({ name, boards: members }) => [name, members.length]))
const STATES = ['', 'Dark', 'Phone', 'Tablet', 'Empty', 'Loading', 'Error', 'Long']
const screens = (...subjects: string[]) => subjects.flatMap((subject) => STATES.map((state) => `${subject}${state}`))

describe('wordsOf', () => {
  it.each([
    ['OAuth2SignIn', ['O', 'Auth', '2', 'Sign', 'In']],
    ['HTMLExport', ['HTML', 'Export']],
    ['step1Dark', ['step', '1', 'Dark']],
    ['user-menu_open', ['user', 'menu', 'open']],
  ])('%s', (name, words) => expect(wordsOf(name)).toEqual(words))
})

describe('clustersOf', () => {
  it('groups the states of a screen with it, and names no cluster after a state', () => {
    expect(sizes(named(screens('Login', 'Cart', 'Invoice')))).toEqual({ Login: 8, Cart: 8, Invoice: 8 })
    expect(sizes(named(['DarkLogin', 'DarkCart', 'DarkInvoice', ...screens('Login', 'Cart')]))).toEqual({ Login: 9, Cart: 9, Other: 1 })
  })

  it('skips the words that all names share, also when one of them is a state word', () => {
    for (const prefix of ['App', 'AcmeMobile']) {
      expect(Object.keys(sizes(named(screens(`${prefix}Login`, `${prefix}Cart`))))).toEqual(['Login', 'Cart'])
    }
  })

  it('splits a large cluster by the next word and leaves a small one whole', () => {
    const parts = ['List', 'Detail', 'Form', 'Menu', 'Dialog'].map((part) => `AdminUser${part}`)
    const boards = named([...screens(...parts), ...screens('AdminTeam')])
    expect(sizes(boards)).toEqual({ 'User List': 8, 'User Detail': 8, 'User Form': 8, 'User Menu': 8, 'User Dialog': 8, Team: 8 })
    expect(sizes(named([...screens('AdminUserList'), 'AdminUserDetail', ...screens('AdminTeam')]))).toEqual({ User: 9, Team: 8 })
  })

  it('makes one cluster of names that share nothing, or too little', () => {
    const letters = [...'abcdefghijklmnop']
    expect(clustersOf(named(letters.map((letter) => `Q${letter}x`)))).toHaveLength(1)
    expect(clustersOf(named(['CartList', 'CartForm', ...letters.map((letter) => `Q${letter}x`)]))).toHaveLength(1)
  })

  it('puts boards that match nothing in one last cluster', () => {
    expect(summary(named(['Welcome', ...screens('Login'), ...screens('Cart'), 'Help'])).at(-1)).toEqual(['Other', ['Welcome', 'Help']])
  })

  it('takes the tag over the name, and keeps the page order in a cluster', () => {
    const boards = [
      ...named(['LoginLong', 'Login']),
      { name: 'CartDark', cluster: 'Checkout flow' },
      ...named(['LoginDark', 'Cart', 'CartPhone', 'CartEmpty', 'LoginPhone']),
      { name: 'Receipt', cluster: 'checkout-flow' },
      { name: 'Reset', cluster: ' login ' },
    ]
    expect(summary(boards)).toEqual([
      ['login', ['LoginLong', 'Login', 'LoginDark', 'LoginPhone', 'Reset']],
      ['Checkout flow', ['CartDark', 'Receipt']],
      ['Cart', ['Cart', 'CartPhone', 'CartEmpty']],
    ])
  })

  it('groups up to 8 boards by tag only', () => {
    const boards = [...named(['LoginA', 'LoginB', 'CartA', 'CartB']), { name: 'CartC', cluster: 'Payment' }]
    expect(sizes(boards)).toEqual({ Payment: 1, Other: 4 })
  })

  it('counts a frame of another board with that board, and ignores a tag that is not a name', () => {
    const boards = [...named([...screens('Login'), ...screens('Cart')]), { name: 'Expired', board: 'Login' }, { name: 'CartOld', cluster: '  ' }]
    expect(sizes(boards)).toEqual({ Login: 9, Cart: 9 })
  })
})

describe('an arrange', () => {
  const SIZES = [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 2560, height: 1440 }]
  const boardsOf = (names: string[], extra: object = {}): Board[] =>
    names.map((name, at) => ({ name, x: at * 7, y: at * 5, ...(SIZES[at % SIZES.length] as { width: number; height: number }), ...extra }))
  const subjects = ['Login', 'Cart', 'Invoice', 'Report', 'Team', 'Search', 'Message']
  const apart = (a: Board, b: Board) =>
    Math.max(Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width), Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height))
  const least = (from: Board[], to: Board[]) => Math.min(...from.flatMap((a) => to.filter((b) => b !== a).map((b) => apart(a, b))))
  const collisions = (boards: Board[]) => boards.flatMap((a, at) => boards.slice(at + 1).filter((b) => overlaps(drawnRect(a), drawnRect(b))))

  it('keeps a cluster together, the clusters further apart and the sections furthest', () => {
    const sections = [{ id: 'a' }, { id: 'b' }, { id: 'b1', parent: 'b' }]
    const names = (prefix: string) => screens(...subjects.map((subject) => `${prefix}${subject}`))
    const boards = [...boardsOf(names('Shop'), { section: 'a' }), ...boardsOf(names('Desk'), { section: 'b1' }), ...boardsOf(['Help'], { section: 'b' })]
    const out = arrangeContent(boards, sections)!.boards
    const [a, b] = ['a', 'b1'].map((id) => out.filter((board) => board.section === id)) as [Board[], Board[]]
    const clusters = clustersOf(a)
    const between = Math.min(...clusters.map(({ boards: own }) => least(own, a.filter((board) => !own.includes(board)))))
    expect(Math.max(...clusters.map(({ boards: own }) => least(own, own)))).toBe(80)
    expect(between).toBeGreaterThanOrEqual(240)
    expect(least(a, b)).toBeGreaterThan(between)
    expect(collisions(out)).toEqual([])
  })

  it('fills an area close to a wide screen, moves nothing the second time and depends on the input only', () => {
    const boards = boardsOf(screens(...subjects, ...subjects.map((subject) => `${subject}Form`)))
    const out = arrangeContent(boards, [])!.boards
    const box = hull(out.map(drawnRect))
    expect(box.width / box.height).toBeGreaterThan(1.2)
    expect(box.width / box.height).toBeLessThan(2.2)
    expect(arrangeContent(out, [])!.boards).toEqual(out)
    expect(arrangeContent(structuredClone(boards), [])!.boards).toEqual(out)
  })

  it('leaves room for names of 21 px with the page in view: between rows, and in the box of a section', () => {
    const names = screens(...subjects, ...subjects.map((subject) => `${subject}Form`))
    const sections = [{ id: 'a' }, { id: 'b' }]
    const out = arrangeContent(sections.flatMap(({ id }) => boardsOf(names.map((name) => `${name}${id}`), { section: id })), sections)!
    const space = createSpace(sectionTree(out.sections), out.boards)
    const areas = sections.map(({ id }) => space.area(id)!)
    const page = hull(areas)
    const name = (21 * Math.max(page.width, page.height * 1.6)) / 1100
    const boxes = clustersOf(out.boards.filter((board) => board.section === 'a')).map((cluster) => hull(cluster.boards))
    const columns = boxes.flatMap((a) => boxes.filter((b) => b.y === a.y && b.x > a.x).map((b) => b.x - a.x - a.width))
    const rows = boxes.flatMap((a) => boxes.filter((b) => b.y > a.y && b.x < a.x + a.width && a.x < b.x + b.width).map((b) => b.y - a.y - a.height))
    expect(rows.length).toBeGreaterThan(0)
    expect(Math.min(...rows) - name).toBeGreaterThanOrEqual(Math.min(...columns))
    expect(Math.min(...boxes.map((box) => box.y)) - areas[0]!.y).toBeGreaterThan(name)
    expect(arrangeContent(out.boards, out.sections)).toEqual(out)
  })

  it('moves the room for the names of a neighbour section with its boards', () => {
    const sections = [{ id: 'a' }, { id: 'b' }]
    const names = (id: string) => screens(...subjects).map((name) => `${name}${id}`)
    const { boards, sections: areas } = arrangeContent([...boardsOf(['One'], { section: 'a' }), ...boardsOf(names('b'), { section: 'b' })], sections)!
    const out = arrangeContent([...boards, ...boardsOf(names('a'), { section: 'a' })], areas, { section: 'a' })!
    const height = (list: Board[], given: typeof areas) => createSpace(sectionTree(given), list).area('b')!.height
    expect(out.boards.find((board) => board.section === 'b')).not.toEqual(boards.find((board) => board.section === 'b'))
    expect(height(out.boards, out.sections)).toBe(height(boards, areas))
  })

  it('moves nothing in a section of an arranged page', () => {
    const sections = [{ id: 'a' }, { id: 'b' }]
    const boards = sections.flatMap(({ id }) => boardsOf(screens(...subjects).map((name) => `${name}${id}`), { section: id }))
    const out = arrangeContent(boards, sections)!
    expect(arrangeContent(out.boards, out.sections, { section: 'b' })!.boards).toEqual(out.boards)
  })

  it.each(['row', 'column', 'grid', 'wrap', 'flow'])('leaves the clusters out of a section with the layout %s', (mode) => {
    const place = (tag: object) => {
      const boards = boardsOf(screens(...subjects), { section: 's' }).map((board, at) => ({ ...board, ...(at % 2 ? tag : {}) }))
      return arrangeContent(boards, [{ id: 's', layout: { mode, gap: 80 } }])!.boards.map(({ x, y }) => [x, y])
    }
    expect(place({ cluster: 'Odd' })).toEqual(place({}))
  })

  it('follows the links in a cluster, in rows when the flow is a long line', () => {
    const chain = (count: number): Board[] => {
      const names = Array.from({ length: count }, (_, at) => `Step${count - at}`)
      const boards = names.map((name) => ({ name, x: 0, y: 0, width: 800, height: 600 }))
      const edges = names.slice(1).map((name, at): [string, string] => [name, names[at] as string])
      return arrangeContent(boards, [], { edges })!.boards
    }
    const reading = (boards: Board[]) => [...boards].sort((a, b) => a.y - b.y || a.x - b.x).map((board) => board.name)
    const steps = (count: number) => Array.from({ length: count }, (_, at) => `Step${at + 1}`)
    expect(new Set(chain(4).map((board) => board.y)).size).toBe(1)
    expect(new Set(chain(30).map((board) => board.y)).size).toBeGreaterThan(3)
    expect([reading(chain(4)), reading(chain(30))]).toEqual([steps(4), steps(30)])
  })
})

describe('the cluster of a board in canvas.json', () => {
  const dirs: string[] = []
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))
  const folder = (boards: object[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'irsim-clusters-'))
    dirs.push(dir)
    for (const { name } of boards as { name: string }[]) {
      writeFileSync(join(dir, `${name}.html`), `<html><head><title>${name}</title></head><body><board></board><script type="text/x-board" data-props='{"$preview":{"width":800,"height":600}}'></script></body></html>`)
    }
    writeFileSync(join(dir, 'canvas.json'), JSON.stringify({ version: 1, pages: [{ id: 'p', title: 'P', boards }] }))
    return dir
  }
  const irsim = (dir: string, ...args: string[]) =>
    execFileSync('node', [resolve(__dirname, '../../bin/irsim'), ...args, '--design-dir', dir], { encoding: 'utf8' })
  const read = (dir: string) => (JSON.parse(readFileSync(join(dir, 'canvas.json'), 'utf8')) as { pages: { boards: Board[] }[] }).pages[0]!.boards

  it('stays through a build, which moves nothing, and an arrange that prints the clusters', () => {
    const size = { width: 800, height: 600 }
    const dir = folder(['A', 'B', 'C', 'D'].map((name, at) => ({ name, title: name, x: at * 900, y: 0, ...size, ...(at > 1 ? { cluster: 'Payment' } : {}) })))
    irsim(dir, 'build')
    expect(read(dir).map(({ x, cluster }) => [x, cluster])).toEqual([[0, undefined], [900, undefined], [1800, 'Payment'], [2700, 'Payment']])
    expect(irsim(dir, 'arrange', '--page', 'p')).toContain('clusters of the page: Payment (2), Other (2)')
    expect(read(dir).map((board) => board.cluster)).toEqual([undefined, undefined, 'Payment', 'Payment'])
  })

  it('is an error in irsim lint when it is not a name of 1 to 60 characters', () => {
    const dir = folder([{ name: 'A', cluster: 5 }, { name: 'B', cluster: ' ' }, { name: 'C', cluster: 'x'.repeat(61) }, { name: 'D', cluster: 'Payment' }])
    const found = lintDesign(dir).problems.filter((problem) => problem.rule === 'board-cluster')
    expect(found.map(({ severity, path }) => [severity, path])).toEqual([0, 1, 2].map((at) => ['error', `pages[0].boards[${at}].cluster`]))
  })
})

describe('clusters with device bodies', () => {
  it('holds laptop bases and titles and keeps two device clusters apart after arrange', () => {
    const boards = [
      { name: 'LapA', x: 0, y: 0, width: 1440, height: 900, device: 'laptop', cluster: 'Laptops' },
      { name: 'LapB', x: 1520, y: 0, width: 1440, height: 900, device: 'laptop', cluster: 'Laptops' },
      { name: 'PhA', x: 0, y: 1100, width: 390, height: 844, device: 'phone', cluster: 'Phones' },
      { name: 'PhB', x: 470, y: 1100, width: 390, height: 844, device: 'phone', cluster: 'Phones' },
    ]
    const out = arrangeContent(boards, [])!.boards
    const rects = out.map((b) => drawnRect(b))
    const laps = rects.slice(0, 2)
    const phs = rects.slice(2, 4)
    expect(overlaps(hull(laps), hull(phs))).toBe(false)
    expect(overlaps(laps[0]!, laps[1]!)).toBe(false)
    expect(overlaps(phs[0]!, phs[1]!)).toBe(false)
  })
})
