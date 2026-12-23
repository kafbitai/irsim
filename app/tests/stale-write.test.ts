import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { POST as arrange } from '../src/app/api/canvas/arrange/route'
import { POST as takeBack } from '../src/app/api/canvas/kept/route'
import { PATCH, POST } from '../src/app/api/canvas/route'
import { startCanvasSync, syncCanvas } from '../src/lib/canvas-sync'
import { type CanvasEvent, subscribe } from '../src/lib/events'

type Board = { name: string; x: number; y: number; width: number; height: number; section?: string; placed?: string }
type Canvas = { version: number; pages: { id: string; title: string; sections: Record<string, unknown>[]; boards: Board[] }[] }

const IRSIM = join(import.meta.dirname, '../../bin/irsim')

describe('an outside write of canvas.json after a drag', () => {
  let root: string
  let file: string
  const saved = { data: process.env.IRSIM_DATA_DIR, design: process.env.IRSIM_DESIGN_DIR }

  const read = (): Canvas => JSON.parse(readFileSync(file, 'utf8'))
  const board = (name: string, canvas = read()) => canvas.pages[0]!.boards.find((entry) => entry.name === name)!
  const save = (canvas: Canvas) => writeFileSync(file, `${JSON.stringify(canvas, null, 2)}\n`)
  const patch = async (body: object) => {
    const response = await PATCH(new Request('http://x/', { method: 'PATCH', body: JSON.stringify({ page: 'p', ...body }) }))
    expect(response.status).toBe(200)
  }
  const drag = (name: string, x: number, y: number) => patch({ boards: [{ name, x, y }] })
  const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t.t', ...args])
  const irsim = (...args: string[]) =>
    execFileSync('node', [IRSIM, ...args, '--design-dir', join(root, 'design')], { cwd: root, env: process.env })
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'stale-write-'))
    mkdirSync(join(root, 'design'))
    mkdirSync(join(root, '.irsim'))
    file = join(root, 'design', 'canvas.json')
    process.env.IRSIM_DATA_DIR = join(root, '.irsim')
    process.env.IRSIM_DESIGN_DIR = join(root, 'design')
    for (const name of ['A', 'B', 'C']) {
      writeFileSync(
        join(root, 'design', `${name}.html`),
        `<title>${name}</title><board></board><script type="text/x-board" data-props='{"$preview":{"width":400,"height":300}}'></script>`,
      )
    }
    const at = (name: string, x: number): Board => ({ name, title: name, x, y: 0, width: 400, height: 300, section: 's' }) as Board
    save({
      version: 1,
      pages: [{ id: 'p', title: 'P', sections: [{ id: 's', title: 'S', layout: { mode: 'row', gap: 100 } }, { id: 't', title: 'T' }], boards: [at('A', 0), at('B', 500), at('C', 1000)] }],
      overrides: { colors: {}, radius: {}, type: {} },
      bindings: {},
    } as Canvas)
    Object.assign(globalThis, { __irsimCanvasSnapshot: null, __irsimPersonEdits: null })
    startCanvasSync()
    await syncCanvas()
  })

  afterEach(() => {
    for (const [key, value] of [['IRSIM_DATA_DIR', saved.data], ['IRSIM_DESIGN_DIR', saved.design]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(root, { recursive: true, force: true })
  })

  it('keeps the drag and the change of a writer that read the file before the drag', async () => {
    const copy = read()
    await drag('A', 40, 2000)
    copy.pages[0]!.boards.find((entry) => entry.name === 'C')!.x = 3000
    copy.pages[0]!.title = 'Renamed'
    save(copy)
    await syncCanvas()
    expect(board('A')).toMatchObject({ x: 40, y: 2000, placed: 'hand' })
    expect(board('C').x).toBe(3000)
    expect(read().pages[0]!.title).toBe('Renamed')
  })

  it('keeps the last of several drags, whichever of them the writer had read', async () => {
    const first = read()
    await drag('A', 40, 2000)
    const second = read()
    await drag('A', 80, 4000)
    for (const copy of [first, second, first]) {
      save(copy)
      await syncCanvas()
      expect(board('A')).toMatchObject({ x: 80, y: 4000 })
    }
  })

  it('keeps the drag when the next drag meets the stale copy before the watcher does', async () => {
    const copy = read()
    await drag('A', 40, 2000)
    save(copy)
    await drag('B', 500, 5000)
    expect(board('A')).toMatchObject({ x: 40, y: 2000 })
    expect(board('B')).toMatchObject({ x: 500, y: 5000 })
  })

  it('keeps a resize, a new section membership and the cleared section layout', async () => {
    const copy = read()
    await patch({ boards: [{ name: 'A', x: 40, y: 2000, width: 640, height: 480, section: 't' }], sections: { set: [{ id: 's', title: 'S', layout: null }] } })
    save(copy)
    await syncCanvas()
    expect(board('A')).toMatchObject({ x: 40, y: 2000, width: 640, height: 480, section: 't' })
    expect(read().pages[0]!.sections[0]!.layout).toBeUndefined()
  })

  it('keeps a drag when a later drag was undone, which puts a board where the writer has it', async () => {
    const copy = read()
    await drag('A', 40, 2000)
    await drag('B', 500, 5000)
    await drag('B', 500, 0)
    save(copy)
    await syncCanvas()
    expect(board('A')).toMatchObject({ x: 40, y: 2000 })
  })

  it('keeps the drag when the stale copy is sent through the API', async () => {
    const copy = read()
    await drag('A', 40, 2000)
    await POST(new Request('http://x/', { method: 'POST', body: JSON.stringify(copy) }))
    expect(board('A')).toMatchObject({ x: 40, y: 2000 })
  })

  it('keeps the drag on disk when an arrange that moves nothing meets the stale copy', async () => {
    await patch({ boards: [{ name: 'C', section: 't' }] })
    const copy = read()
    await drag('C', 5000, 5000)
    save(copy)
    const response = await arrange(new Request('http://x/', { method: 'POST', body: JSON.stringify({ page: 'p', section: 's' }) }))
    expect(await response.json()).toMatchObject({ moves: [] })
    expect(board('C')).toMatchObject({ x: 5000, y: 5000 })
  })

  it('takes a move by a writer that read the drag, also back to where the board was', async () => {
    await drag('A', 40, 2000)
    for (const [x, y] of [[0, 6000], [0, 0]] as const) {
      const copy = read()
      Object.assign(copy.pages[0]!.boards[0]!, { x, y })
      save(copy)
      await syncCanvas()
      expect(board('A')).toMatchObject({ x, y })
    }
  })

  it('takes a move to a new position by a writer that had not read the drag', async () => {
    const copy = read()
    await drag('A', 40, 2000)
    Object.assign(copy.pages[0]!.boards[0]!, { x: 0, y: 7000 })
    save(copy)
    await syncCanvas()
    expect(board('A')).toMatchObject({ x: 0, y: 7000 })
  })

  it('takes irsim arrange, which puts the board where it was and clears its mark', async () => {
    irsim('arrange', '--page', 'p')
    await syncCanvas()
    const before = board('A')
    await drag('A', before.x, before.y + 900)
    irsim('arrange', '--page', 'p')
    await syncCanvas()
    expect(board('A')).toEqual(before)
  })

  it('keeps a drag made after irsim arrange when the output of that command is written back', async () => {
    await drag('A', 40, 2000)
    irsim('arrange', '--page', 'p')
    await syncCanvas()
    const copy = read()
    await drag('A', 80, 4000)
    save(copy)
    await syncCanvas()
    expect(board('A')).toMatchObject({ x: 80, y: 4000 })
  })

  it('keeps the drag when irsim build runs on the stale copy', async () => {
    const copy = read()
    await drag('A', 40, 2000)
    save(copy)
    irsim('build')
    await syncCanvas()
    expect(board('A')).toMatchObject({ x: 40, y: 2000 })
  })

  describe('the message about it', () => {
    let events: CanvasEvent[]
    let stop: () => void
    const kept = () => events.flatMap((event) => (event.event === 'kept' ? [event.data] : []))
    const released = () => events.flatMap((event) => (event.event === 'released' ? event.data.boards : []))
    const write = async (canvas: Canvas) => {
      save(canvas)
      await syncCanvas()
    }
    const back = async (...boards: string[]) => {
      const response = await takeBack(new Request('http://x/', { method: 'POST', body: JSON.stringify({ page: 'p', boards }) }))
      expect(response.status).toBe(200)
      return response.json()
    }

    beforeEach(() => {
      events = []
      stop = subscribe((event) => events.push(event))
    })
    afterEach(() => stop())

    it('names the boards kept in place and in size, once for each write', async () => {
      const copy = read()
      await drag('A', 40, 2000)
      await patch({ boards: [{ name: 'B', width: 640 }] })
      await write(copy)
      await write(copy)
      expect(kept()).toHaveLength(2)
      expect(kept()[0]).toMatchObject({ page: 'p', boards: [{ name: 'A', place: true, size: false, arranged: false }, { name: 'B', place: false, size: true }] })
      expect(kept()[1]).toEqual(kept()[0]!)
    })

    it('gives a board another edit after a person moves it again', async () => {
      const copy = read()
      await drag('A', 40, 2000)
      await write(copy)
      await drag('A', 80, 4000)
      expect(released()).toEqual(['A'])
      await write(copy)
      expect(kept()[1]!.boards[0]!.edit).not.toBe(kept()[0]!.boards[0]!.edit)
    })

    it('leaves out a board that the edit which met the stale copy moved', async () => {
      const copy = read()
      await drag('A', 40, 2000)
      await drag('B', 500, 5000)
      save(copy)
      await drag('A', 80, 4000)
      expect(kept().map(({ boards }) => boards.map(({ name }) => name))).toEqual([['B']])
    })

    it('says that an arrange was kept, and puts its boards and the section area back', async () => {
      await patch({ sections: { set: [{ id: 's', title: 'S', x: -50, y: -50, width: 3000, height: 900 }] } })
      await drag('B', 500, 5000)
      const copy = read()
      await arrange(new Request('http://x/', { method: 'POST', body: JSON.stringify({ page: 'p', section: null }) }))
      const arranged = read()
      await write(copy)
      expect(read()).toEqual(arranged)
      const names = kept()[0]!.boards.map((entry) => entry.name)
      expect(kept()[0]!.boards.every((entry) => entry.arranged)).toBe(true)
      await back(...names)
      expect(read()).toEqual(copy)
    })

    it('takes the place back as one edit, and then takes the same write', async () => {
      const copy = read()
      copy.pages[0]!.boards[0]!.x = 0.5
      await write(copy)
      await drag('A', 40, 2000)
      await write(copy)
      expect(await back('A')).toMatchObject({ before: { boards: [{ name: 'A', x: 40, y: 2000, placed: 'hand' }] }, after: { boards: [{ name: 'A', x: 0.5, y: 0 }] } })
      expect(read()).toEqual(copy)
      events = []
      await write({ ...copy, pages: [{ ...copy.pages[0]!, title: 'Renamed' }] })
      expect(kept()).toEqual([])
      expect(board('A')).toEqual(copy.pages[0]!.boards[0]!)
    })

    it('takes back a size under the smallest one of a resize', async () => {
      const copy = read()
      copy.pages[0]!.boards[0]!.height = 44
      await write(copy)
      await patch({ boards: [{ name: 'A', height: 300 }] })
      await write(copy)
      await back('A')
      expect(board('A').height).toBe(44)
    })

    it('changes nothing for a board that was moved or deleted since, and says which', async () => {
      const copy = read()
      await drag('A', 40, 2000)
      await drag('B', 500, 5000)
      await drag('C', 1000, 5000)
      await write(copy)
      await drag('A', 80, 4000)
      const without = read()
      without.pages[0]!.boards = without.pages[0]!.boards.filter((entry) => entry.name !== 'B')
      await write(without)
      expect(released()).toEqual(['A', 'B'])
      expect(await back('A', 'B', 'C')).toMatchObject({ gone: ['B'], moved: ['A'], after: { boards: [{ name: 'C' }] } })
      expect(board('A')).toMatchObject({ x: 80, y: 4000 })
      expect(await back('C')).toMatchObject({ moved: ['C'], after: { boards: [] } })
    })
  })

  describe('in a git repository', () => {
    beforeEach(() => {
      writeFileSync(join(root, '.gitignore'), '.irsim\n')
      git('init', '-q')
      git('add', '.')
      git('commit', '-qm', 'one')
    })

    const restores: [string, string[][]][] = [
      ['restore', [['restore', 'design/canvas.json']]],
      ['checkout of the file', [['checkout', '-q', 'HEAD', '--', 'design/canvas.json']]],
      ['stash', [['stash', '-q']]],
      ['reset', [['reset', '-q', '--hard']]],
    ]
    for (const [name, commands] of restores) {
      it(`takes a git ${name}`, async () => {
        const committed = read()
        await drag('A', 40, 2000)
        for (const command of commands) git(...command)
        await syncCanvas()
        expect(read()).toEqual(committed)
      })
    }

    it('takes a checkout of another branch, and of an older version of the file', async () => {
      const committed = read()
      const other = read()
      other.pages[0]!.title = 'Older'
      save(other)
      git('commit', '-qam', 'two')
      git('checkout', '-q', '--detach', 'HEAD~1')
      await syncCanvas()
      await drag('A', 40, 2000)
      git('checkout', '-q', '-f', '-')
      await syncCanvas()
      expect(read()).toEqual(other)
      await drag('A', 40, 2000)
      git('restore', '--source=HEAD~1', 'design/canvas.json')
      await syncCanvas()
      expect(read()).toEqual(committed)
    })

    it('keeps the drag when a stale copy equals the commit, and when it is committed at once', async () => {
      const copy = read()
      await drag('A', 40, 2000)
      save(copy)
      await syncCanvas()
      expect(board('A')).toMatchObject({ x: 40, y: 2000 })
      copy.pages[0]!.title = 'Renamed'
      save(copy)
      git('commit', '-qam', 'stale')
      await syncCanvas()
      expect(board('A')).toMatchObject({ x: 40, y: 2000 })
      expect(read().pages[0]!.title).toBe('Renamed')
    })
  })
})
