import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const LAUNCHER = resolve(__dirname, '../../bin/irsim')

const board = (body: string) =>
  `<!doctype html><html><head><title>Board</title><script src="./support.js"></script></head><body><board>${body}</board></body></html>`

let repo = ''
let out = ''

const git = (...args: string[]) => {
  const run = spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(run.stderr)
  return run.stdout.trim()
}
const write = (files: Record<string, string>) => {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(repo, 'web/design', path, '..'), { recursive: true })
    writeFileSync(join(repo, 'web/design', path), content)
  }
}
const canvas = (...boards: Record<string, unknown>[]) =>
  JSON.stringify({ version: 1, pages: [{ id: 'main', title: 'Main', boards: boards.map((entry, at) => ({ x: at * 900, y: 0, width: 800, height: 600, ...entry })) }], overrides: {}, bindings: {} })
const commit = () => {
  git('add', '-A')
  git('commit', '-qm', 'step')
  return git('rev-parse', 'HEAD')
}
const run = (base: string, from = repo) =>
  spawnSync('node', [LAUNCHER, 'export', '--design-dir', join(from, 'web/design'), '--out', out, '--base', base], { encoding: 'utf8' })
const read = (path: string) => readFileSync(join(out, path), 'utf8')
type Version = { boards: Record<string, { src: string; uses?: string[] }>; css: string }
const pagePath = (folder: string) => join(folder, /location\.replace\("([^"]+)"/.exec(read(join(folder, 'index.html')))?.[1] ?? '')
const version = (folder: string): Version => JSON.parse(/id="irsim-frames">(.*?)<\/script>/s.exec(read(pagePath(folder)))?.[1] ?? '')
const oldSource = (name: string) => read(join('store', version('base/b').boards[name]?.src ?? ''))
const picture = (folder: string) => read(join(pagePath(folder), '../shared/pic.svg'))
const names = (list: { name: string }[]) => list.map(({ name }) => name)

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'irsim-base-repo-'))
  out = join(mkdtempSync(join(tmpdir(), 'irsim-base-out-')), 'site')
  git('init', '-q', '-b', 'main')
})

afterEach(() => {
  rmSync(repo, { recursive: true, force: true })
  rmSync(join(out, '..'), { recursive: true, force: true })
})

