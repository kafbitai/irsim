import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '..', '..')
const INSTALL_SH = join(ROOT, 'install.sh')
const TIMEOUT = 60_000

const SERVER = `
import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
const chunks = join(import.meta.dirname, 'chunks')
const page = readdirSync(chunks).map((name) => '<script src="/chunks/' + name + '"></script>').join('')
createServer((req, res) => {
  if (req.url === '/') return res.end(page)
  if (req.url === '/api/health') return res.end(JSON.stringify({ ok: true, root: process.env.IRSIM_ROOT }))
  try {
    res.end(readFileSync(join(import.meta.dirname, req.url)))
  } catch {
    res.writeHead(404).end()
  }
}).listen(Number(process.env.PORT), '127.0.0.1')
`

const BUILD_RELEASE = `#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
stage="$root/dist/irsim-1.0.0"
rm -rf "$stage"
mkdir -p "$stage/server/chunks"
cp -R "$root/bin" "$stage/bin"
cp "$root/server.mjs" "$stage/server/server.js"
echo '{"type":"module"}' > "$stage/server/package.json"
id="$(cat "$root/id")"
echo "$id" > "$stage/server/chunks/a-$id.js"
echo "$id" > "$stage/server/chunks/b-$id.js"
echo 1.0.0 > "$stage/VERSION"
echo "$$" > "$root/build.pid"
sleep "\${BUILD_SECONDS:-0}"
tar -czf "$stage.tar.gz" -C "$root/dist" irsim-1.0.0
echo "build-release: $stage.tar.gz"
`

let dir = ''
let prefix = ''
let checkout = ''
let env: NodeJS.ProcessEnv = {}
let children: ChildProcess[] = []

const executable = (path: string, text: string) => {
  writeFileSync(path, text)
  chmodSync(path, 0o755)
}

const makeCheckout = (name: string) => {
  const path = join(dir, name)
  mkdirSync(join(path, 'scripts'), { recursive: true })
  cpSync(join(ROOT, 'bin'), join(path, 'bin'), { recursive: true })
  writeFileSync(join(path, 'server.mjs'), SERVER)
  executable(join(path, 'scripts', 'build-release.sh'), BUILD_RELEASE)
  return path
}

const install = (id: string, args = ['--local', checkout]) => {
  writeFileSync(join(checkout, 'id'), id)
  return spawnSync('/bin/bash', [INSTALL_SH, ...args], { encoding: 'utf8', env, cwd: dir })
}

const installed = (id: string) => {
  const result = install(id)
  expect(result.status, result.stderr).toBe(0)
  return { folder: readlinkSync(join(prefix, 'current')), stdout: result.stdout }
}

const folders = () => readdirSync(prefix).filter((name) => name !== 'current').sort()

const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => done(port))
    })
  })

const until = async (check: () => boolean | Promise<boolean>) => {
  const deadline = Date.now() + 15_000
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('timed out')
    await new Promise((done) => setTimeout(done, 50))
  }
}

const run = (args: string[], cwd: string) => {
  const child = spawn(join(dir, 'bin', 'irsim'), args, { cwd, env, stdio: ['pipe', 'ignore', 'ignore'] })
  children.push(child)
  return child
}

const stop = async (child: ChildProcess) => {
  if (child.exitCode !== null || child.signalCode !== null) return
  const closed = new Promise((done) => child.once('exit', done))
  child.kill('SIGTERM')
  await closed
}

const serve = async (name: string) => {
  const project = join(dir, name)
  mkdirSync(join(project, 'design'), { recursive: true })
  writeFileSync(join(project, '.irsim.json'), '{"designDir":"design"}\n')
  const port = await freePort()
  const child = run(['serve', '--port', String(port)], project)
  const url = `http://127.0.0.1:${port}`
  await until(() => fetch(url).then((response) => response.ok, () => false))
  return { child, project, port, url }
}

