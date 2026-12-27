import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findBrowser } from '../src/lib/browser-path'

const LAUNCHER = resolve(__dirname, '../../bin/irsim')

const board = (title: string, content: string) =>
  `<!doctype html>
<html lang="en" dir="ltr"><head><meta charset="utf-8"><title>${title}</title>
<script src="./support.js"></script></head><body>
<board>${content}</board>
<script type="text/x-board" data-props='{"$preview":{"width":300,"height":200}}'>
class Component extends BoardLogic { renderVals() { return {} } }
</script></body></html>`

let root = ''

const add = (name: string, content: string) => writeFileSync(join(root, 'design', `${name}.html`), board(name, content))

const run = (env: Record<string, string> = {}, ...args: string[]) =>
  spawnSync(
    'node',
    [LAUNCHER, 'export', '--design-dir', join(root, 'design'), '--out', join(root, 'out'), '--pictures', '--cache', join(root, 'cache'), ...args],
    { encoding: 'utf8', env: { ...process.env, ...env } },
  )

const pictures = (): Record<string, string | undefined> => {
  const index = readFileSync(join(root, 'out', 'index.html'), 'utf8')
  const source = readFileSync(join(root, 'out', /<script src="(site\/\w+\.js)"/.exec(index)?.[1] ?? ''), 'utf8')
  const data = JSON.parse(source.slice(source.indexOf('{'), source.lastIndexOf(';'))) as {
    pages: { boards: { name: string; picture?: string }[] }[]
  }
  return Object.fromEntries(data.pages.flatMap(({ boards }) => boards.map(({ name, picture }) => [name, picture])))
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'irsim-pictures-test-'))
  mkdirSync(join(root, 'design', 'shared'), { recursive: true })
  writeFileSync(join(root, 'design', 'shared', 'look.css'), 'body{color:#111}')
  add('Card', '<p>Card</p>')
  add('Home', '<h1>Home</h1><import name="Card"></import>')
  add('Other', '<p>Other</p>')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

it('says what is missing when the browser is not there', () => {
  const result = run({ IRSIM_BROWSER: join(root, 'nope') })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('IRSIM_BROWSER is not an executable file')
})

/** Set on each test: bun, which runs them in CI, does not read it from `describe`. */
const TIMEOUT = 120_000

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** A script that starts the stand-in browser as its child, as the launcher of Brave does. */
const addStubbornBrowser = () => {
  const browser = join(root, 'browser')
  writeFileSync(
    browser,
    `#!/bin/sh\nif [ "$1" = --version ]; then echo 'Stubborn 1.2.3.4'; exit; fi\n'${process.execPath}' '${resolve(__dirname, 'fixtures/stubborn-browser.mjs')}' "$@"\ntrue\n`,
  )
  chmodSync(browser, 0o755)
  return { browser, pids: join(root, 'pids') }
}

