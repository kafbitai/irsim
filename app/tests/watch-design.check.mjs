// Runs on plain Node, because the test runner has its own fs.watch: node app/tests/watch-design.check.mjs
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { watchDesign } from '../src/lib/watch-design.mjs'

const root = mkdtempSync(join(tmpdir(), 'watch-design-'))
const design = join(root, 'design')
const canvas = join(design, 'canvas.json')
let seen = []
let replaced = 0

const atomic = (file, text) => {
  writeFileSync(`${file}.1.tmp`, text)
  renameSync(`${file}.1.tmp`, file)
}
const step = async (name, run, expected) => {
  await sleep(60)
  seen = []
  replaced = 0
  run()
  const end = Date.now() + 3000
  const met = () => (expected === 'replaced' ? replaced > 0 : seen.some((file) => file.replaceAll('\\', '/').startsWith(expected)))
  while (!met() && Date.now() < end) await sleep(10)
  assert.ok(met(), `${process.version}: ${name} was not reported`)
}

mkdirSync(design)
writeFileSync(canvas, '0')
writeFileSync(join(design, 'Home.html'), '0')
const stop = watchDesign(design, (file) => seen.push(file), () => (replaced += 1))
try {
  for (const round of [1, 2, 3]) {
    await step(`save ${round}`, () => atomic(canvas, `save ${round}`), 'canvas.json')
    await step(`write in place ${round}`, () => writeFileSync(canvas, `edit ${round}`), 'canvas.json')
    await step(`atomic outside edit ${round}`, () => atomic(canvas, `atomic ${round}`), 'canvas.json')
  }
  await step('canvas.json deleted', () => rmSync(canvas), 'canvas.json')
  await step('canvas.json created again', () => writeFileSync(canvas, 'back'), 'canvas.json')
  await step('write after the new file', () => writeFileSync(canvas, 'again'), 'canvas.json')
  await step('board replaced', () => atomic(join(design, 'Home.html'), '1'), 'Home.html')
  await step('board written after that', () => writeFileSync(join(design, 'Home.html'), '2'), 'Home.html')
  await step('new board', () => writeFileSync(join(design, 'New.html'), '1'), 'New.html')

  const shared = join(design, 'shared')
  await step('shared folder created', () => mkdirSync(shared), 'shared')
  await step('shared file', () => writeFileSync(join(shared, 'a.css'), '1'), 'shared/a.css')
  await step('shared file replaced', () => atomic(join(shared, 'a.css'), '2'), 'shared/a.css')
  await step('shared file written after that', () => writeFileSync(join(shared, 'a.css'), '3'), 'shared/a.css')
  await step('folder in shared', () => mkdirSync(join(shared, 'deep', 'er'), { recursive: true }), 'shared/deep')
  await step('file in a folder in shared', () => writeFileSync(join(shared, 'deep', 'er', 'b.js'), '1'), 'shared/deep/er/b.js')
  await step('shared folder created again', () => {
    rmSync(shared, { recursive: true })
    mkdirSync(shared)
  }, 'shared')
  await step('file in the new shared folder', () => writeFileSync(join(shared, 'c.css'), '1'), 'shared/c.css')

  await step('design folder created again at once', () => {
    rmSync(design, { recursive: true })
    mkdirSync(design)
    writeFileSync(canvas, '1')
  }, 'replaced')
  await step('write in the new folder', () => writeFileSync(canvas, '2'), 'canvas.json')
  rmSync(design, { recursive: true })
  await sleep(300)
  await step('design folder created again later', () => {
    mkdirSync(design)
    writeFileSync(canvas, '1')
  }, 'replaced')
  await step('save in that folder', () => atomic(canvas, '2'), 'canvas.json')
  await step('write in that folder', () => writeFileSync(canvas, '3'), 'canvas.json')
} finally {
  stop()
  rmSync(root, { recursive: true, force: true })
}
console.log(`${process.version}: every change was reported`)
