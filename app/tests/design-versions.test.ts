import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GET as CHANGES } from '../src/app/api/changes/route'
import { GET as FRAME } from '../src/app/b/at/[commit]/[...path]/route'
import type { Changes } from '../src/lib/changes-types'
import { branchBase } from '../src/lib/design-versions'

const board = (text: string) =>
  `<!doctype html><html><head><meta charset="utf-8"></head><body><board>${text}</board></body></html>`

describe('boards against the commit where the branch left main', () => {
  const saved = process.env.IRSIM_DESIGN_DIR
  let root = ''
  let design = ''

  const git = (...args: string[]): string =>
    execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' }).trim()
  const write = (path: string, text: string) => writeFileSync(join(design, path), text)
  const list = (names: string[], height = 300) =>
    write('canvas.json', JSON.stringify({
      version: 1,
      pages: [{ id: 'p', title: 'P', boards: names.map((name) => ({ name, title: name, x: 0, y: 0, width: 400, height })) }],
    }))
  const commit = () => {
    git('add', '-A')
    git('commit', '-qm', 'x')
    return git('rev-parse', 'HEAD')
  }
  const changes = async (): Promise<Changes> => (await CHANGES(new Request('http://x/api/changes?page=p'))).json() as Promise<Changes>
  const old = (at: string, ...path: string[]) =>
    FRAME(new Request('http://x/'), { params: Promise.resolve({ commit: at, path }) })

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'design-versions-'))
    design = join(root, 'ui', 'design')
    mkdirSync(join(design, 'shared'), { recursive: true })
    process.env.IRSIM_DESIGN_DIR = design
    git('init', '-qb', 'main')
    write('Home.html', board('<import name="Part"></import>'))
    write('Part.html', board('old part'))
    write('Gone.html', board('gone'))
    write('shared/a.css', '.old{}')
    list(['Home', 'Part', 'Gone'])
  })

  afterEach(() => {
    if (saved === undefined) delete process.env.IRSIM_DESIGN_DIR
    else process.env.IRSIM_DESIGN_DIR = saved
    rmSync(root, { recursive: true, force: true })
  })

  it('renders an old board with the import and the shared file of the same commit', async () => {
    const first = commit()
    write('Part.html', board('new part'))
    write('shared/a.css', '.new{}')
    const html = await (await old(first, 'Home')).text()
    expect(html).toContain('old part')
    expect(html).toContain('.old{}')
    expect(html).not.toContain('new part')
    expect(await (await old(first, 'shared', 'a.css')).text()).toBe('.old{}')
  })

  it('serves nothing outside the boards and the shared folder, and no unknown commit', async () => {
    writeFileSync(join(root, 'secret.txt'), 'secret')
    write('notes.txt', 'secret')
    const first = commit()
    for (const path of [['shared', '..', '..', '..', 'secret.txt'], ['shared', '%2e%2e', 'notes.txt'], ['notes.txt'], ['canvas.json']]) {
      expect((await old(first, ...path)).status).toBe(400)
    }
    expect((await old('0'.repeat(40), 'Home')).status).toBe(404)
    expect((await old('main', 'Home')).status).toBe(404)
    expect((await old('--output=x', 'Home')).status).toBe(404)
  })

  it('counts from where the branch left main, not from the tip of main or the last commit', async () => {
    const start = commit()
    git('checkout', '-qb', 'work')
    write('Part.html', board('branch part'))
    commit()
    git('checkout', '-q', 'main')
    write('Gone.html', board('changed on main'))
    commit()
    git('checkout', '-q', 'work')
    rmSync(join(design, 'Gone.html'))
    write('New.html', board('new'))
    list(['Home', 'Part', 'New'], 500)

    expect(await branchBase()).toEqual({ commit: start, label: 'main' })
    const { boards, base } = await changes()
    expect(base).toEqual({ label: 'main', detail: start.slice(0, 7) })
    expect(boards.map(({ name, status }) => `${name} ${status}`).sort()).toEqual([
      'Gone removed', 'Home changed', 'New new', 'Part changed',
    ])
    const part = boards.find(({ name }) => name === 'Part')
    expect(part?.before).toMatchObject({ src: `/b/at/${start}/Part`, height: 300 })
    expect(part?.after?.height).toBe(500)
  })

  it('takes the later starting point when the local main is behind the remote one', async () => {
    commit()
    git('checkout', '-qb', 'work')
    write('Part.html', board('already on the remote'))
    const later = commit()
    git('update-ref', 'refs/remotes/origin/main', later)
    write('Part.html', board('mine'))
    commit()
    expect(await branchBase()).toEqual({ commit: later, label: 'main' })
  })

  it('compares with the last commit on main itself', async () => {
    commit()
    write('Part.html', board('second'))
    const second = commit()
    expect((await changes()).boards).toEqual([])
    write('Part.html', board('not committed'))
    expect((await changes()).base?.detail).toBe(second.slice(0, 7))
    expect((await changes()).boards.map(({ name }) => name).sort()).toEqual(['Home', 'Part'])
  })

  it('has nothing to compare with before the first commit', async () => {
    expect(await changes()).toMatchObject({ base: null, boards: [] })
  })

  it('leaves the index and the files of the repository alone', async () => {
    commit()
    git('checkout', '-qb', 'work')
    write('Part.html', board('staged'))
    git('add', '-A')
    write('Part.html', board('not staged'))
    const before = git('status', '--porcelain=v2')
    await changes()
    expect(git('status', '--porcelain=v2')).toBe(before)
  })
})