it('ends, with a valid site and no browser left, when the browser does not close', () => {
  const { browser, pids } = addStubbornBrowser()
  const result = spawnSync(
    'node',
    [LAUNCHER, 'export', '--design-dir', join(root, 'design'), '--out', join(root, 'out'), '--pictures', '--cache', join(root, 'cache')],
    { encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL', env: { ...process.env, IRSIM_BROWSER: browser, STUBBORN_PIDS: pids, TMPDIR: root } },
  )
  const started = readFileSync(pids, 'utf8').trim().split('\n').map(Number)
  const left = started.filter(isRunning)
  for (const pid of left) process.kill(pid, 'SIGKILL')
  expect(result.signal).toBeNull()
  expect(result.status).toBe(0)
  expect(result.stdout).toContain('pictures: 3 rendered')
  for (const path of Object.values(pictures())) {
    expect(readFileSync(join(root, 'out', path ?? '')).subarray(8, 12).toString()).toBe('WEBP')
  }
  expect(started).toHaveLength(2)
  expect(left).toEqual([])
  expect(readdirSync(root).filter((name) => name.startsWith('irsim-pictures-'))).toEqual([])
}, TIMEOUT)

it('renders again after a change of the code that draws, and not after another change of irsim', () => {
  const { browser, pids } = addStubbornBrowser()
  const repo = resolve(__dirname, '../..')
  const copy = join(root, 'irsim')
  cpSync(join(repo, 'bin'), join(copy, 'bin'), { recursive: true })
  cpSync(join(repo, 'app/public/runtime'), join(copy, 'app/public/runtime'), { recursive: true })
  const exported = () =>
    spawnSync(
      'node',
      [join(copy, 'bin/irsim'), 'export', '--design-dir', join(root, 'design'), '--out', join(root, 'out'), '--pictures', '--cache', join(root, 'cache')],
      { encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL', env: { ...process.env, IRSIM_BROWSER: browser, STUBBORN_PIDS: pids, TMPDIR: root } },
    ).stdout
  expect(exported()).toContain('pictures: 3 rendered')
  for (const file of ['bin/irsim', 'bin/lib/pictures.mjs', 'bin/lib/export-site.mjs', 'bin/lib/preview/preview.js']) {
    appendFileSync(join(copy, file), '\n// changed\n')
  }
  expect(exported()).toContain('pictures: 0 rendered, 3 reused')
  const drawing = join(copy, 'bin/lib/draw-picture.mjs')
  writeFileSync(drawing, readFileSync(drawing, 'utf8').replace('await pause(300)', 'await pause(301)'))
  expect(exported()).toContain('pictures: 3 rendered')
}, TIMEOUT)

describe.skipIf(!findBrowser())('irsim export --pictures', () => {
  it('renders only the boards whose content changed since the last run', () => {
    const first = run()
    expect(first.stderr).toBe('')
    expect(first.stdout).toContain('pictures: 3 rendered')
    const before = pictures()
    for (const path of Object.values(before)) {
      expect(readFileSync(join(root, 'out', path ?? '')).subarray(8, 12).toString()).toBe('WEBP')
    }

    expect(run().stdout).toContain('pictures: 0 rendered, 3 reused')

    // Home imports Card, so both look different. Other does not.
    add('Card', '<p>New card</p>')
    expect(run().stdout).toMatch(/pictures: 2 rendered, 2 at once, 1 reused/)
    const after = pictures()
    expect(after.Other).toBe(before.Other)
    expect(after.Home).not.toBe(before.Home)
    // A picture and a thumbnail for each board.
    expect(readdirSync(join(root, 'out', 'store')).filter((name) => name.endsWith('.webp'))).toHaveLength(6)

    // Every frame loads the shared stylesheet.
    writeFileSync(join(root, 'design', 'shared', 'look.css'), 'body{color:#222}')
    expect(run().stdout).toContain('pictures: 3 rendered')
  }, TIMEOUT)

  it('makes pictures of both versions of the changed boards, and only of those with --change-pictures', () => {
    const git = (...args: string[]) =>
      spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: root, encoding: 'utf8' })
    git('init', '-q')
    git('add', 'design')
    git('commit', '-qm', 'base')
    run()
    add('Other', '<p>New other</p>')
    const all = run({}, '--base', 'HEAD')
    expect(all.stdout).toContain('1 changed')
    // Both versions of Other in the size of the changes view. Card and Home come from the first run.
    expect(all.stdout).toMatch(/pictures: 2 rendered, 2 at once, 2 reused/)
    expect(Object.values(pictures()).filter(Boolean)).toHaveLength(3)

    const changed = spawnSync(
      'node',
      [LAUNCHER, 'export', '--design-dir', join(root, 'design'), '--out', join(root, 'out'), '--change-pictures', '--cache', join(root, 'cache'), '--base', 'HEAD'],
      { encoding: 'utf8' },
    )
    expect(changed.stdout).toContain('pictures: 0 rendered, 2 reused')
    expect(pictures()).toEqual({ Card: undefined, Home: undefined, Other: expect.stringMatching(/^store\/[0-9a-f]{32}\.webp$/) })
  }, TIMEOUT)

  it('leaves a board that does not render without a picture, and does not cache it', () => {
    // Without the runtime the board never says that it is ready.
    writeFileSync(join(root, 'design', 'Broken.html'), board('Broken', '<p>x</p>').replace('<script src="./support.js"></script>', ''))
    const result = run()
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('pictures: 3 rendered')
    expect(result.stderr).toContain('no picture of Broken: not ready after 15 s')
    expect(pictures().Broken).toBeUndefined()
    expect(readdirSync(join(root, 'cache'))).toHaveLength(6)
  }, TIMEOUT)
})
