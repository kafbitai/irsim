// Checks a good and a bad board with the production server, after `bun run build`: node app/tests/production-check.check.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const app = resolve(import.meta.dirname, '..')
const standalone = join(app, '.next', 'standalone')
const root = mkdtempSync(join(tmpdir(), 'production-check-'))
const design = join(root, 'design')
cpSync(join(app, 'tests', 'fixtures', 'design-checks'), design, { recursive: true })
cpSync(join(app, 'public'), join(standalone, 'public'), { recursive: true })

const port = await new Promise((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => done(port))
  })
})
const server = spawn(process.execPath, [join(standalone, 'server.js')], {
  cwd: standalone,
  env: {
    ...process.env,
    PORT: String(port),
    HOSTNAME: '127.0.0.1',
    IRSIM_ROOT: root,
    IRSIM_DESIGN_DIR: design,
    IRSIM_DATA_DIR: join(root, '.irsim'),
  },
  stdio: 'inherit',
})

const check = async (board) => {
  const response = await fetch(`http://127.0.0.1:${port}/api/boards/${board}/check`, {
    method: 'POST',
    signal: AbortSignal.timeout(60_000),
  })
  const body = await response.json()
  assert.equal(response.status, 200, `${board}: ${JSON.stringify(body)}`)
  return body[0]
}

try {
  const end = Date.now() + 30_000
  while (!(await fetch(`http://127.0.0.1:${port}/api/health`).then((one) => one.ok, () => false))) {
    assert.ok(server.exitCode === null && Date.now() < end, 'the production server did not start')
    await sleep(100)
  }

  const good = await check('CleanBoard')
  assert.deepEqual({ ok: good.ok, errors: good.errors, warnings: good.warnings }, { ok: true, errors: [], warnings: [] })
  assert.ok(good.screenshot, 'the good board has no screenshot')

  const bad = await check('EnglishMistakes')
  assert.equal(bad.ok, false)
  assert.deepEqual(bad.errors, [])
  assert.deepEqual(
    [...new Set(bad.warnings.map((line) => line.split(':')[0]))].sort(),
    ['control-name', 'disabled-not-marked', 'focus-visible', 'font-count', 'tap-size', 'text-contrast', 'text-cut'],
  )
  console.log('The production build checks boards.')
} finally {
  server.kill()
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