const scripts = async (url: string) => {
  const page = await (await fetch(url)).text()
  const paths = [...page.matchAll(/src="([^"]+)"/g)].map((match) => match[1] as string)
  return Promise.all(paths.map(async (path) => (await fetch(url + path)).status))
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'irsim-install-local-')))
  prefix = join(dir, 'prefix')
  checkout = makeCheckout('checkout')
  mkdirSync(join(dir, 'stub'))
  executable(join(dir, 'stub', 'browser'), '#!/bin/sh\nexit 0\n')
  executable(join(dir, 'stub', 'bun'), '#!/bin/sh\nexit 0\n')
  env = {
    PATH: `${join(dir, 'stub')}:${process.env.PATH ?? ''}`,
    HOME: dir,
    IRSIM_PREFIX: prefix,
    IRSIM_BIN_DIR: join(dir, 'bin'),
    IRSIM_BROWSER: join(dir, 'stub', 'browser'),
  }
})

afterEach(async () => {
  await Promise.all(children.map(stop))
  children = []
  rmSync(dir, { recursive: true, force: true })
})

describe('install.sh --local', () => {
  it('keeps every script of a running server and names that server', async () => {
    const first = installed('one')
    const server = await serve('my project')
    expect(await scripts(server.url)).toEqual([200, 200])

    const second = installed('two')
    expect(await scripts(server.url)).toEqual([200, 200])
    expect(second.folder).not.toBe(first.folder)
    expect(second.stdout).toContain('running servers on an older build: 1')
    expect(second.stdout).toContain(`cd '${server.project}' && irsim serve --port ${server.port}  # pid`)

    const next = await serve('other')
    expect(await scripts(next.url)).toEqual([200, 200])
    expect(await (await fetch(next.url)).text()).toContain('a-two.js')
  }, TIMEOUT)

  it('keeps the current build, the previous one and those in use, and removes the rest', async () => {
    const first = installed('one').folder
    const server = await serve('project')
    const second = installed('two').folder
    const bridge = run(['bridge', 'mcp', '--agent', 'codex'], server.project)
    await until(() => existsSync(join(prefix, second, '.pids', String(bridge.pid))))
    installed('three')
    const fourth = installed('four').folder
    const fifth = installed('five').folder
    expect(folders()).toEqual([first, second, fourth, fifth].sort())
    expect(await scripts(server.url)).toEqual([200, 200])

    await stop(server.child)
    await stop(bridge)
    const last = installed('six').folder
    expect(folders()).toEqual([fifth, last].sort())
  }, TIMEOUT)

  it('keeps a -local folder of the old layout while a server without a pid file runs from it', async () => {
    const legacy = '1.0.0-local'
    renameSync(join(prefix, installed('one').folder), join(prefix, legacy))
    rmSync(join(prefix, 'current'))
    symlinkSync(legacy, join(prefix, 'current'))
    const server = await serve('project')
    rmSync(join(prefix, legacy, '.pids'), { recursive: true })

    installed('two')
    installed('three')
    expect(folders()).toContain(legacy)
    expect(await scripts(server.url)).toEqual([200, 200])

    await stop(server.child)
    installed('four')
    expect(folders()).not.toContain(legacy)
  }, TIMEOUT)

  it('leaves the current install alone when the new build does not start', () => {
    const first = installed('one').folder
    writeFileSync(join(checkout, 'bin', 'irsim'), '#!/bin/sh\nexit 1\n')
    const result = install('two')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('the current install is unchanged')
    expect(readlinkSync(join(prefix, 'current'))).toBe(first)
    expect(folders()).toEqual([first])
    expect(existsSync(join(prefix, '.update.lock'))).toBe(false)
    expect(existsSync(join(checkout, 'dist', '.install.lock'))).toBe(false)
  }, TIMEOUT)

  it('recovers from an install that was killed', () => {
    const first = installed('one').folder
    const dead = String(spawnSync('true').pid)
    mkdirSync(join(prefix, '.update.lock'))
    writeFileSync(join(prefix, '.update.lock', 'pid'), dead)
    mkdirSync(join(prefix, '1.0.0+local.20200101000000-1.partial', 'bin'), { recursive: true })
    const second = installed('two').folder
    expect(folders()).toEqual([first, second].sort())
  }, TIMEOUT)

  const interrupted = async (signal: NodeJS.Signals, seconds: string) => {
    rmSync(join(checkout, 'build.pid'), { force: true })
    writeFileSync(join(checkout, 'id'), 'stopped')
    const child = spawn('/bin/bash', [INSTALL_SH, '--local', checkout], {
      cwd: dir,
      env: { ...env, BUILD_SECONDS: seconds },
      stdio: 'ignore',
    })
    const closed = new Promise((done) => child.once('exit', done))
    const pidFile = join(checkout, 'build.pid')
    await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').endsWith('\n'))
    child.kill(signal)
    await closed
    return { build: Number(readFileSync(pidFile, 'utf8')), killed: child.pid }
  }

  const alive = (pid: number) => {
    try {
      return process.kill(pid, 0)
    } catch {
      return false
    }
  }

  it('stops the build and keeps the current install when it is terminated during the build', async () => {
    const first = installed('one').folder
    const server = await serve('project')
    const { build } = await interrupted('SIGTERM', '30')
    expect(alive(build)).toBe(false)
    expect(existsSync(join(checkout, 'dist', '.install.lock'))).toBe(false)
    expect(readlinkSync(join(prefix, 'current'))).toBe(first)
    expect(folders()).toEqual([first])
    expect(await scripts(server.url)).toEqual([200, 200])
    expect(installed('two').folder).not.toBe(first)
  }, TIMEOUT)

  it('waits for a build that outlives its killed install', async () => {
    const { build, killed } = await interrupted('SIGKILL', '3')
    expect(alive(build)).toBe(true)
    const { folder, stdout } = installed('two')
    const waitedFor = Number(/waiting for another install or update \(pid (\d+)\)/.exec(stdout)?.[1])
    expect(waitedFor).toBeGreaterThan(0)
    expect(waitedFor).not.toBe(killed)
    expect(alive(build)).toBe(false)
    expect(readdirSync(join(prefix, folder, 'server', 'chunks')).sort()).toEqual(['a-two.js', 'b-two.js'])
  }, TIMEOUT)

  it('finishes two installs of one checkout that run at the same time', async () => {
    writeFileSync(join(checkout, 'id'), 'one')
    env.BUILD_SECONDS = '1'
    const results = await Promise.all(
      [1, 2].map(
        () =>
          new Promise<{ code: number | null; output: string }>((done) => {
            const child = spawn('/bin/bash', [INSTALL_SH, '--local', checkout], { cwd: dir, env })
            let output = ''
            child.stdout.on('data', (chunk) => (output += String(chunk)))
            child.stderr.on('data', (chunk) => (output += String(chunk)))
            child.on('close', (code) => done({ code, output }))
          }),
      ),
    )
    expect(results.map(({ code }) => code), results.map(({ output }) => output).join('\n')).toEqual([0, 0])
    expect(results.some(({ output }) => output.includes('waiting for another install'))).toBe(true)
    expect(folders()).toHaveLength(2)
    expect(await scripts((await serve('project')).url)).toEqual([200, 200])
  }, TIMEOUT)
})

