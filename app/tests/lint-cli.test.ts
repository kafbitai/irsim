import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const LAUNCHER = resolve(__dirname, '../../bin/irsim')
let dir = ''

const run = (...args: string[]) =>
  spawnSync('node', [LAUNCHER, 'lint', '--design-dir', dir, ...args], { encoding: 'utf8' })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'irsim-lint-cli-'))
  mkdirSync(join(dir, 'x'))
  dir = join(dir, 'x')
})
afterEach(() => rmSync(resolve(dir, '..'), { recursive: true, force: true }))

describe('irsim lint', () => {
  it('exits 1 on an error and prints the JSON result', () => {
    writeFileSync(join(dir, 'canvas.json'), '{ nope')
    const result = run('--json')
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout).problems[0].rule).toBe('canvas-json-invalid')
  })

  it('exits 0 with warnings only and prints a summary line', () => {
    writeFileSync(
      join(dir, 'A.html'),
      '<html lang="en"><head><title>A</title></head><body><board></board><script type="text/x-board" data-props=\'{"$preview":{"width":800,"height":600}}\'></script></body></html>',
    )
    writeFileSync(
      join(dir, 'canvas.json'),
      '{"version":1,"pages":[],"overrides":{"colors":{},"radius":{},"type":{}},"bindings":{}}',
    )
    const result = run()
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('board-unlisted')
    expect(result.stdout).toContain('0 errors, 1 warnings')
  })

  it('--fix renames a legacy board and never deletes a file', () => {
    writeFileSync(
      join(dir, 'Old.dc.html'),
      '<html><head><title>Old</title></head><body><script type="text/x-dc" data-props=\'{}\'></script></body></html>',
    )
    run('--fix')
    expect(existsSync(join(dir, 'Old.html'))).toBe(true)
    expect(existsSync(join(dir, 'Old.dc.html'))).toBe(false)
  })

  it('--fix rewrites a legacy board in place and notes it', () => {
    writeFileSync(
      join(dir, 'Old.html'),
      '<html><head><title>Old</title></head><body><x-dc>hi</x-dc>' +
        '<script type="text/x-dc" data-dc-script data-props=\'{}\'>' +
        'class Component extends DCLogic { renderVals() { return {} } }</script></body></html>',
    )
    const result = run('--fix', '--json')
    expect(result.status).toBe(0)
    const parsed = JSON.parse(result.stdout)
    expect(parsed.fixed).toContain('rewrote Old.html to the current board format')
    const after = readFileSync(join(dir, 'Old.html'), 'utf8')
    expect(after).toContain('<board>hi</board>')
    expect(after).toContain('type="text/x-board"')
    expect(after).toContain('extends BoardLogic')
    expect(after).not.toContain('data-dc-script')
  })

  it('--fix does not report a rewrite when currentFormOf changes nothing', () => {
    const source =
      '<html><head><title>Doc</title></head><body><board><p>migrated from text/x-dc</p></board>' +
      '<script type="text/x-board" data-props=\'{"$preview":{"width":800,"height":600}}\'></script></body></html>'
    writeFileSync(join(dir, 'Doc.html'), source)
    const result = run('--fix', '--json')
    expect(result.status).toBe(0)
    const parsed = JSON.parse(result.stdout)
    expect(parsed.fixed).not.toContain('rewrote Doc.html to the current board format')
    expect(readFileSync(join(dir, 'Doc.html'), 'utf8')).toBe(source)
  })

  it('prints notes count without failing lint', () => {
    writeFileSync(
      join(dir, 'A.html'),
      '<html lang="en" dir="ltr"><head><title>A</title></head><body><board><style>.a{--ink:#14161a}</style><p style="color:#14161a">x</p></board>' +
        '<script type="text/x-board" data-props=\'{"$preview":{"width":800,"height":600}}\'></script></body></html>',
    )
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({
        version: 1,
        pages: [{ id: 'p', title: 'P', boards: [{ name: 'A', title: 'A', x: 0, y: 0, width: 800, height: 600 }] }],
        overrides: { colors: {}, radius: {}, type: {} },
        bindings: {},
      }),
    )
    writeFileSync(
      join(dir, 'rules.json'),
      JSON.stringify({ version: 1, checks: { 'board-raw-value': 'note', 'board-theme': 'off' } }),
    )
    const result = run()
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('note A.html board-raw-value')
    expect(result.stdout).toContain('0 errors, 0 warnings, 1 note')
  })
})

describe('irsim rules', () => {
  const runRules = (...args: string[]) =>
    spawnSync('node', [LAUNCHER, 'rules', '--design-dir', dir, ...args], { encoding: 'utf8' })

  it('prints starter defaults when rules.json is absent', () => {
    const result = runRules()
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('board-raw-value [warning]')
    expect(result.stdout).toContain('Rules: 33 checks on, 0 off, 0 exceptions.')
  })

  it('prints JSON with checks overrides and exceptions', () => {
    writeFileSync(
      join(dir, 'rules.json'),
      JSON.stringify({
        version: 1,
        checks: { 'board-raw-value': { level: 'error' }, 'board-theme': 'off' },
        exceptions: [{ check: 'board-raw-value', board: 'A', reason: 'Keep' }],
      }),
    )
    const result = runRules('--json')
    expect(result.status).toBe(0)
    const parsed = JSON.parse(result.stdout)
    expect(parsed.checks['board-raw-value'].level).toBe('error')
    expect(parsed.checks['board-theme'].level).toBe('off')
    expect(parsed.summary).toBe('Rules: 32 checks on, 1 off, 1 exception.')
  })
})
