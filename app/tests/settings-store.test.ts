import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GET, PATCH } from '../src/app/api/settings/route'
import { DEFAULT_SETTINGS, isQuestionMode, readSettings, updateSettings } from '../src/lib/settings-store'

describe('settings-store and /api/settings', () => {
  let dir = ''
  const previous = process.env.IRSIM_DATA_DIR

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'irsim-settings-'))
    process.env.IRSIM_DATA_DIR = dir
  })

  afterEach(async () => {
    if (previous === undefined) delete process.env.IRSIM_DATA_DIR
    else process.env.IRSIM_DATA_DIR = previous
    await rm(dir, { recursive: true, force: true })
  })

  it('defaults to auto mode when settings.json does not exist', async () => {
    expect(await readSettings()).toEqual(DEFAULT_SETTINGS)
    expect(await readSettings()).toEqual({ questionMode: 'auto' })
  })

  it('persists interview and auto modes', async () => {
    expect(await updateSettings({ questionMode: 'interview' })).toEqual({ questionMode: 'interview' })
    expect(await readSettings()).toEqual({ questionMode: 'interview' })
    expect(await updateSettings({ questionMode: 'auto' })).toEqual({ questionMode: 'auto' })
    expect(await readSettings()).toEqual({ questionMode: 'auto' })
  })

  it('falls back to auto on malformed settings.json', async () => {
    await writeFile(join(dir, 'settings.json'), '{not json')
    expect(await readSettings()).toEqual({ questionMode: 'auto' })
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ questionMode: 'other' }))
    expect(await readSettings()).toEqual({ questionMode: 'auto' })
  })

  it('validates question mode helper', () => {
    expect(isQuestionMode('auto')).toBe(true)
    expect(isQuestionMode('interview')).toBe(true)
    expect(isQuestionMode('manual')).toBe(false)
    expect(isQuestionMode(null)).toBe(false)
  })

  it('handles GET and PATCH /api/settings with validation and origin check', async () => {
    const getRes = await GET()
    expect(getRes.status).toBe(200)
    expect(await getRes.json()).toEqual({ questionMode: 'auto' })

    const forbidden = await PATCH(
      new Request('http://localhost:3000/api/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
        body: JSON.stringify({ questionMode: 'interview' }),
      }),
    )
    expect(forbidden.status).toBe(403)

    const invalid = await PATCH(
      new Request('http://localhost:3000/api/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ questionMode: 'bad' }),
      }),
    )
    expect(invalid.status).toBe(400)

    const ok = await PATCH(
      new Request('http://localhost:3000/api/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ questionMode: 'interview' }),
      }),
    )
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ questionMode: 'interview' })
  })
})
