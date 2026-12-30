import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bodyRoom } from '../src/lib/device-frame'

const { DELETE, POST } = await import('../src/app/api/canvas/devices/route')

const postDevice = (body: Record<string, unknown>) =>
  POST(
    new Request('http://localhost/api/canvas/devices', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )

const deleteDevice = (body: Record<string, unknown>) =>
  DELETE(
    new Request('http://localhost/api/canvas/devices', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )

describe('/api/canvas/devices', () => {
  let root: string
  const saved = process.env.IRSIM_DESIGN_DIR

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'canvas-devices-'))
    mkdirSync(join(root, 'design'))
    writeFileSync(join(root, 'design', 'Home.html'), '<x-dc>home</x-dc>')
    writeFileSync(join(root, 'design', 'Other.html'), '<x-dc>other</x-dc>')
    writeFileSync(
      join(root, 'design', 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [
          {
            id: 'main',
            title: 'Main',
            boards: [
              { name: 'Home', title: 'Home', x: 0, y: 0, width: 390, height: 844, device: 'phone' },
              {
                name: 'HomeDark',
                board: 'Home',
                props: { theme: 'dark' },
                title: 'Home dark',
                x: 600,
                y: 0,
                width: 390,
                height: 844,
                device: 'phone',
              },
              {
                name: 'Neighbor',
                board: 'Other',
                title: 'Neighbor',
                x: 520,
                y: 0,
                width: 390,
                height: 844,
                device: 'phone',
              },
            ],
          },
          {
            id: 'second',
            title: 'Second',
            boards: [
              {
                name: 'HomeLaptop',
                board: 'Home',
                title: 'Home laptop on page 2',
                x: 0,
                y: 0,
                width: 1440,
                height: 900,
                device: 'laptop',
              },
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

  it('avoids name collisions across all pages and accounts for bodyRoom and neighbors', async () => {
    const response = await postDevice({ page: 'main', board: 'Home', device: 'laptop' })
    expect(response.status).toBe(201)
    const data = (await response.json()) as {
      ok: boolean
      board: { name: string; x: number; width: number; height: number; device: string }
    }
    expect(data.board.name).toBe('HomeLaptop2')
    const laptopRoom = bodyRoom({ device: 'laptop', width: 1440, height: 900 })
    const newLeft = data.board.x - laptopRoom.left
    // Neighbor ends at 520 + 390 = 910, HomeDark ends at 600 + 390 = 990
    expect(newLeft).toBeGreaterThanOrEqual(990 + 80)
  })

  it('does not count a placed state frame with props as a sibling when deleting', async () => {
    const response = await deleteDevice({ page: 'main', board: 'Home' })
    expect(response.status).toBe(400)
    expect(((await response.json()) as { error: string }).error).toContain(
      'cannot remove the last device',
    )
  })

  it('allows deleting a sibling once a second matching device frame is added', async () => {
    const added = await postDevice({ page: 'main', board: 'Home', device: 'tablet' })
    expect(added.status).toBe(201)
    const created = ((await added.json()) as { board: { name: string } }).board

    const removed = await deleteDevice({ page: 'main', board: created.name })
    expect(removed.status).toBe(200)

    const canvas = JSON.parse(readFileSync(join(root, 'design', 'canvas.json'), 'utf8')) as {
      pages: { id: string; boards: { name: string }[] }[]
    }
    const mainNames = canvas.pages[0]!.boards.map((b) => b.name)
    expect(mainNames).toContain('Home')
    expect(mainNames).toContain('HomeDark')
    expect(mainNames).not.toContain(created.name)
  })
})