describe('install.sh --force', () => {
  it('keeps every script of a server that runs the same release', async () => {
    const archive = join(checkout, 'dist', 'irsim-1.0.0.tar.gz')
    executable(
      join(dir, 'stub', 'gh'),
      `#!/bin/sh
[ "$2" = download ] || exit 0
while [ $# -gt 0 ]; do
  [ "$1" != --pattern ] || name="$2"
  [ "$1" != --dir ] || target="$2"
  shift
done
cp '${archive}' "$target/$name"
`,
    )
    const release = (id: string, ...args: string[]) => {
      writeFileSync(join(checkout, 'id'), id)
      expect(spawnSync(join(checkout, 'scripts', 'build-release.sh'), { env }).status).toBe(0)
      const result = install(id, ['--version', '1.0.0', ...args])
      expect(result.status, result.stderr).toBe(0)
      return result.stdout
    }
    release('one')
    expect(readlinkSync(join(prefix, 'current'))).toBe('1.0.0')
    const server = await serve('project')

    release('two', '--force')
    const forced = readlinkSync(join(prefix, 'current'))
    expect(forced).toMatch(/^1\.0\.0\+release\./)
    expect(readFileSync(join(prefix, 'current', 'server', 'chunks', 'a-two.js'), 'utf8')).toBe('two\n')
    expect(await scripts(server.url)).toEqual([200, 200])

    expect(release('three')).toContain('irsim 1.0.0 is already installed')
    expect(readlinkSync(join(prefix, 'current'))).toBe(forced)
  }, TIMEOUT)
})
