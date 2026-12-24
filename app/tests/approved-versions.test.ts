import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GET as CHANGES } from '../src/app/api/changes/route'
import { GET as FRAME } from '../src/app/b/at/[commit]/[...path]/route'
import { keepApproved } from '../src/lib/approved-versions'
import type { ApprovalChanges } from '../src/lib/changes-types'
import { closureOf } from '../src/lib/closure'
import { recordApprovals } from '../src/lib/comments-store'
import { heatSideOf } from '../src/lib/heat-render'

const board = (text: string) =>
  `<!doctype html><html><head><meta charset="utf-8"></head><body><board>${text}</board></body></html>`

describe('boards against their last approval', () => {
  const saved = { data: process.env.IRSIM_DATA_DIR, design: process.env.IRSIM_DESIGN_DIR }
  let root = ''
  let edits = 0

  /** A new time each, so the closure cache sees the edit. */
  const write = (path: string, text: string) => {
    const file = join(root, 'design', path)
    writeFileSync(file, text)
    const time = new Date(Date.now() + 5000 * ++edits)
    utimesSync(file, time, time)
  }
  const list = (height = 300) =>
    write('canvas.json', JSON.stringify({
      version: 1,
      pages: [{ id: 'p', title: 'P', boards: ['Home', 'Part'].map((name) => ({ name, title: name, x: 0, y: 0, width: 400, height })) }],
    }))
  const approve = (...boards: string[]) => recordApprovals({ page: 'p', boards })
  const changes = async (): Promise<ApprovalChanges> =>
    (await CHANGES(new Request('http://x/api/changes?page=p&with=approval'))).json() as Promise<ApprovalChanges>
  const names = (boards: { name: string }[] | undefined) => boards?.map(({ name }) => name)
  const open = (src: string, ...rest: string[]) => {
    const [, , , commit = '', ...path] = src.split('/')
    return FRAME(new Request('http://x/'), { params: Promise.resolve({ commit, path: rest.length > 0 ? rest : path }) })
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'approved-'))
    mkdirSync(join(root, 'design', 'shared'), { recursive: true })
    process.env.IRSIM_DESIGN_DIR = join(root, 'design')
    process.env.IRSIM_DATA_DIR = join(root, 'data')
    write('Home.html', board('<import name="Part"></import>'))
    write('Part.html', board('approved part'))
    write('shared/a.css', '.approved{}')
    list()
  })

  afterEach(() => {
    for (const [key, value] of [['IRSIM_DATA_DIR', saved.data], ['IRSIM_DESIGN_DIR', saved.design]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(root, { recursive: true, force: true })
  })

  it('renders the approved version with the import and the shared file of that time', async () => {
    await approve('Home')
    write('Part.html', board('new part'))
    write('shared/a.css', '.new{}')
    const { boards, without } = await changes()
    expect(names(boards)).toEqual(['Home'])
    expect(names(without)).toEqual(['Part'])
    expect(boards[0]?.changes).toEqual([{ kind: 'import', name: 'Part' }, { kind: 'shared', path: 'shared/a.css' }])
    const src = boards[0]?.before?.src ?? ''
    const html = await (await open(src)).text()
    expect(html).toContain('approved part')
    expect(html).toContain('.approved{}')
    expect(await (await open(src, 'shared', 'a.css')).text()).toBe('.approved{}')
    expect(heatSideOf(src, 400, 300)).not.toBeNull()
  })

  it('shows a board as changed when only its frame was resized', async () => {
    await approve('Home')
    expect(names((await changes()).unchanged)).toEqual(['Home'])
    list(360)
    expect((await changes()).boards.map(({ before, after }) => [before?.height, after?.height])).toEqual([[300, 360]])
  })

  it('keeps only the contents that the last approvals need', async () => {
    await approve('Home', 'Part')
    const files = () => readdirSync(join(root, 'data', 'approved', 'files')).length
    const first = files()
    write('Part.html', board('second'))
    await approve('Home', 'Part')
    expect(files()).toBe(first)
    expect((await changes()).boards).toEqual([])
  })

  it('does not keep a version that is not the approved one', async () => {
    const { content } = await closureOf('Home')
    write('Home.html', board('edited meanwhile'))
    await keepApproved([{ board: 'Home', hash: content, at: '2026-12-20T00:00:00.000Z' }])
    expect(names((await changes()).without)).toEqual(['Home', 'Part'])
  })

  it('does not read outside the kept versions', async () => {
    for (const ref of ['approval-Home', 'approval-..-aaaaaaaaaaaa', 'approval-Home-aaaaaaaaaaaa']) {
      expect((await open(`/b/at/${ref}/Home`)).status).toBe(404)
    }
  })
})
