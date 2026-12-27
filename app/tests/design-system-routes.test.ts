import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as components from '../src/app/api/design-system/components/route'
import * as duplicates from '../src/app/api/design-system/duplicates/route'
import { GET as preview } from '../src/app/api/design-system/duplicates/preview/route'
import * as rules from '../src/app/api/design-system/rules/route'
import * as skills from '../src/app/api/design-system/skills/route'
import type { RulesData } from '../src/canvas/design-system/rules-tab'
import type { ComponentsOverview, DesignRule } from '../src/lib/design-system'
import type { DuplicatesOverview } from '../src/lib/duplicates'

let root: string
let design: string
const saved = { design: process.env.IRSIM_DESIGN_DIR, root: process.env.IRSIM_ROOT }

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'irsim-ds-routes-'))
  design = join(root, 'design')
  mkdirSync(design)
  process.env.IRSIM_DESIGN_DIR = design
  process.env.IRSIM_ROOT = root
})
afterEach(() => {
  for (const [key, value] of [['IRSIM_DESIGN_DIR', saved.design], ['IRSIM_ROOT', saved.root]] as const) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  rmSync(root, { recursive: true, force: true })
})

const request = (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost/api/design-system/${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { 'content-type': 'application/json', ...headers },
  })
const json = async <T>(response: Response | Promise<Response>) => (await (await response).json()) as T

const board = (name: string, body = '<p>x</p>', props = '{}') =>
  writeFileSync(
    join(design, `${name}.html`),
    `<board><div><h1>${name}</h1>${body}</div></board><script type="text/x-board" data-props='${props}'></script>`,
  )
const at = (name: string, section?: string, more = {}) => ({
  name, title: name, x: 0, y: 0, width: 300, height: 200, ...(section ? { section } : {}), ...more,
})
const canvas = (pages: unknown[]) =>
  writeFileSync(join(design, 'canvas.json'), JSON.stringify({ version: 1, pages }))

const library = () => {
  board('Pill', '<b>x</b>', '{"tone":{"editor":"enum","options":["ok","bad"]},"label":{"editor":"text"},"$preview":{}}')
  board('Card')
  board('Home', '<import name="Pill"></import>')
  canvas([
    {
      id: 'app',
      title: 'App',
      sections: [
        { id: 'controls', title: 'Controls' },
        { id: 'design-system', title: 'Design system page' },
      ],
      boards: [at('Pill', 'controls'), at('Card', 'controls'), at('Home', 'design-system')],
    },
  ])
}

describe('components', () => {
  test('a section that only mentions the design system is not the library until it is chosen', async () => {
    library()
    expect((await json<ComponentsOverview>(components.GET())).components).toEqual([])
    const data = await json<ComponentsOverview>(
      components.PATCH(request('components', 'PATCH', { sections: ['app/controls'] })),
    )
    expect(data.components.map((one) => one.name)).toEqual(['Pill', 'Card'])
    expect(data.components[0]).toMatchObject({
      group: 'Controls',
      props: [{ name: 'tone', values: 'ok, bad' }, { name: 'label', values: 'text' }],
      usedBy: [{ name: 'Home', pageId: 'app', pageTitle: 'App' }],
    })
    expect(await json<ComponentsOverview>(components.GET())).toEqual(data)
  })

  test('a section with the usual name is the library with its sub-sections', async () => {
    board('Pill')
    canvas([
      {
        id: 'app',
        title: 'App',
        sections: [{ id: 'c', title: 'Components' }, { id: 'small', title: 'Small', parent: 'c' }],
        boards: [at('Pill', 'small')],
      },
    ])
    const data = await json<ComponentsOverview>(components.GET())
    expect(data.components.map((one) => one.group)).toEqual(['Small'])
  })

  test('choosing refuses an unknown section, another origin and a list that is not text', async () => {
    library()
    const patch = async (body: unknown, headers = {}) =>
      (await components.PATCH(request('components', 'PATCH', body, headers))).status
    expect(await patch({ sections: ['app/gone'] })).toBe(400)
    expect(await patch({ sections: [1] })).toBe(400)
    expect(await patch({ sections: [] }, { origin: 'https://evil.example' })).toBe(403)
    expect(existsSync(join(design, 'design-system.json'))).toBe(false)
  })

  test('a new component goes to the section asked for, and to a new section that then counts', async () => {
    library()
    await components.PATCH(request('components', 'PATCH', { sections: [] }))
    const make = (body: unknown) => components.POST(request('components', 'POST', body))
    const created = await make({ name: 'Badge', title: 'Badge', section: 'app/controls' })
    expect(created.status).toBe(201)
    const data = await json<ComponentsOverview & { created: { pageId: string } }>(created)
    expect(data.created.pageId).toBe('app')
    expect(data.components.map((one) => one.name)).toContain('Badge')
    expect((await make({ name: 'Other', section: 'app/gone' })).status).toBe(400)
    expect(existsSync(join(design, 'Other.html'))).toBe(false)
    const fresh = await json<ComponentsOverview>(make({ name: 'Avatar' }))
    expect(fresh.components.find((one) => one.name === 'Avatar')?.groupKey).toBe('design-system/components')
  })

  test('a broken canvas.json or settings file answers with the file to fix', async () => {
    writeFileSync(join(design, 'canvas.json'), '{broken')
    const response = await components.GET()
    expect(response.status).toBe(422)
    expect((await json<{ error: string }>(response)).error).toContain('design/canvas.json')
    library()
    writeFileSync(join(design, 'design-system.json'), '{"sections":[4]}')
    expect((await json<{ error: string }>(components.GET())).error).toContain('design/design-system.json')
  })
})

