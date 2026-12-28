import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GET } from '../src/app/api/boards/[board]/source/route'

const fetchSource = (board: string) =>
  GET(new Request(`http://x/api/boards/${board}/source`), { params: Promise.resolve({ board }) })

describe('GET /api/boards/[board]/source', () => {
  let root: string
  const saved = process.env.IRSIM_DESIGN_DIR

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'board-source-'))
    mkdirSync(join(root, 'design'))
    writeFileSync(join(root, 'design', 'Leads.html'), '<x-dc><h1>Leads</h1></x-dc>')
    writeFileSync(join(root, 'design', 'Legacy.dc.html'), '<x-dc>legacy</x-dc>')
    writeFileSync(join(root, 'design', 'Notes.html'), '<p>not a board</p>')
    writeFileSync(
      join(root, 'design', 'canvas.json'),
      JSON.stringify({
        pages: [
          {
            id: 'main',
            title: 'Main',
            boards: [
              { name: 'PanelAlt', board: 'Leads', props: { mode: 'alt' }, width: 390, height: 844 },
            ],
          },
        ],
      }),
    )
    process.env.IRSIM_DESIGN_DIR = join(root, 'design')
  })

  afterEach(() => {
    if (saved === undefined) delete process.env.IRSIM_DESIGN_DIR
    else process.env.IRSIM_DESIGN_DIR = saved
    rmSync(root, { recursive: true, force: true })
  })

  it('returns the source of the board file, with either suffix in the URL', async () => {
    const plain = await fetchSource('Leads')
    expect(plain.status).toBe(200)
    expect(plain.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(await plain.text()).toBe('<x-dc><h1>Leads</h1></x-dc>')
    expect(await (await fetchSource('Leads.html')).text()).toBe('<x-dc><h1>Leads</h1></x-dc>')
    expect(await (await fetchSource('Legacy.dc.html')).text()).toBe('<x-dc>legacy</x-dc>')
  })

  it('is 404 for a file that is not a board, with no-store', async () => {
    const response = await fetchSource('Notes')
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('is 400 for a name that cannot be a board', async () => {
    const response = await fetchSource('..%2Fsecret')
    expect(response.status).toBe(400)
  })

  it('returns the source of the base board for a frame with fixed props', async () => {
    const response = await fetchSource('PanelAlt')
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('<x-dc><h1>Leads</h1></x-dc>')
  })
})