describe('irsim export --base', () => {
  it('writes the changed boards and their old frames, compared with where the branch left the base', () => {
    write({
      'Home.html': board('home old <import name="Card"></import>'),
      'Card.html': board('card'),
      'Gone.html': board('gone'),
      'shared/pic.svg': '<svg>old</svg>',
      'canvas.json': canvas({ name: 'Home' }, { name: 'Card' }, { name: 'Gone' }),
    })
    const start = commit()
    git('checkout', '-qb', 'work')
    write({ 'Home.html': board('home new <import name="Card"></import>'), 'New.html': board('new'), 'shared/pic.svg': '<svg>new</svg>', 'canvas.json': canvas({ name: 'Home', height: 700 }, { name: 'Card' }, { name: 'New' }) })
    rmSync(join(repo, 'web/design/Gone.html'))
    commit()
    git('checkout', '-q', 'main')
    write({ 'Card.html': board('card changed on main later') })
    commit()
    git('checkout', '-q', 'work')

    const result = run('main')

    expect(result.status, result.stderr).toBe(0)
    const changes = JSON.parse(read('changes.json'))
    expect(changes.base).toEqual({ ref: 'main', commit: start })
    expect(changes.changed).toEqual([
      {
        changes: [{ kind: 'source' }, { kind: 'frame' }],
        before: { name: 'Home', title: 'Board', page: 'main', width: 800, height: 600, frame: 'base/b/?board=Home' },
        after: { name: 'Home', title: 'Board', page: 'main', width: 800, height: 700, frame: 'b/?board=Home' },
      },
    ])
    expect(names(changes.added)).toEqual(['New'])
    expect(names(changes.removed)).toEqual(['Gone'])
    expect(Object.keys(version('base/b').boards).sort()).toEqual(['Card', 'Gone', 'Home'])
    expect(oldSource('Home')).toContain('home old')
    expect(oldSource('Gone')).toContain('gone')
    expect(picture('base/b')).toContain('old')
    expect(picture('b')).toContain('new')
    const data = read(/<script src="(site\/\w+\.js)"/.exec(read('index.html'))?.[1] ?? '')
    expect(read(/"changes":"([^"]+)"/.exec(data)?.[1] ?? '')).toBe(read('changes.json'))
    expect(git('status', '--porcelain')).toBe('')
  })

  it('lists the boards nobody edited under the file that changed them, and stores no copy of their source', () => {
    write({
      'Home.html': board('home <import name="Card"></import>'),
      'Card.html': board('card'),
      'Plain.html': board('plain'),
      'shared/a.css': 'a{color:red}',
      'canvas.json': canvas({ name: 'Home' }, { name: 'Card' }, { name: 'Plain' }),
    })
    commit()
    write({ 'Card.html': board('card 2'), 'shared/a.css': 'a{color:blue}' })

    const result = run('HEAD')
    expect(result.status, result.stderr).toBe(0)
    const changes = JSON.parse(read('changes.json'))
    expect(changes.changed.map(({ after }: { after: { name: string } }) => after.name)).toEqual(['Card'])
    expect(changes.reached).toEqual({
      count: 2,
      files: [
        { causes: [{ kind: 'shared', path: 'shared/a.css' }], boards: ['Home', 'Plain'] },
        { causes: [{ kind: 'import', name: 'Card' }], boards: ['Home'] },
      ],
    })
    const old = version('base/b')
    const current = version('b')
    expect(Object.keys(old.boards).sort()).toEqual(['Card', 'Home', 'Plain'])
    expect(old.boards.Plain).toEqual(current.boards.Plain)
    expect(old.boards.Home).toEqual(current.boards.Home)
    expect(oldSource('Card')).toBe(board('card'))
    expect(read(join('store', old.css))).toContain('red')
    expect(read(join('store', current.css))).toContain('blue')
  })

  it('counts a shared image as an edit of the board that names it, and not of the boards that import that board', () => {
    write({
      'Home.html': board('home <import name="Card"></import>'),
      'Card.html': board('<img src="shared/logo.svg">'),
      'Dark.html': board('<img src="shared/dark-logo.svg">'),
      'shared/logo.svg': '<svg>old</svg>',
      'shared/dark-logo.svg': '<svg>dark</svg>',
      'canvas.json': canvas({ name: 'Home' }, { name: 'Card' }, { name: 'Dark' }),
    })
    commit()
    write({ 'shared/logo.svg': '<svg>new</svg>' })

    run('HEAD')
    const changes = JSON.parse(read('changes.json'))
    expect(changes.changed.map(({ after }: { after: { name: string } }) => after.name)).toEqual(['Card'])
    expect(changes.changed[0].changes).toEqual([{ kind: 'shared', path: 'shared/logo.svg', own: true }])
    expect(changes.reached.files).toContainEqual({ causes: [{ kind: 'shared', path: 'shared/logo.svg' }], boards: expect.arrayContaining(['Home']) })
  })

  it('starts the review only in a site with a base, also in a folder that had one', () => {
    write({ 'Home.html': board('home') })
    commit()
    run('HEAD')
    const scripts = () => [...read('index.html').matchAll(/<script src="([^"]+)"/g)].map(([, path]) => read(path ?? ''))
    const [data, first, second] = scripts()
    expect(data).toContain('"review":true')
    expect(first).toContain('window.irsimReview = ')
    expect(second).toContain('window.irsimReview(')

    spawnSync('node', [LAUNCHER, 'export', '--design-dir', join(repo, 'web/design'), '--out', out], { encoding: 'utf8' })
    expect(scripts()).toHaveLength(2)
    expect(scripts()[0]).not.toContain('"review"')
    expect(existsSync(join(out, 'changes.json'))).toBe(false)
  })

  it('says there is no baseline when the base has no design folder', () => {
    writeFileSync(join(repo, 'README.md'), 'x')
    commit()
    write({ 'Home.html': board('home'), 'canvas.json': canvas({ name: 'Home' }) })
    expect(run('HEAD').status).toBe(0)
    expect(JSON.parse(read('changes.json')).status).toBe('no-baseline')
    expect(existsSync(join(out, 'base'))).toBe(false)
  })

  it('fails and names the fix when the base is not in a shallow clone', () => {
    write({ 'Home.html': board('home'), 'canvas.json': canvas({ name: 'Home' }) })
    const first = commit()
    write({ 'Home.html': board('home 2') })
    commit()
    const shallow = join(out, '..', 'shallow')
    git('clone', '-q', '--depth', '1', `file://${repo}`, shallow)
    const result = run(first, shallow)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('fetch-depth: 0')
  })

  it('writes no frame outside the site for a frame name that is a path', () => {
    write({ 'Home.html': board('home'), 'canvas.json': canvas({ name: '../../../escaped', board: 'Home' }) })
    commit()
    write({ 'canvas.json': canvas({ name: 'Home' }) })
    expect(run('HEAD').status).toBe(0)
    expect(existsSync(join(out, '..', 'escaped.html'))).toBe(false)
    expect(JSON.parse(read('changes.json')).removed).toEqual([])
  })

  it('leaves hidden files and links of shared/ out of the site', () => {
    write({ 'Home.html': board('home'), 'canvas.json': canvas({ name: 'Home' }), 'shared/a.css': 'a{}', 'shared/.secret': 'x' })
    commit()
    symlinkSync(join(repo, 'web/design/Home.html'), join(repo, 'web/design/shared/link.html'))
    expect(run('HEAD').status).toBe(0)
    expect(readdirSync(join(out, pagePath('b'), '../shared'))).toEqual(['a.css'])
  })
})