describe('duplicates', () => {
  const PILL = '<button class="b">Settings</button>'

  test('ignore hides an element, restore returns it, and the chosen sections stay', async () => {
    library()
    await components.PATCH(request('components', 'PATCH', { sections: ['app/controls'] }))
    board('Orders', PILL)
    board('Team', PILL)
    const id = (await json<DuplicatesOverview>(duplicates.GET())).duplicates[0]?.id ?? ''
    const set = (ignored: boolean) =>
      json<DuplicatesOverview>(duplicates.PATCH(request('duplicates', 'PATCH', { id, ignored })))
    expect(await set(true)).toMatchObject({ duplicates: [], ignored: [{ id }] })
    expect(await set(false)).toMatchObject({ duplicates: [{ id }], ignored: [] })
    expect(JSON.parse(readFileSync(join(design, 'design-system.json'), 'utf8')).sections).toEqual([
      'app/controls',
    ])
  })

  test('ignore refuses another origin and an id that is not one', async () => {
    const patch = async (body: unknown, headers = {}) =>
      (await duplicates.PATCH(request('duplicates', 'PATCH', body, headers))).status
    expect(await patch({ id: 'x', ignored: true })).toBe(400)
    expect(await patch({ id: 'a'.repeat(16) })).toBe(400)
    expect(await patch({ id: 'a'.repeat(16), ignored: true }, { origin: 'https://evil.example' })).toBe(403)
  })

  test('the preview refuses every script of a board', async () => {
    board('Orders', PILL)
    board('Team', PILL)
    const id = (await json<DuplicatesOverview>(duplicates.GET())).duplicates[0]?.id ?? ''
    const response = await preview(request(`duplicates/preview?id=${id}&theme=dark`))
    const policy = response.headers.get('content-security-policy') ?? ''
    expect(policy).toContain("default-src 'none'")
    expect(policy).toContain('sandbox allow-scripts')
    expect(policy).not.toContain('allow-same-origin')
    expect(policy).toMatch(/script-src 'nonce-[^']+'(?:;|$)/)
    expect((await preview(request('duplicates/preview?id=nope'))).status).toBe(404)
  })
})

describe('rules', () => {
  type Data = { rules: DesignRule[]; rule: DesignRule; index: number }
  const post = (body: unknown) => rules.POST(request('rules', 'POST', body))

  test('a checked rule names the boards that break it with the page that opens them', async () => {
    const raw = '<style>.r{--ink:#14161a}</style><p style="color: #14161a">x</p>'
    board('Home', raw)
    board('Loose', raw)
    canvas([{ id: 'app', title: 'App', boards: [at('HomeFrame', undefined, { board: 'Home', title: 'Home page' })] }])
    const boards = async () =>
      (await json<RulesData>(rules.GET())).statuses.find((one) => one.ruleId === 'use-design-tokens-only')?.boards
    expect(await boards()).toEqual([
      { name: 'HomeFrame', title: 'Home page', pageId: 'app', pageTitle: 'App' },
      { name: 'Loose', title: 'Loose' },
    ])
    writeFileSync(join(design, 'canvas.json'), '{broken')
    expect((await boards())?.map((one) => one.name)).toEqual(['Home', 'Loose'])
  })

  test('undo puts a deleted rule back in its place with its values', async () => {
    const before = (await json<Data>(rules.GET())).rules
    const gone = await json<Data>(rules.DELETE(request(`rules?id=${before[1]?.id}`, 'DELETE')))
    expect(gone.rules).toHaveLength(before.length - 1)
    const undo = { action: 'restore', rule: gone.rule, index: gone.index }
    expect((await json<Data>(post(undo))).rules).toEqual(before)
    expect((await post(undo)).status).toBe(409)
    expect((await post({ ...undo, rule: { id: 'x' } })).status).toBe(400)
    expect((await post({ ...undo, index: -1 })).status).toBe(400)
    expect((await rules.DELETE(request('rules?id=nope', 'DELETE'))).status).toBe(404)
  })

  test('an edit keeps the fields the dialog does not show', async () => {
    const rule = {
      id: 'r', title: 'R', category: 'Layout', severity: 'error', enforcement: 'auto-lint',
      enabled: true, description: 'd', lintCode: 'board-rect',
    }
    writeFileSync(join(design, 'rules.json'), JSON.stringify({ version: 1, rules: [rule] }))
    const patch = (body: unknown) => rules.PATCH(request('rules', 'PATCH', body))
    const edited = await json<Data>(patch({ id: 'r', title: 'New', severity: 'warning' }))
    expect(edited.rules).toEqual([{ ...rule, title: 'New', severity: 'warning' }] as DesignRule[])
    expect((await patch({ id: 'r', title: ' ' })).status).toBe(400)
  })

  test('the starter rules fill an empty list once', async () => {
    writeFileSync(join(design, 'rules.json'), '{"version":1,"rules":[]}')
    expect((await json<Data>(post({ action: 'add-starters' }))).rules).toHaveLength(5)
    expect((await json<Data>(post({ action: 'add-starters' }))).rules).toHaveLength(5)
  })

  test('a broken rules.json refuses every change and stays as it was', async () => {
    const file = join(design, 'rules.json')
    writeFileSync(file, '{broken')
    const answers = await Promise.all([
      rules.GET(),
      post({ title: 'X' }),
      post({ action: 'add-starters' }),
      rules.PATCH(request('rules', 'PATCH', { id: 'x' })),
      rules.DELETE(request('rules?id=x', 'DELETE')),
    ])
    expect(answers.map((one) => one.status)).toEqual([422, 422, 422, 422, 422])
    expect(readFileSync(file, 'utf8')).toBe('{broken')
  })
})

