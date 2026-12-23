import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime'
import { createRef } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { compile } from 'tailwindcss'
import { describe, expect, it } from 'vitest'
import { Camera } from '../src/canvas/camera'
import { Composer } from '../src/canvas/comments/composer'
import { layoutOf } from '../src/canvas/geometry'
import { Toast } from '../src/canvas/toast'
import { ViewControls } from '../src/canvas/view-controls'

const tokens = readFileSync(join(import.meta.dirname, '../src/app/canvas-layers.css'), 'utf8')

/** The z-index that the classes of the first element matching `tag` compile to. An element with none has 0. */
async function layerOf(html: string, tag: RegExp): Promise<number> {
  const classes = html.match(tag)?.[0].match(/class="([^"]*)"/)?.[1]
  if (classes === undefined) throw new Error(`no element matches ${tag}`)
  const css = (await compile(`${tokens}\n@tailwind utilities;`)).build(classes.split(' '))
  const value = css.match(/z-index: ([^;]+);/)?.[1]
  const token = value?.match(/^var\((.+)\)$/)?.[1]
  return Number((token ? css.match(new RegExp(`${token}: ([^;]+);`))?.[1] : value) ?? 0)
}

const camera = new Camera(() => {})
const none = () => {}
const composer = renderToStaticMarkup(
  <SearchParamsContext value={new URLSearchParams()}>
    <Composer
      camera={camera}
      boards={[]}
      pick={{
        board: 'Home',
        file: 'design/Home.html',
        line: 1,
        element: { tag: 'p', text: '' },
        rect: { x: 0, y: 0, width: 10, height: 10 },
      }}
      page="demo"
      controls={createRef()}
      onSave={async () => {}}
      onSent={none}
      onCancel={none}
    />
  </SearchParamsContext>,
)
const controls = renderToStaticMarkup(
  <ViewControls
    camera={camera}
    layout={layoutOf([])}
    sections={[]}
    k={1}
    actions={{ zoomTo: none, zoomStep: none, fit: none }}
    selected={[]}
    onFitSelection={none}
    minimap
    onToggleMinimap={none}
    queued={1}
  />,
)

describe('canvas layers', () => {
  it('draws the comment composer above the minimap and the zoom bar, and a toast above both', async () => {
    const panel = await layerOf(composer, /<div[^>]*aria-label="New comment"[^>]*>/)
    expect(panel).toBeGreaterThan(await layerOf(controls, /^<div[^>]*>/))
    expect(await layerOf(renderToStaticMarkup(<Toast message="Saved" />), /^<div[^>]*>/)).toBeGreaterThan(panel)
  })
})
