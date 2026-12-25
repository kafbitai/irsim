import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findBrowser } from '../src/lib/browser-path'
import { browserOf } from '../../bin/lib/doctor.mjs'

const ROOT = resolve(import.meta.dirname, '..', '..')
const SHARED = join(ROOT, 'scripts', 'lib', 'browser.sh')
const INSTALL_SH = join(ROOT, 'install.sh')
const START = '# irsim-browser-start\n'
const END = '# irsim-browser-end\n'

let root = ''
let bin = ''
let other = ''
let tools = ''

const browser = (dir: string, name: string, body: string, mode = 0o755): string => {
  const path = join(dir, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `#!/bin/sh\n${body}\n`)
  chmodSync(path, mode)
  return path
}

const shell = (script: string, env: Record<string, string | undefined> = {}) =>
  spawnSync('/bin/bash', ['-c', script], {
    encoding: 'utf8',
    env: { PATH: bin, HOME: root, ...env },
  })

const detect = (env: Record<string, string | undefined> = {}, platform = 'Linux') =>
  shell(`. ${JSON.stringify(SHARED)}; irsim_find_browser ${JSON.stringify(platform)}`, env)

const warn = (prefix: string, env: Record<string, string | undefined> = {}, platform = 'Linux') =>
  shell(`. ${JSON.stringify(SHARED)}; irsim_warn_no_browser ${prefix} ${JSON.stringify(platform)}`, env)