describe('skills', () => {
  const TEXT = '---\nname: Table layouts\ndescription: Columns.\n---\n\n# Tables\n'
  const post = (body: unknown) => skills.POST(request('skills', 'POST', body))
  const file = () => join(root, '.agents/skills/table-layouts/SKILL.md')

  test('find shows the text without saving, and the import saves that text', async () => {
    mkdirSync(join(root, 'mine'))
    writeFileSync(join(root, 'mine/SKILL.md'), TEXT)
    const { found } = await json<{ found: { name: string; title: string; content: string } }>(
      post({ action: 'find', mode: 'local', value: 'mine' }),
    )
    expect(found).toMatchObject({ name: 'table-layouts', title: 'Table layouts', content: TEXT })
    expect(existsSync(file())).toBe(false)
    writeFileSync(join(root, 'mine/SKILL.md'), '# Changed since')
    await post({ action: 'import', mode: 'paste', value: found.content, name: found.name })
    expect(readFileSync(file(), 'utf8')).toBe(TEXT)
    const again = await post({ action: 'find', mode: 'paste', value: TEXT })
    expect(again.status).toBe(400)
    expect((await json<{ error: string }>(again)).error).toContain('already exists')
  })

  test('undo writes a removed skill back byte for byte and does not overwrite a new one', async () => {
    mkdirSync(join(root, '.agents/skills/table-layouts'), { recursive: true })
    writeFileSync(file(), '\n# No newline at the end')
    writeFileSync(join(root, '.agents/skills/table-layouts/notes.md'), 'mine')
    const { removed } = await json<{ removed: { name: string; content: string } }>(
      skills.DELETE(request('skills?name=table-layouts', 'DELETE')),
    )
    expect(existsSync(file())).toBe(false)
    expect(existsSync(join(root, '.agents/skills/table-layouts/notes.md'))).toBe(true)
    const undo = { action: 'restore', name: removed.name, content: removed.content }
    expect((await post(undo)).status).toBe(201)
    expect(readFileSync(file(), 'utf8')).toBe('\n# No newline at the end')
    expect((await post(undo)).status).toBe(400)
  })

  test('undo keeps the guards of an import', async () => {
    const restore = async (name: string) =>
      (await post({ action: 'restore', name, content: '# x' })).status
    expect(await restore('../evil')).toBe(400)
    expect(await restore('irsim-design')).toBe(400)
    const outside = mkdtempSync(join(tmpdir(), 'irsim-ds-out-'))
    mkdirSync(join(root, '.agents/skills'), { recursive: true })
    symlinkSync(outside, join(root, '.agents/skills/linked'))
    expect(await restore('linked')).toBe(400)
    expect(existsSync(join(outside, 'SKILL.md'))).toBe(false)
    rmSync(outside, { recursive: true })
  })

  test('a skill can be read before it is installed, and a linked one cannot be removed', async () => {
    const read = (query: string) => skills.GET(request(`skills?${query}`))
    const text = await json<{ content: string }>(read('suggested=component-library'))
    expect(text.content).toContain('# Component patterns')
    expect((await read('name=component-library')).status).toBe(404)
    expect((await read('name=../../etc')).status).toBe(404)
    expect((await json<{ content: string }>(read('name=irsim-design'))).content).toContain('canvas.json')
    mkdirSync(join(root, 'elsewhere'))
    writeFileSync(join(root, 'elsewhere/SKILL.md'), '# Linked')
    mkdirSync(join(root, '.agents/skills'), { recursive: true })
    symlinkSync(join(root, 'elsewhere'), join(root, '.agents/skills/linked'))
    const { installed } = await json<{ installed: { name: string; removable: boolean }[] }>(skills.GET())
    expect(installed.find((one) => one.name === 'linked')?.removable).toBe(false)
  })
})
