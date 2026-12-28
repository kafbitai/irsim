import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GET } from '../src/app/api/rules/route'

let base = ''
let saved: string | undefined

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'irsim-rules-route-'))
  saved = process.env.IRSIM_DESIGN_DIR
  process.env.IRSIM_DESIGN_DIR = base
})

afterEach(() => {
  if (saved === undefined) delete process.env.IRSIM_DESIGN_DIR
  else process.env.IRSIM_DESIGN_DIR = saved
  rmSync(base, { recursive: true, force: true })
})

describe('GET /api/rules', () => {
  it('returns starter defaults when rules.json does not exist', async () => {
    const response = await GET()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = await response.json()
    expect(body.exists).toBe(false)
    expect(body.checks['board-raw-value'].level).toBe('warning')
    expect(body.checks['board-theme'].level).toBe('warning')
    expect(body.summary).toBe('Rules: 25 checks on, 0 off, 0 exceptions.')
  })

  it('merges checks overrides and exceptions from rules.json', async () => {
    writeFileSync(
      join(base, 'rules.json'),
      JSON.stringify({
        version: 1,
        checks: { 'board-raw-value': 'error', 'board-theme': 'off' },
        exceptions: [{ check: 'board-raw-value', board: 'A', reason: 'Sample' }],
      }),
    )
    const body = await (await GET()).json()
    expect(body.exists).toBe(true)
    expect(body.checks['board-raw-value'].level).toBe('error')
    expect(body.checks['board-theme'].level).toBe('off')
    expect(body.exceptions).toHaveLength(1)
    expect(body.summary).toBe('Rules: 24 checks on, 1 off, 1 exception.')
  })
})
