import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as boardCheck from '../src/lib/board-check'

const inspection = vi.fn()

vi.mock('../src/lib/board-check', () => ({
  ...boardCheck,
  withBrowser: async (use: (browser: unknown) => Promise<unknown>) => use({}),
  inspectBoard: inspection,
}))

const { GET } = await import('../src/app/api/boards/[board]/image/route')

const fetchImage = (board: string, query = '') =>
  GET(new Request(`http://x:1234/api/boards/${board}/image${query}`), { params: Promise.resolve({ board }) })

describe('GET /api/boards/[board]/image', () => {
  let root: string
  const saved = process.env.IRSIM_DESIGN_DIR
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47])

  beforeEach(() => {
    inspection.mockReset()
    inspection.mockResolvedValue({ problems: [], empty: false, layout: [], png })
    root = mkdtempSync(join(tmpdir(), 'board-image-'))
    mkdirSync(join(root, 'design'))
    writeFileSync(join(root, 'design', 'Leads.html'), '<x-dc>leads</x-dc>')
    writeFileSync(
      join(root, 'design', 'canvas.json'),
      JSON.stringify({
        pages: [
          {
            id: 'main',
            title: 'Main',
            boards: [
              { name: 'Leads', width: 640, height: 480 },
              { name: 'PanelAlt', board: 'Leads', props: { mode: 'alt' }, width: 390, height: 844 },
            ],
          },
        ],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    process.env.IRSIM_DESIGN_DIR = join(root, 'design')
  })

  afterEach(() => {
    if (saved === undefined) delete process.env.IRSIM_DESIGN_DIR
    else process.env.IRSIM_DESIGN_DIR = saved
    rmSync(root, { recursive: true, force: true })
  })

  it('returns the PNG of the board at the size it is placed at, uncached', async () => {
    const response = await fetchImage('Leads')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(png))
    expect(inspection.mock.calls[0]?.slice(1)).toEqual([
      'http://localhost:1234',
      { name: 'Leads', width: 640, height: 480 },
    ])
  })

  it('is 502 when the board renders no picture', async () => {
    inspection.mockResolvedValue({ problems: [], empty: false, layout: [], fatal: 'the board was not ready' })
    const response = await fetchImage('Leads')
    expect(response.status).toBe(502)
    expect(await response.text()).toBe('the board was not ready')
  })

  it('is 404 for a board that does not exist', async () => {
    expect((await fetchImage('Missing')).status).toBe(404)
  })

  it('returns the PNG of a frame that renders another board with fixed props', async () => {
    const response = await fetchImage('PanelAlt', '?mode=screen')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(inspection.mock.calls[0]?.slice(1)).toEqual([
      'http://localhost:1234',
      { name: 'PanelAlt', width: 390, height: 844 },
    ])
  })
})
