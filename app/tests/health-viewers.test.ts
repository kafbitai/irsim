import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { GET as events } from '../src/app/api/events/route'
import { GET as health } from '../src/app/api/health/route'

let dir: string
const before = process.env.IRSIM_DESIGN_DIR

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'viewers-'))
  mkdirSync(join(dir, 'design'))
  writeFileSync(join(dir, 'design', 'canvas.json'), '{"pages":[]}')
  process.env.IRSIM_DESIGN_DIR = join(dir, 'design')
})

afterEach(() => {
  if (before === undefined) delete process.env.IRSIM_DESIGN_DIR
  else process.env.IRSIM_DESIGN_DIR = before
  rmSync(dir, { recursive: true, force: true })
})

it('counts an open tab and goes back to 0 when it closes', async () => {
  const viewers = async () => (await (await health()).json()).viewers
  const tab = new AbortController()
  await events(new Request('http://localhost/api/events', { signal: tab.signal }))
  expect(await viewers()).toBe(1)
  tab.abort()
  expect(await viewers()).toBe(0)
})
