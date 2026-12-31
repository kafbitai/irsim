import { spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const BIN = resolve(import.meta.dirname, '..', '..', 'bin')

const serverSource = (version: string, exitCode: number, swapTo: string | null) => `
import { appendFileSync, existsSync, renameSync, symlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const marker = process.env.IRSIM_TEST_MARKER
appendFileSync(marker, '${version} ' + process.env.IRSIM_VERSION + '\\n')
const pidFile = join(dirname(fileURLToPath(import.meta.url)), '..', '.pids', String(process.pid))
appendFileSync(marker + '.pids', '${version} ' + existsSync(pidFile) + '\\n')
${
  swapTo
    ? `const prefix = process.env.IRSIM_PREFIX
symlinkSync('${swapTo}', join(prefix, '.swap'))
renameSync(join(prefix, '.swap'), join(prefix, 'current'))`
    : ''
}
process.exit(${exitCode})
`

const makeVersion = (prefix: string, version: string, server?: string) => {
  const dir = join(prefix, version)
  mkdirSync(join(dir, 'bin'), { recursive: true })
  cpSync(join(BIN, 'irsim'), join(dir, 'bin', 'irsim'))
  chmodSync(join(dir, 'bin', 'irsim'), 0o755)
  cpSync(join(BIN, 'package.json'), join(dir, 'bin', 'package.json'))
  cpSync(join(BIN, 'lib'), join(dir, 'bin', 'lib'), { recursive: true })
  writeFileSync(join(dir, 'VERSION'), `${version}\n`)
  if (server !== undefined) {
    mkdirSync(join(dir, 'server'))
    writeFileSync(join(dir, 'server', 'server.js'), server)
  }
  return dir
}

const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => done(port))
    })
  })

const run = (command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) =>
  new Promise<number | null>((done) => {
    const child = spawn(command, args, { ...options, stdio: 'ignore' })
    child.on('exit', (code) => done(code))
  })

const runCapture = (command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((done) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += String(chunk)))
    child.stderr.on('data', (chunk) => (stderr += String(chunk)))
    child.on('exit', (status) => done({ status, stdout, stderr }))
  })

