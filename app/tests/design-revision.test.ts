import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as EVENTS } from '../src/app/api/events/route'
import { GET as PAGES } from '../src/app/api/pages/route'
import { GET as PAGE } from '../src/app/api/pages/[pageId]/route'
import { openEventStream } from '../src/canvas/event-stream'
import { createCatchUp } from '../src/canvas/catch-up'

describe('the revision a new events connection sends', () => {
  let root: string
  let design: string
  const saved = process.env.IRSIM_DESIGN_DIR

  const canvas = (x: number) =>
    JSON.stringify({ version: 1, pages: [{ id: 'p', title: 'P', boards: [{ name: 'A', title: 'A', x, y: 0, width: 400, height: 300 }] }], overrides: { colors: {}, radius: {}, type: {} }, bindings: {} })
  const connect = async (): Promise<string> => {
    const stop = new AbortController()
    const response = await EVENTS(new Request('http://x/', { signal: stop.signal }))
    const reader = response.body!.getReader()
    let text = ''
    for (;;) {
      const { value, done } = await reader.read()
      text += new TextDecoder().decode(value)
      const revision = /event: revision\ndata: (.*)\n\n/.exec(text)?.[1]
      if (revision) {
        stop.abort()
        return (JSON.parse(revision) as { revision: string }).revision
      }
      if (done) throw new Error('no revision was sent')
    }
  }
  const page = async () =>
    (await PAGE(new Request('http://x/'), { params: Promise.resolve({ pageId: 'p' }) })).headers.get('x-irsim-revision')

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'design-revision-'))
    design = join(root, 'design')
    mkdirSync(join(design, 'shared'), { recursive: true })
    writeFileSync(join(design, 'A.html'), '<board>a</board>')
    writeFileSync(join(design, 'shared', 'a.css'), 'a{}')
    writeFileSync(join(design, 'canvas.json'), canvas(0))
    process.env.IRSIM_DESIGN_DIR = design
  })
  afterEach(() => {
    if (saved === undefined) delete process.env.IRSIM_DESIGN_DIR
    else process.env.IRSIM_DESIGN_DIR = saved
    rmSync(root, { recursive: true, force: true })
  })

  it('is the one of the page data while no file changes', async () => {
    const loaded = await page()
    expect(loaded).toBeTruthy()
    expect(await connect()).toBe(loaded!)
    expect((await PAGES()).headers.get('x-irsim-revision')).toBe(loaded)
  })

  const edits: [string, () => void][] = [
    ['canvas.json', () => writeFileSync(join(design, 'canvas.json'), canvas(900))],
    ['a board', () => writeFileSync(join(design, 'A.html'), '<board>b2</board>')],
    ['a new board', () => writeFileSync(join(design, 'B.html'), '<board>b</board>')],
    ['a shared file', () => writeFileSync(join(design, 'shared', 'a.css'), 'a{color:red}')],
    ['canvas.json by a rename', () => {
      writeFileSync(join(root, 'next'), canvas(1))
      renameSync(join(root, 'next'), join(design, 'canvas.json'))
    }],
  ]
  for (const [name, edit] of edits) {
    it(`differs from the page data after an edit of ${name}`, async () => {
      const loaded = await page()
      edit()
      expect(await connect()).not.toBe(loaded!)
      expect(await page()).toBe(await connect())
    })
  }
})

describe('createCatchUp', () => {
  it('fetches again only when the connection has another revision', () => {
    const refetch = vi.fn()
    const gate = createCatchUp(refetch)
    gate.loaded('1')
    expect(gate.connected('1')).toBe(false)
    expect(refetch).toHaveBeenCalledTimes(0)
    expect(gate.connected('2')).toBe(true)
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('waits for the first load when the connection opens before it', () => {
    const refetch = vi.fn()
    const gate = createCatchUp(refetch)
    expect(gate.connected('2')).toBe(false)
    gate.loaded('1')
    expect(refetch).toHaveBeenCalledTimes(1)
    gate.loaded('2')
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('fetches again after a load that failed', () => {
    const refetch = vi.fn()
    const gate = createCatchUp(refetch)
    gate.loaded(null)
    expect(gate.connected('1')).toBe(true)
    expect(refetch).toHaveBeenCalledTimes(1)
  })
})

describe('openEventStream', () => {
  class Source extends EventTarget {
    static all: Source[] = []
    readyState = 0
    constructor() {
      super()
      Source.all.push(this)
    }
    close() {
      this.readyState = 2
    }
  }
  beforeEach(() => {
    vi.useFakeTimers()
    Source.all = []
    vi.stubGlobal('EventSource', Source)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const pass = (ms: number) => vi.advanceTimersByTime(ms)

  it('stays connected while the server sends pings', () => {
    const stop = openEventStream(() => {})
    for (let i = 0; i < 20; i += 1) {
      pass(15_000)
      Source.all[0]!.dispatchEvent(new Event('ping'))
    }
    expect(Source.all).toHaveLength(1)
    stop()
    pass(120_000)
    expect(Source.all).toHaveLength(1)
  })

  it('connects again, with the listeners, when the browser gave up or the server went silent', () => {
    const attach = vi.fn()
    const stop = openEventStream(attach)
    Source.all[0]!.readyState = 2
    pass(6000)
    expect(Source.all).toHaveLength(2)
    pass(60_000)
    expect(Source.all.length).toBeGreaterThan(2)
    expect(Source.all.at(-2)!.readyState).toBe(2)
    expect(attach).toHaveBeenCalledTimes(Source.all.length)
    stop()
  })
})
