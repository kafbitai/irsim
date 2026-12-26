import { frameDocument } from './frame-document.js'

/** The source of a board: a file of `src/`, or the root source of a frame of the new version. */
const sourceOf = async (path) => {
  const response = await fetch(`../../${path}`)
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  const text = await response.text()
  if (!path.endsWith('.html')) return text
  return new DOMParser().parseFromString(text, 'text/html').getElementById('irsim-root').content.textContent
}

const show = async () => {
  const { boards, frames, modules, css } = JSON.parse(document.getElementById('irsim-old').textContent)
  const name = new URLSearchParams(location.search).get('board') ?? ''
  if (!Object.hasOwn(frames, name)) throw new Error(`The old version has no changed board named ${name}`)
  const { file = name, props } = frames[name]
  const names = new Set([file])
  for (const next of names) for (const used of boards[next]?.uses ?? []) names.add(used)
  names.delete(file)
  const imports = {}
  const missing = []
  for (const used of names) {
    if (boards[used]) imports[used] = `../../${boards[used].src}`
    else missing.push(used)
  }
  const source = await sourceOf(boards[file].src)
  const html = frameDocument({ source, board: name, file, props, imports, missing, modules, css, runtime: '../../runtime/support.js' })
  document.open()
  document.write(html)
  document.close()
}

show().catch((error) => {
  document.body.textContent = String(error.message)
  parent.postMessage({ type: 'error', details: { message: String(error.message) } }, '*')
})