describe('launcher restart and update cleanup', () => {
  let dir: string
  let prefix: string
  let project: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'launcher-'))
    prefix = join(dir, 'prefix')
    project = join(dir, 'project')
    mkdirSync(prefix)
    mkdirSync(join(project, 'design'), { recursive: true })
    writeFileSync(join(project, '.irsim.json'), '{"designDir":"design"}\n')
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('restarts into the current version when the server exits with 75', async () => {
    makeVersion(prefix, '1.0.0', serverSource('1.0.0', 75, '1.0.1'))
    makeVersion(prefix, '1.0.1', serverSource('1.0.1', 0, null))
    symlinkSync('1.0.0', join(prefix, 'current'))
    const marker = join(dir, 'marker')
    const port = await freePort()
    const code = await run(
      'node',
      [join(prefix, '1.0.0', 'bin', 'irsim'), 'serve', '--port', String(port), '--design-dir', join(project, 'design')],
      { cwd: project, env: { ...process.env, IRSIM_TEST_MARKER: marker, IRSIM_PORT: '' } },
    )
    expect(code).toBe(0)
    expect(readFileSync(marker, 'utf8')).toBe('1.0.0 1.0.0\n1.0.1 1.0.1\n')
    expect(readFileSync(`${marker}.pids`, 'utf8')).toBe('1.0.0 true\n1.0.1 true\n')
    expect(readlinkSync(join(prefix, 'current'))).toBe('1.0.1')
    for (const version of ['1.0.0', '1.0.1']) {
      expect(readdirSync(join(prefix, version, '.pids'))).toEqual([])
    }
  })

  it('does not restart a source checkout that exits with 75', async () => {
    const root = join(dir, 'checkout')
    makeVersion(dir, 'checkout', serverSource('source', 75, null))
    const marker = join(dir, 'marker')
    const port = await freePort()
    const code = await run(
      'node',
      [join(root, 'bin', 'irsim'), 'serve', '--port', String(port), '--design-dir', join(project, 'design')],
      { cwd: project, env: { ...process.env, IRSIM_TEST_MARKER: marker, IRSIM_PORT: '' } },
    )
    expect(code).toBe(75)
    expect(readFileSync(marker, 'utf8')).toBe('source checkout\n')
    expect(existsSync(join(root, '.pids'))).toBe(false)
  })

  it('update keeps a version directory with a live server and removes the others', () => {
    makeVersion(prefix, '1.0.0')
    makeVersion(prefix, '1.0.1')
    makeVersion(prefix, '0.9.0')
    makeVersion(prefix, '0.8.0')
    symlinkSync('1.0.0', join(prefix, 'current'))
    const dead = spawnSync('true').pid
    mkdirSync(join(prefix, '1.0.1', '.pids'))
    writeFileSync(join(prefix, '1.0.1', '.pids', String(process.pid)), '')
    mkdirSync(join(prefix, '0.9.0', '.pids'))
    writeFileSync(join(prefix, '0.9.0', '.pids', String(dead)), '')
    const stage = join(dir, 'stage')
    mkdirSync(join(stage, 'irsim-1.0.2'), { recursive: true })
    writeFileSync(join(stage, 'irsim-1.0.2', 'VERSION'), '1.0.2\n')
    const archive = join(dir, 'release.tar.gz')
    expect(spawnSync('tar', ['-czf', archive, '-C', stage, 'irsim-1.0.2']).status).toBe(0)
    const asset = `irsim-1.0.2-${process.platform}-${process.arch}.tar.gz`
    const fakeBin = join(dir, 'fake-bin')
    mkdirSync(fakeBin)
    writeFileSync(
      join(fakeBin, 'gh'),
      `#!/bin/sh
if [ "$2" = "view" ]; then echo v1.0.2; exit 0; fi
dir=""
while [ $# -gt 0 ]; do
  if [ "$1" = "--dir" ]; then dir="$2"; fi
  shift
done
cp "${archive}" "$dir/${asset}"
`,
    )
    chmodSync(join(fakeBin, 'gh'), 0o755)
    const result = spawnSync('node', [join(prefix, '1.0.0', 'bin', 'irsim'), 'update'], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH}` },
    })
    expect(result.status, result.stderr).toBe(0)
    expect(readdirSync(prefix).sort()).toEqual(['1.0.0', '1.0.1', '1.0.2', 'current'])
    expect(readlinkSync(join(prefix, 'current'))).toBe('1.0.2')
    expect(existsSync(join(prefix, '1.0.1', '.pids', String(process.pid)))).toBe(true)
  })

  it('restarts into the current build when it was started from another folder', async () => {
    makeVersion(prefix, '1.0.0', serverSource('1.0.0', 75, null))
    makeVersion(prefix, '1.0.0+local.2', serverSource('1.0.0', 0, null))
    symlinkSync('1.0.0+local.2', join(prefix, 'current'))
    const marker = join(dir, 'marker')
    const port = await freePort()
    const code = await run(
      'node',
      [join(prefix, '1.0.0', 'bin', 'irsim'), 'serve', '--port', String(port), '--design-dir', join(project, 'design')],
      { cwd: project, env: { ...process.env, IRSIM_TEST_MARKER: marker, IRSIM_PORT: '' } },
    )
    expect(code).toBe(0)
    expect(readFileSync(marker, 'utf8')).toBe('1.0.0 1.0.0\n1.0.0 1.0.0+local.2\n')
  })

  it('ignores SIGHUP when started detached and still stops on SIGTERM', async () => {
    const readyFile = join(dir, 'ready')
    makeVersion(
      prefix,
      '1.0.0',
      `
import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(readyFile)}, 'ok')
const keep = setInterval(() => {}, 1000)
process.on('SIGTERM', () => { clearInterval(keep); process.exit(0) })
`,
    )
    symlinkSync('1.0.0', join(prefix, 'current'))
    const port = await freePort()
    const child = spawn(
      'node',
      [join(prefix, '1.0.0', 'bin', 'irsim'), 'serve', '--port', String(port), '--design-dir', join(project, 'design')],
      { cwd: project, env: { ...process.env, IRSIM_PORT: '', IRSIM_DETACHED: '1' }, stdio: 'ignore' },
    )
    let exited = false
    const closed = new Promise<number | null>((done) => {
      child.on('exit', (code) => {
        exited = true
        done(code)
      })
    })
    try {
      const deadline = Date.now() + 3_000
      while (!existsSync(readyFile) && Date.now() < deadline) {
        await new Promise((done) => setTimeout(done, 20))
      }
      expect(existsSync(readyFile)).toBe(true)
      child.kill('SIGHUP')
      await new Promise((done) => setTimeout(done, 150))
      expect(exited).toBe(false)
      child.kill('SIGTERM')
      expect(await closed).toBe(0)
    } finally {
      child.kill('SIGKILL')
    }
  })

  it('detaches into the background with --detach and survives the launcher exiting', async () => {
    const pidFile = join(dir, 'detached.pid')
    makeVersion(
      prefix,
      '1.0.0',
      `
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
const server = createServer((req, res) => {
  if (req.url === '/api/health') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, root: process.env.IRSIM_ROOT }))
    return
  }
  res.writeHead(404).end()
})
server.listen(Number(process.env.PORT), '127.0.0.1', () => {
  writeFileSync(${JSON.stringify(pidFile)}, String(process.pid))
})
process.on('SIGTERM', () => server.close(() => process.exit(0)))
`,
    )
    symlinkSync('1.0.0', join(prefix, 'current'))
    const port = await freePort()
    const result = spawnSync(
      'node',
      [
        join(prefix, '1.0.0', 'bin', 'irsim'),
        'serve',
        '--detach',
        '--port',
        String(port),
        '--design-dir',
        join(project, 'design'),
      ],
      { cwd: project, env: { ...process.env, IRSIM_PORT: '', IRSIM_BROWSER: join(project, 'no-browser') }, encoding: 'utf8', timeout: 10_000 },
    )
    let detachedPid = 0
    try {
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain('(detached)')
      expect(result.stderr).toContain('irsim: warning: IRSIM_BROWSER is set to')
      detachedPid = Number(readFileSync(pidFile, 'utf8').trim())
      expect(detachedPid).toBeGreaterThan(0)
      const res = await fetch(`http://127.0.0.1:${port}/api/health`)
      expect(res.ok).toBe(true)
      expect(await res.json()).toMatchObject({ ok: true, root: project })
    } finally {
      if (detachedPid > 0) {
        try {
          process.kill(detachedPid, 'SIGTERM')
        } catch {}
      }
    }
  })

  it('binds to 127.0.0.1 by default and respects .irsim.json host, IRSIM_HOST, and --host overrides', async () => {
    const outFile = join(dir, 'hostname.txt')
    makeVersion(
      prefix,
      '1.0.0',
      `
import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(outFile)}, process.env.HOSTNAME ?? '')
process.exit(0)
`,
    )
    symlinkSync('1.0.0', join(prefix, 'current'))
    const port = await freePort()
    const baseEnv = { ...process.env, IRSIM_PORT: '' }
    delete baseEnv.IRSIM_HOST

    expect(
      await run(
        'node',
        [join(prefix, '1.0.0', 'bin', 'irsim'), 'serve', '--port', String(port), '--design-dir', join(project, 'design')],
        { cwd: project, env: baseEnv },
      ),
    ).toBe(0)
    expect(readFileSync(outFile, 'utf8')).toBe('127.0.0.1')

    writeFileSync(join(project, '.irsim.json'), '{"designDir":"design","host":"0.0.0.0"}\n')
    expect(
      await run(
        'node',
        [join(prefix, '1.0.0', 'bin', 'irsim'), 'serve', '--port', String(port), '--design-dir', join(project, 'design')],
        { cwd: project, env: baseEnv },
      ),
    ).toBe(0)
    expect(readFileSync(outFile, 'utf8')).toBe('0.0.0.0')

    expect(
      await run(
        'node',
        [join(prefix, '1.0.0', 'bin', 'irsim'), 'serve', '--port', String(port), '--design-dir', join(project, 'design')],
        { cwd: project, env: { ...baseEnv, IRSIM_HOST: '127.0.0.1' } },
      ),
    ).toBe(0)
    expect(readFileSync(outFile, 'utf8')).toBe('127.0.0.1')

    expect(
      await run(
        'node',
        [
          join(prefix, '1.0.0', 'bin', 'irsim'),
          'serve',
          '--port',
          String(port),
          '--host',
          '127.0.0.1',
          '--design-dir',
          join(project, 'design'),
        ],
        { cwd: project, env: { ...baseEnv, IRSIM_HOST: '0.0.0.0' } },
      ),
    ).toBe(0)
    expect(readFileSync(outFile, 'utf8')).toBe('127.0.0.1')
  })

  it('reports actual bind host when already running and rejects conflicting host overrides', async () => {
    makeVersion(prefix, '1.0.0', 'process.exit(0)\n')
    symlinkSync('1.0.0', join(prefix, 'current'))
    const mock = createHttpServer((req, res) => {
      if (req.url === '/api/health') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, version: 1, root: project, host: '127.0.0.1', publicHost: 'localhost' }))
        return
      }
      res.writeHead(404)
      res.end()
    })
    await new Promise<void>((done) => mock.listen(0, '127.0.0.1', () => done()))
    const { port } = mock.address() as { port: number }
    const baseEnv = { ...process.env, IRSIM_PORT: '' }
    delete baseEnv.IRSIM_HOST
    const bin = join(prefix, '1.0.0', 'bin', 'irsim')
    try {
      const reuse = await runCapture(
        'node',
        [bin, 'serve', '--port', String(port), '--design-dir', join(project, 'design')],
        { cwd: project, env: baseEnv },
      )
      expect(reuse.status).toBe(0)
      expect(reuse.stdout).toContain(`http://localhost:${port} (already running on 127.0.0.1)`)

      const sameHost = await runCapture(
        'node',
        [bin, 'serve', '--port', String(port), '--host', '127.0.0.1', '--design-dir', join(project, 'design')],
        { cwd: project, env: baseEnv },
      )
      expect(sameHost.status).toBe(0)
      expect(sameHost.stdout).toContain(`(already running on 127.0.0.1)`)

      const conflictFlag = await runCapture(
        'node',
        [bin, 'serve', '--port', String(port), '--host', '0.0.0.0', '--design-dir', join(project, 'design')],
        { cwd: project, env: baseEnv },
      )
      expect(conflictFlag.status).toBe(1)
      expect(conflictFlag.stderr).toContain(`already running on 127.0.0.1:${port}`)
      expect(conflictFlag.stderr).toContain('requested 0.0.0.0')
      expect(conflictFlag.stderr).toContain('stop the running server')

      const conflictEnv = await runCapture(
        'node',
        [bin, 'serve', '--port', String(port), '--design-dir', join(project, 'design')],
        { cwd: project, env: { ...baseEnv, IRSIM_HOST: '0.0.0.0' } },
      )
      expect(conflictEnv.status).toBe(1)
      expect(conflictEnv.stderr).toContain(`already running on 127.0.0.1:${port}`)
      expect(conflictEnv.stderr).toContain('requested 0.0.0.0')
    } finally {
      await new Promise<void>((done) => mock.close(() => done()))
    }
  })

  it('probes IRSIM_PORT and rejects --host 127.0.0.1 when a 0.0.0.0 listener is already running', async () => {
    makeVersion(prefix, '1.0.0', 'process.exit(0)\n')
    symlinkSync('1.0.0', join(prefix, 'current'))
    const mock = createHttpServer((req, res) => {
      if (req.url === '/api/health') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, version: 1, root: project, host: '0.0.0.0', publicHost: 'localhost' }))
        return
      }
      res.writeHead(404)
      res.end()
    })
    await new Promise<void>((done) => mock.listen(0, '0.0.0.0', () => done()))
    const { port } = mock.address() as { port: number }
    const envWithPort = { ...process.env, IRSIM_PORT: String(port) }
    delete envWithPort.IRSIM_HOST
    const bin = join(prefix, '1.0.0', 'bin', 'irsim')
    try {
      const conflict = await runCapture(
        'node',
        [bin, 'serve', '--host', '127.0.0.1', '--design-dir', join(project, 'design')],
        { cwd: project, env: envWithPort },
      )
      expect(conflict.status).toBe(1)
      expect(conflict.stderr).toContain(`already running on 0.0.0.0:${port}`)
      expect(conflict.stderr).toContain('requested 127.0.0.1')
      expect(conflict.stderr).toContain('stop the running server')
    } finally {
      await new Promise<void>((done) => mock.close(() => done()))
    }
  })

  it('rejects IRSIM_PORT when it points to another project on the same host and sends no restart', async () => {
    makeVersion(prefix, '1.0.0', 'process.exit(0)\n')
    symlinkSync('1.0.0', join(prefix, 'current'))
    const otherProject = join(dir, 'other-project')
    mkdirSync(otherProject, { recursive: true })
    let restartRequested = false
    const mock = createHttpServer((req, res) => {
      if (req.url === '/api/health') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, version: 1, root: otherProject, host: '127.0.0.1', publicHost: 'localhost' }))
        return
      }
      if (req.url?.startsWith('/api/update')) {
        restartRequested = true
      }
      res.writeHead(404)
      res.end()
    })
    await new Promise<void>((done) => mock.listen(0, '127.0.0.1', () => done()))
    const { port } = mock.address() as { port: number }
    const envWithPort = { ...process.env, IRSIM_PORT: String(port) }
    delete envWithPort.IRSIM_HOST
    const bin = join(prefix, '1.0.0', 'bin', 'irsim')
    try {
      const result = await runCapture(
        'node',
        [bin, 'serve', '--design-dir', join(project, 'design')],
        { cwd: project, env: envWithPort },
      )
      expect(result.status).toBe(1)
      expect(result.stderr).toContain(`port ${port} is already serving another project`)
      expect(restartRequested).toBe(false)
    } finally {
      await new Promise<void>((done) => mock.close(() => done()))
    }
  })
})