const runs = (path: string) => shell(`. ${JSON.stringify(SHARED)}; irsim_browser_runs ${JSON.stringify(path)}`)

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'irsim-install-browser-'))
  bin = join(root, 'bin')
  other = join(root, 'other')
  mkdirSync(bin)
  mkdirSync(other)
  tools = join(root, 'tools')
  mkdirSync(tools)
  const sleep = spawnSync('sh', ['-c', 'command -v sleep'], { encoding: 'utf8' }).stdout.trim()
  symlinkSync(sleep, join(bin, 'sleep'))
  symlinkSync(sleep, join(tools, 'sleep'))
  const timeout = spawnSync('sh', ['-c', 'command -v timeout'], { encoding: 'utf8' }).stdout.trim()
  if (timeout) symlinkSync(timeout, join(tools, 'timeout'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('irsim_find_browser', () => {
  it('finds a browser on PATH', () => {
    const chrome = browser(bin, 'google-chrome', 'echo "Google Chrome 1"')
    const found = detect()
    expect(found.status).toBe(0)
    expect(found.stdout.trim()).toBe(chrome)
    expect(found.stderr).toBe('')
  })

  it('prefers IRSIM_BROWSER over PATH', () => {
    browser(bin, 'google-chrome', 'echo "Google Chrome 1"')
    const own = join(root, 'my-browser')
    writeFileSync(own, '#!/bin/sh\necho own\n')
    chmodSync(own, 0o755)
    const found = detect({ IRSIM_BROWSER: own })
    expect(found.status).toBe(0)
    expect(found.stdout.trim()).toBe(own)
  })

  it('takes an executable IRSIM_BROWSER that does not run, like the app does', () => {
    browser(bin, 'google-chrome', 'echo "Google Chrome 1"')
    const broken = browser(root, 'broken-browser', 'exit 1')
    const found = detect({ IRSIM_BROWSER: broken })
    expect(found.status).toBe(0)
    expect(found.stdout.trim()).toBe(broken)
  })

  it('reports nothing when IRSIM_BROWSER is not an executable file', () => {
    browser(bin, 'google-chrome', 'echo "Google Chrome 1"')
    for (const chosen of [join(root, 'missing'), browser(root, 'plain', 'exit 0', 0o644)]) {
      const found = detect({ IRSIM_BROWSER: chosen })
      expect(found.status).toBe(1)
      expect(found.stdout.trim()).toBe('')
    }
  })

  it('follows the name order inside one PATH directory', () => {
    browser(bin, 'brave-browser', 'echo "Brave 1"')
    const chrome = browser(bin, 'google-chrome', 'echo "Google Chrome 1"')
    expect(detect().stdout.trim()).toBe(chrome)
  })

  it('follows the PATH directory order', () => {
    const brave = browser(bin, 'brave', 'echo "Brave 1"')
    browser(other, 'google-chrome', 'echo "Google Chrome 1"')
    expect(detect({ PATH: `${bin}:${other}` }).stdout.trim()).toBe(brave)
    expect(detect({ PATH: `${other}:${bin}` }).stdout.trim()).toBe(join(other, 'google-chrome'))
  })

  it('skips a file that is not executable', () => {
    browser(bin, 'google-chrome', 'echo "Google Chrome 1"', 0o644)
    const edge = browser(bin, 'microsoft-edge', 'echo "Edge 1"')
    expect(detect().stdout.trim()).toBe(edge)
  })

  it('takes a candidate that fails --version, the way findBrowser does', () => {
    const broken = browser(bin, 'google-chrome', 'exit 1')
    browser(bin, 'chromium', 'echo "Chromium 1"')
    expect(detect().stdout.trim()).toBe(broken)
    expect(findBrowser({ PATH: bin, HOME: root }, 'linux')).toBe(broken)
  })

  it('reports nothing when there is no browser', () => {
    const found = detect()
    expect(found.status).toBe(1)
    expect(found.stdout.trim()).toBe('')
  })
})

describe('irsim_browser_runs', () => {
  it('succeeds for a file that answers --version', () => {
    expect(runs(browser(bin, 'chromium', 'echo "Chromium 1"')).status).toBe(0)
  })

  it('fails for a file that returns a non-zero status', () => {
    expect(runs(browser(bin, 'chrome', 'exit 3')).status).toBe(1)
  })

  it('fails for a missing file or a directory', () => {
    expect(runs(join(root, 'missing')).status).toBe(1)
    expect(runs(bin).status).toBe(1)
  })

  it('caps the probe with timeout, then with sleep, and skips it when neither is on PATH', () => {
    const good = browser(bin, 'google-chrome', 'echo "Chrome 1"')
    const bad = browser(other, 'chromium', 'exit 3')
    const hang = browser(join(root, 'hanging'), 'no-sleep-here', 'sleep 30')
    const probe = (file: string) =>
      shell(`. ${JSON.stringify(SHARED)}; irsim_browser_runs ${JSON.stringify(file)}; echo $?`, { PATH: tools })
        .stdout.trim()
    expect(probe(good)).toBe('0')
    expect(probe(bad)).toBe('1')
    rmSync(join(tools, 'timeout'))
    expect(probe(good)).toBe('0')
    expect(probe(bad)).toBe('1')
    rmSync(join(tools, 'sleep'))
    expect(probe(bad)).toBe('0')
    expect(probe(hang)).toBe('0')
  })

  it('caps the timeout branch at five seconds', () => {
    const hanging = browser(bin, 'google-chrome', 'sleep 30')
    const started = Date.now()
    const probe = shell(`. ${JSON.stringify(SHARED)}; irsim_browser_runs ${JSON.stringify(hanging)}; echo $?`, {
      PATH: tools,
    })
    expect(probe.stdout.trim()).toBe('1')
    expect(probe.stderr).toBe('')
    expect(Date.now() - started).toBeLessThan(15_000)
  }, 20_000)

  it('caps the sleep branch at five seconds', () => {
    const hanging = browser(bin, 'brave', 'sleep 30')
    const started = Date.now()
    const probe = runs(hanging)
    const elapsed = Date.now() - started
    expect(probe.status).toBe(1)
    expect(probe.stdout).toBe('')
    expect(probe.stderr).toBe('')
    expect(elapsed).toBeGreaterThan(4_000)
    expect(elapsed).toBeLessThan(15_000)
  }, 20_000)
})

describe('irsim_warn_no_browser', () => {
  it('warns and succeeds when there is no browser', () => {
    const warned = warn('install')
    expect(warned.status).toBe(0)
    expect(warned.stdout).toBe('')
    expect(warned.stderr).toContain('install: no Chrome, Chromium, Brave or Edge')
    expect(warned.stderr).toContain('https://github.com/kafbitai/irsim/blob/main/docs/setup.md#browsers')
    expect(warned.stderr).toContain('this is a warning only')
  })

  it('names the IRSIM_BROWSER path when it is not an executable file', () => {
    const chosen = join(root, 'missing')
    const warned = warn('install-agents', { IRSIM_BROWSER: chosen })
    expect(warned.status).toBe(0)
    expect(warned.stderr).toContain(`IRSIM_BROWSER is set to ${chosen}, which is not an executable file`)
  })

  it('warns about the browser the app would use when it does not answer --version', () => {
    const broken = browser(bin, 'google-chrome', 'exit 1')
    browser(bin, 'chromium', 'echo "Chromium 1"')
    const warned = warn('install')
    expect(warned.status).toBe(0)
    expect(warned.stderr).toContain(`irsim uses ${broken}, which is executable but did not answer --version`)
    expect(warned.stderr).toContain('this is a warning only')
  })

  it('says nothing when the chosen browser answers', () => {
    browser(bin, 'chromium', 'echo "Chromium 1"')
    const warned = warn('install')
    expect(warned.status).toBe(0)
    expect(warned.stderr).toBe('')
  })
})

describe('the three detections agree', () => {
  it('take the first PATH folder that holds a candidate', () => {
    const brave = browser(bin, 'brave', 'echo "Brave 1"')
    const chrome = browser(other, 'google-chrome', 'echo "Chrome 1"')
    const env = { PATH: `${bin}:${other}`, HOME: root }
    expect(detect(env).stdout.trim()).toBe(brave)
    expect(findBrowser(env, 'linux')).toBe(brave)
    expect(browserOf(env, 'linux')).toBe(brave)
    const swapped = { PATH: `${other}:${bin}`, HOME: root }
    expect(detect(swapped).stdout.trim()).toBe(chrome)
    expect(findBrowser(swapped, 'linux')).toBe(chrome)
    expect(browserOf(swapped, 'linux')).toBe(chrome)
  })

  it('refuse to replace a set IRSIM_BROWSER that is not an executable file', () => {
    browser(bin, 'google-chrome', 'echo "Chrome 1"')
    for (const chosen of [join(root, 'missing'), browser(root, 'plain', 'exit 0', 0o644)]) {
      const env = { IRSIM_BROWSER: chosen, PATH: bin, HOME: root }
      expect(findBrowser(env, 'linux')).toBeUndefined()
      expect(browserOf(env, 'linux')).toBeNull()
      expect(detect(env).status).toBe(1)
    }
  })

  const macApps = [
    '/Applications/Google Chrome.app',
    '/Applications/Chromium.app',
    '/Applications/Brave Browser.app',
    '/Applications/Microsoft Edge.app',
  ]

  it.skipIf(macApps.some(existsSync))('take a browser in the macOS application folders on darwin only', () => {
    const app = browser(
      join(root, 'Applications', 'Brave Browser.app', 'Contents', 'MacOS'),
      'Brave Browser',
      'echo "Brave 1"',
    )
    expect(detect({ PATH: '', HOME: root }, 'Darwin').stdout.trim()).toBe(app)
    expect(warn('install', { PATH: '', HOME: root }, 'Darwin').stderr).toBe('')
    expect(findBrowser({ PATH: '', HOME: root }, 'darwin')).toBe(app)
    expect(browserOf({ PATH: '', HOME: root }, 'darwin')).toBe(app)
    expect(detect({ PATH: '', HOME: root }, 'Linux').status).toBe(1)
    expect(findBrowser({ PATH: '', HOME: root }, 'linux')).toBeUndefined()
    expect(browserOf({ PATH: '', HOME: root }, 'linux')).toBeNull()
  })
})

describe('install.sh', () => {
  it('carries the same detection text as scripts/lib/browser.sh', () => {
    const script = readFileSync(INSTALL_SH, 'utf8')
    const from = script.indexOf(START)
    const to = script.indexOf(END)
    expect(from).toBeGreaterThan(-1)
    expect(to).toBeGreaterThan(from)
    expect(script.slice(from + START.length, to)).toBe(readFileSync(SHARED, 'utf8'))
  })

  it('defines the same detection from its own copy', () => {
    const script = readFileSync(INSTALL_SH, 'utf8')
    const block = script.slice(script.indexOf(START) + START.length, script.indexOf(END))
    browser(bin, 'google-chrome', 'echo "Google Chrome 1"')
    const found = shell(`${block}\nirsim_find_browser`)
    expect(found.status).toBe(0)
    expect(found.stdout.trim()).toBe(join(bin, 'google-chrome'))
  })

  it('prints the next steps and the browser warning when the release is installed', () => {
    const stub = join(root, 'stub')
    const prefix = join(root, 'prefix')
    const installed = join(prefix, '9.9.9')
    mkdirSync(stub)
    mkdirSync(join(installed, 'bin'), { recursive: true })
    browser(installed, 'bin/irsim', 'echo irsim 9.9.9')
    symlinkSync('9.9.9', join(prefix, 'current'))
    browser(stub, 'gh', 'exit 0')

    const run = () =>
      spawnSync('/bin/bash', [INSTALL_SH], {
        encoding: 'utf8',
        env: {
          PATH: `${stub}:${process.env.PATH ?? ''}`,
          HOME: root,
          IRSIM_VERSION: '9.9.9',
          IRSIM_PREFIX: prefix,
          IRSIM_BIN_DIR: join(root, 'bindir'),
          IRSIM_BROWSER: join(root, 'missing-browser'),
        },
      })

    const result = run()
    expect(result.stderr, result.stdout).toContain('IRSIM_BROWSER is set to')
    expect(result.stderr).toContain('this is a warning only')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('install: irsim 9.9.9 is already installed')
    expect(result.stdout).toContain('next:')
    expect(result.stdout).toContain('irsim init')
    expect(readlinkSync(join(root, 'bindir', 'irsim'))).toBe(join(prefix, 'current', 'bin', 'irsim'))
  })
})
