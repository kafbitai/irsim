import { frameDocument } from './frame-document.js'

/** A deployment without the file answers with a 404 that the browser may keep, so a later one that has the file again needs a second look. */
const read = async (url) => {
  const response = await fetch(url)
  const found = response.ok ? response : await fetch(url, { cache: 'reload' })
  if (!found.ok) throw new Error(`${url}: ${found.status}`)
  return found.text()
}

/** Opening the document before it ended would end its request, and the browser would keep only a part of it. */
const loaded = document.readyState === 'complete' ? undefined : new Promise((resolve) => addEventListener('load', resolve, { once: true }))

const show = async () => {
  const { store, boards, frames, modules, css, runtime } = JSON.parse(document.getElementById('irsim-frames').textContent)
  const board = new URLSearchParams(location.search).get('board') ?? ''
  const { file = board, props } = Object.hasOwn(frames, board) ? frames[board] : {}
  if (!Object.hasOwn(boards, file)) throw new Error(`This version has no board named ${board}`)
  const names = new Set([file])
  for (const name of names) for (const used of boards[name]?.uses ?? []) names.add(used)
  const found = [...names].filter((name) => boards[name])
  const sources = Object.fromEntries(await Promise.all(found.map(async (name) => [name, await read(`${store}${boards[name].src}`)])))
  const { [file]: source, ...imports } = sources
  const html = frameDocument({
    source,
    board,
    file,
    props,
    imports,
    missing: [...names].filter((name) => !boards[name]),
    modules,
    css: css && (css.startsWith('./') ? css : `${store}${css}`),
    runtime: `${store}${runtime}`,
  })
  await loaded
  document.open()
  document.write(html)
  document.close()
}

show().catch((error) => {
  document.body.textContent = String(error.message)
  parent.postMessage({ type: 'error', details: { message: String(error.message) } }, '*')
})
