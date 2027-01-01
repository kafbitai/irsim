import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DELETE, GET, PATCH, POST } from '../src/app/api/rules/route'

const IRSIM_BIN = resolve(import.meta.dirname, '../../bin/irsim')
const ORIGIN = 'http://localhost:3000'

const jsonReq = (method: string, body?: unknown, path = '/api/rules', origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      origin,
      host: 'localhost:3000',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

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
    expect(body.summary).toBe('Rules: 37 checks on, 0 off, 0 exceptions.')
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
    expect(body.summary).toBe('Rules: 36 checks on, 1 off, 1 exception.')
  })
})

describe('PATCH /api/rules', () => {
  it('updates check level, preserves exceptions/agent rules/unknown keys, and matches irsim rules', async () => {
    writeFileSync(
      join(base, 'rules.json'),
      JSON.stringify({
        version: 1,
        customFlag: 'keep-me',
        rules: [
          {
            id: 'reuse-repeated-elements',
            title: 'Reuse repeated elements',
            category: 'Components',
            severity: 'warning',
            enforcement: 'agent-only',
            enabled: true,
            description: 'Keep agent rule.',
          },
          {
            id: 'use-design-tokens-only',
            title: 'Use design tokens only',
            category: 'Tokens',
            severity: 'error',
            enforcement: 'auto-lint',
            enabled: true,
            description: 'Use tokens.',
            lintCode: 'board-raw-value',
          },
        ],
        checks: {},
        exceptions: [{ check: 'text-contrast', board: 'Home', match: 'Home:12', reason: 'Baseline' }],
      }),
    )

    const res = await PATCH(jsonReq('PATCH', { check: 'text-contrast', level: 'error' }))
    expect(res.status).toBe(200)
    const updated = await res.json()
    expect(updated.checks['text-contrast'].level).toBe('error')
    expect(updated.exceptions).toHaveLength(1)
    expect(updated.rules).toHaveLength(2)

    const raw = JSON.parse(readFileSync(join(base, 'rules.json'), 'utf8'))
    expect(raw.customFlag).toBe('keep-me')
    expect(raw.exceptions[0].reason).toBe('Baseline')
    expect(raw.rules[0].id).toBe('reuse-repeated-elements')

    const cliOut = execFileSync(process.execPath === 'bun' ? 'node' : process.execPath, [IRSIM_BIN, 'rules'], {
      env: { ...process.env, IRSIM_DESIGN_DIR: base },
      encoding: 'utf8',
    })
    expect(cliOut).toContain('text-contrast [error]: Text contrast')
  })

  it('updates tap-size min and rejects invalid limits or unknown checks', async () => {
    const okRes = await PATCH(jsonReq('PATCH', { check: 'tap-size', level: 'error', min: 44 }))
    expect(okRes.status).toBe(200)
    const ok = await okRes.json()
    expect(ok.checks['tap-size'].level).toBe('error')
    expect(ok.checks['tap-size'].min).toBe(44)

    const resetRes = await PATCH(jsonReq('PATCH', { check: 'tap-size', reset: true }))
    expect(resetRes.status).toBe(200)
    const reset = await resetRes.json()
    expect(reset.checks['tap-size'].level).toBe('warning')
    expect(reset.checks['tap-size'].min).toBeUndefined()

    expect((await PATCH(jsonReq('PATCH', { check: 'tap-size', min: 0 }))).status).toBe(400)
    expect((await PATCH(jsonReq('PATCH', { check: 'tap-size', min: 201 }))).status).toBe(400)
    expect((await PATCH(jsonReq('PATCH', { check: 'tap-size', min: 44.5 }))).status).toBe(400)
    expect((await PATCH(jsonReq('PATCH', { check: 'text-contrast', min: 44 }))).status).toBe(400)
    expect((await PATCH(jsonReq('PATCH', { check: 'no-such-check', level: 'off' }))).status).toBe(400)
    expect((await PATCH(jsonReq('PATCH', { check: '__proto__', level: 'off' }))).status).toBe(400)
    expect((await PATCH(jsonReq('PATCH', { check: 'text-contrast', level: 'severe' }))).status).toBe(400)
  })

  it('rejects cross-origin PATCH requests', async () => {
    const res = await PATCH(jsonReq('PATCH', { check: 'text-contrast', level: 'off' }, '/api/rules', 'https://evil.example'))
    expect(res.status).toBe(403)
  })

  it('resets a rule-backed check back to CHECK_DEFAULTS level', async () => {
    writeFileSync(
      join(base, 'rules.json'),
      JSON.stringify({
        version: 1,
        rules: [
          {
            id: 'use-design-tokens-only',
            title: 'Use design tokens only',
            category: 'Tokens',
            severity: 'error',
            enforcement: 'auto-lint',
            enabled: true,
            description: 'Use tokens.',
            lintCode: 'board-raw-value',
          },
        ],
        checks: {},
        exceptions: [],
      }),
    )
    const res = await PATCH(jsonReq('PATCH', { check: 'board-raw-value', reset: true }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.checks['board-raw-value'].level).toBe('warning')
  })
})

describe('POST and DELETE /api/rules exceptions', () => {
  it('adds and removes exceptions while validating reason and index', async () => {
    expect((await POST(jsonReq('POST', { check: 'text-contrast', reason: '   ' }))).status).toBe(400)
    expect((await POST(jsonReq('POST', { check: 'unknown', reason: 'Valid' }))).status).toBe(400)

    const addRes = await POST(
      jsonReq('POST', {
        check: 'text-contrast',
        board: 'Dashboard',
        match: 'Dashboard:42',
        reason: 'Matches brand sample',
      }),
    )
    expect(addRes.status).toBe(201)
    const added = await addRes.json()
    expect(added.exceptions).toHaveLength(1)
    expect(added.exceptions[0]).toEqual({
      check: 'text-contrast',
      board: 'Dashboard',
      match: 'Dashboard:42',
      reason: 'Matches brand sample',
    })

    expect((await DELETE(jsonReq('DELETE', undefined, '/api/rules?exceptionIndex=abc'))).status).toBe(400)
    expect((await DELETE(jsonReq('DELETE', undefined, '/api/rules?exceptionIndex=5'))).status).toBe(404)

    const delRes = await DELETE(
      jsonReq(
        'DELETE',
        undefined,
        '/api/rules?exceptionIndex=0&check=text-contrast&board=Dashboard&match=Dashboard%3A42&reason=Matches+brand+sample',
      ),
    )
    expect(delRes.status).toBe(200)
    const deleted = await delRes.json()
    expect(deleted.exceptions).toHaveLength(0)
  })

  it('returns 409 Conflict when DELETE exception identity is stale', async () => {
    await POST(
      jsonReq('POST', {
        check: 'text-contrast',
        board: 'Dashboard',
        match: 'Dashboard:42',
        reason: 'Matches brand sample',
      }),
    )
    const stale = await DELETE(
      jsonReq(
        'DELETE',
        undefined,
        '/api/rules?exceptionIndex=0&check=text-contrast&board=Other&reason=Different',
      ),
    )
    expect(stale.status).toBe(409)
    const raw = JSON.parse(readFileSync(join(base, 'rules.json'), 'utf8'))
    expect(raw.exceptions).toHaveLength(1)
  })

  it('rejects cross-origin POST and DELETE requests with 403', async () => {
    expect(
      (await POST(jsonReq('POST', { check: 'text-contrast', reason: 'Valid' }, '/api/rules', 'https://evil.example')))
        .status,
    ).toBe(403)
    expect(
      (await DELETE(jsonReq('DELETE', undefined, '/api/rules?exceptionIndex=0', 'https://evil.example'))).status,
    ).toBe(403)
  })

  it('enforces max lengths on exception fields and rejects malformed JSON with 422', async () => {
    expect((await POST(jsonReq('POST', { check: 'text-contrast', reason: 'x'.repeat(501) }))).status).toBe(400)
    expect(
      (await POST(jsonReq('POST', { check: 'text-contrast', board: 'b'.repeat(121), reason: 'ok' }))).status,
    ).toBe(400)
    expect(
      (await POST(jsonReq('POST', { check: 'text-contrast', match: 'm'.repeat(301), reason: 'ok' }))).status,
    ).toBe(400)

    writeFileSync(join(base, 'rules.json'), '{not valid json')
    expect((await PATCH(jsonReq('PATCH', { check: 'text-contrast', level: 'error' }))).status).toBe(422)
    expect((await POST(jsonReq('POST', { check: 'text-contrast', reason: 'ok' }))).status).toBe(422)
    expect((await DELETE(jsonReq('DELETE', undefined, '/api/rules?exceptionIndex=0'))).status).toBe(422)
  })

  it('rejects non-integer / wrong-type tap-size min values with 400', async () => {
    expect((await PATCH(jsonReq('PATCH', { check: 'tap-size', min: Number.NaN }))).status).toBe(400)
    expect((await PATCH(jsonReq('PATCH', { check: 'tap-size', min: '44' }))).status).toBe(400)
    expect((await PATCH(jsonReq('PATCH', { check: 'tap-size', min: true }))).status).toBe(400)
    expect((await PATCH(jsonReq('PATCH', { check: 'tap-size', min: -5 }))).status).toBe(400)
  })

  it('serializes concurrent mutations without losing updates', async () => {
    await Promise.all([
      PATCH(jsonReq('PATCH', { check: 'text-contrast', level: 'error' })),
      PATCH(jsonReq('PATCH', { check: 'control-name', level: 'off' })),
      POST(jsonReq('POST', { check: 'text-contrast', board: 'A', reason: 'First' })),
      POST(jsonReq('POST', { check: 'control-name', board: 'B', reason: 'Second' })),
    ])
    const body = await (await GET()).json()
    expect(body.checks['text-contrast'].level).toBe('error')
    expect(body.checks['control-name'].level).toBe('off')
    expect(body.exceptions).toHaveLength(2)
    expect(body.defaultLevels['worst-data-missing']).toBe('note')
    expect(body.defaultLevels['text-contrast']).toBe('warning')
  })

  it('preserves malformed exception objects without shifting indices', async () => {
    writeFileSync(
      join(base, 'rules.json'),
      JSON.stringify({
        version: 1,
        checks: {},
        exceptions: [{ reason: 'missing check field' }, { check: 'text-contrast', board: 'A', reason: 'Keep' }],
      }),
    )
    await POST(jsonReq('POST', { check: 'control-name', board: 'B', reason: 'Added' }))
    const raw = JSON.parse(readFileSync(join(base, 'rules.json'), 'utf8'))
    expect(raw.exceptions).toHaveLength(3)
    expect(raw.exceptions[0]).toEqual({ reason: 'missing check field' })
    expect(raw.exceptions[1].check).toBe('text-contrast')
    expect(raw.exceptions[2].check).toBe('control-name')
  })
})
