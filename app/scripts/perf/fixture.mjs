// Writes a design folder with pages of 20, 100 and 300 boards in nested sections.
// Usage: bun app/scripts/perf/fixture.mjs <dir> [sizes]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const WIDTH = 800
const HEIGHT = 600
const GAP = 80
const PER_SUB = 10
const COLUMNS = 5
const SUBS_PER_TOP = 2
const TOPS_PER_ROW = 2

const board = (title, body) => `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<board>
<helmet>
<style>body{margin:0;font-family:sans-serif}.row{display:flex;gap:12px;padding:12px;border-bottom:1px solid #ddd}.dot{width:32px;height:32px;border-radius:16px;background:#89a}</style>
</helmet>
<div dir="ltr" lang="en" style="width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;background:#fff;color:#111">
${body}
</div>
</board>
<script type="text/x-board" data-props='{"$preview":{"width":${WIDTH},"height":${HEIGHT}}}'>
class Component extends BoardLogic {
  renderVals() {
    return {}
  }
}
</script>
</body>
</html>
`

const rows = (name) =>
  Array.from(
    { length: 8 },
    (_, i) => `<div class="row"><span class="dot"></span><span>${name} row ${i + 1}</span></div>`,
  ).join('\n')

export function writeFixture(dir, sizes = [20, 100, 300]) {
  // Files are overwritten in place: removing the folder would end the running server's file watch.
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'PerfPart.html'), board('Perf part', '<div class="row">Shared part</div>'))
  const pages = sizes.map((size) => {
    const sections = []
    const boards = []
    const subWidth = COLUMNS * (WIDTH + GAP) + GAP
    const subHeight = Math.ceil(PER_SUB / COLUMNS) * (HEIGHT + GAP) + GAP
    const topWidth = subWidth + 2 * GAP
    const topHeight = SUBS_PER_TOP * (subHeight + 2 * GAP)
    for (let index = 0; index < size; index += 1) {
      const sub = Math.floor(index / PER_SUB)
      const top = Math.floor(sub / SUBS_PER_TOP)
      const topId = `s${top}`
      const subId = `s${top}-${sub % SUBS_PER_TOP}`
      if (!sections.some((s) => s.id === topId)) sections.push({ id: topId, title: `Flow ${top + 1}` })
      if (!sections.some((s) => s.id === subId)) {
        sections.push({ id: subId, title: `Step ${sub + 1}`, parent: topId })
      }
      const name = `P${size}B${String(index + 1).padStart(3, '0')}`
      const column = index % COLUMNS
      const row = Math.floor((index % PER_SUB) / COLUMNS)
      boards.push({
        name,
        title: `Board ${index + 1}`,
        x: (top % TOPS_PER_ROW) * (topWidth + 4 * GAP) + GAP + column * (WIDTH + GAP),
        y:
          Math.floor(top / TOPS_PER_ROW) * (topHeight + 4 * GAP) +
          (sub % SUBS_PER_TOP) * (subHeight + 2 * GAP) +
          row * (HEIGHT + GAP),
        width: WIDTH,
        height: HEIGHT,
        section: subId,
      })
      const part = index % 5 === 0 ? '<import name="PerfPart" hint-size="800px,60px"></import>' : ''
      writeFileSync(join(dir, `${name}.html`), board(name, `${part}\n${rows(name)}`))
    }
    return { id: `perf-${size}`, title: `Perf ${size}`, sections, boards }
  })
  const overrides = { colors: {}, radius: {}, type: {} }
  writeFileSync(
    join(dir, 'canvas.json'),
    `${JSON.stringify({ version: 1, pages, overrides, bindings: {} }, null, 2)}\n`,
  )
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [dir, sizes] = process.argv.slice(2)
  if (!dir) throw new Error('usage: fixture.mjs <dir> [20,100,300]')
  writeFixture(dir, sizes ? sizes.split(',').map(Number) : undefined)
}
