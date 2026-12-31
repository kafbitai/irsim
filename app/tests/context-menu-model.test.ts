import { describe, expect, it } from 'vitest'
import { canvasMenuGroups, menuGroups, offlineGroups } from '../src/canvas/context-menu-model'

const boards = [
  { name: 'A', interactive: true },
  { name: 'B' },
  { name: 'C', section: 's1' },
  { name: 'D', section: 's1' },
  { name: 'V', variantOf: 'A' },
]
const sections = [{ id: 's1', title: 'One' }]

const ids = (groups: ReturnType<typeof menuGroups>) => groups.map((group) => group.map((i) => i.id))
const run = (over: Partial<Parameters<typeof menuGroups>[0]>) =>
  menuGroups({
    names: ['A'],
    boards,
    sections,
    connected: true,
    wholeSection: null,
    ...over,
  })

describe('menuGroups', () => {
  it('lists the items of one frame', () => {
    const groups = run({})
    expect(ids(groups)).toEqual([['ask-agent', 'variants', 'council'], ['play', 'comment', 'changes'], ['section', 'copy']])
    expect(groups[2]?.[1]?.children?.map((item) => item.label)).toEqual([
      'Copy frame name',
      'Copy as image',
      'Copy as HTML',
    ])
    expect(groups[2]?.[0]?.children?.map((item) => item.id)).toEqual(['create-section'])
  })

  it('disables Copy as HTML until the source is loaded, so the click can copy at once', () => {
    const html = (sourceLoading: boolean) =>
      run({ sourceLoading })[2]?.[1]?.children?.find((item) => item.id === 'copy-html')
    expect(html(true)).toMatchObject({ disabled: true, busy: true })
    expect(html(false)?.disabled).toBeUndefined()
  })

  it('keeps Ask the agent disabled and hides Generate variants with no session', () => {
    const groups = run({ connected: false })
    expect(ids(groups)).toEqual([['ask-agent', 'council'], ['play', 'comment', 'changes'], ['section', 'copy']])
    expect(groups[0]?.[0]?.disabled).toBe(true)
    expect(run({})[0]?.[0]?.disabled).toBe(false)
  })

  it('hides Play for a board that is not interactive', () => {
    expect(ids(run({ names: ['C'] }))[1]).toEqual(['comment', 'changes'])
  })

  it('hides Generate variants on a variant board', () => {
    expect(ids(run({ names: ['V'] }))[0]).toEqual(['ask-agent', 'council'])
  })

  it('offers Remove from section for a frame in a section', () => {
    const groups = run({ names: ['C'] })
    expect(groups[2]?.[0]?.children?.map((item) => item.id)).toEqual(['remove-from-section'])
  })

  it('lists several frames with no section', () => {
    const groups = run({ names: ['A', 'B'] })
    expect(ids(groups)).toEqual([['ask-agent'], ['compare-boards'], ['section', 'copy']])
    expect(groups[2]?.[1]?.children?.map((item) => item.label)).toEqual(['Copy 2 frame names'])
    expect(groups[2]?.[0]?.children?.[0]?.shortcut).toBe('Shift+S')
  })

  it('lists a whole section', () => {
    const groups = run({ names: ['C', 'D'], wholeSection: 's1' })
    expect(ids(groups)).toEqual([['ask-agent', 'reorganize'], ['arrange', 'arrange-as', 'section', 'copy']])
    const children = groups[1]?.[2]?.children
    expect(children?.map((item) => item.id)).toEqual(['create-sub-section', 'rename-section', 'delete-section'])
    expect(children?.[2]?.danger).toBe(true)
    expect(groups[1]?.[3]?.children?.map((item) => item.label)).toEqual(['Copy section name'])
  })

  it('keeps Arrange section and disables Arrange as for a section holding only sub-sections', () => {
    const nested = [{ id: 's1', title: 'One' }, { id: 's2', title: 'Two', parent: 's1' }]
    const tree = [{ name: 'C', section: 's2' }]
    const whole = run({ names: ['C'], boards: tree, sections: nested, wholeSection: 's1', connected: false })
    expect(whole[1]?.[0]?.disabled).toBeUndefined()
    expect(whole[1]?.[1]).toMatchObject({ id: 'arrange-as', disabled: true })
    expect(whole[1]?.[2]?.children?.map((item) => item.id)).toEqual(['rename-section', 'delete-section'])
  })

  it('puts Show on canvas first in the sidebar, for a frame and a section only', () => {
    expect(ids(run({ sidebar: true, connected: false }))[0]).toEqual(['show-on-canvas'])
    expect(ids(run({ names: ['C', 'D'], wholeSection: 's1', sidebar: true, connected: false }))[0]).toEqual([
      'show-on-canvas',
    ])
    expect(ids(run({ names: ['A', 'B'], sidebar: true }))[0]).toEqual(['ask-agent'])
    expect(ids(run({ connected: false })).flat()).not.toContain('show-on-canvas')
  })

  it('drops Create sub-section when the section cannot nest', () => {
    const deep = [
      { id: 's1', title: 'One' },
      { id: 's2', title: 'Two', parent: 's1' },
      { id: 's3', title: 'Three', parent: 's2' },
    ]
    const tree = [{ name: 'C', section: 's3' }, { name: 'D', section: 's3' }]
    const whole = run({ names: ['C', 'D'], boards: tree, sections: deep, wholeSection: 's3' })
    expect(whole.at(-1)?.[2]?.children?.map((item) => item.id)).toEqual([
      'remove-from-section',
      'rename-section',
      'delete-section',
    ])
  })

  it('offers Remove from section for a sub-section and omits it for a top-level section', () => {
    const nested = [{ id: 's1', title: 'One' }, { id: 's2', title: 'Two', parent: 's1' }]
    const tree = [{ name: 'C', section: 's2' }, { name: 'D', section: 's2' }]
    const sub = run({ names: ['C', 'D'], boards: tree, sections: nested, wholeSection: 's2' })
    expect(sub.at(-1)?.[2]?.children?.map((item) => item.id)).toEqual([
      'create-sub-section',
      'remove-from-section',
      'rename-section',
      'delete-section',
    ])
  })

  it('keeps Create sub-section when a section has a direct board and a sub-section board', () => {
    const nested = [{ id: 's1', title: 'One' }, { id: 's2', title: 'Two', parent: 's1' }]
    const tree = [{ name: 'C', section: 's1' }, { name: 'D', section: 's2' }]
    const whole = run({ names: ['C', 'D'], boards: tree, sections: nested, wholeSection: 's1' })
    expect(whole.at(-1)?.[2]?.children?.map((item) => item.id)).toEqual([
      'create-sub-section',
      'rename-section',
      'delete-section',
    ])
  })

  it('lists part of a section', () => {
    expect(ids(run({ names: ['C', 'D'], connected: false })).at(-1)).toEqual(['section', 'copy'])
    expect(run({ names: ['C', 'D'], connected: false }).at(-1)?.[0]?.children?.map((item) => item.id)).toEqual([
      'create-sub-section',
      'remove-from-section',
    ])
  })

  it('lists a mix of a section member and a frame outside it', () => {
    expect(run({ names: ['B', 'C'], connected: false }).at(-1)?.[0]?.children?.map((item) => item.id)).toEqual([
      'create-section',
      'remove-from-section',
    ])
  })
})

describe('canvasMenuGroups', () => {
  const ids = (groups: ReturnType<typeof canvasMenuGroups>) => groups.map((group) => group.map((i) => i.id))

  it('lists the agent items, disabled with no session, then Arrange page and the Page and View submenus', () => {
    const connected = canvasMenuGroups({ connected: true, sidebarShown: true, hasBoards: true })
    expect(ids(connected)).toEqual([['ask-agent', 'reorganize', 'choose-icon'], ['arrange-page', 'page', 'view']])
    expect(connected[1]?.[0]?.disabled).toBe(false)
    expect(canvasMenuGroups({ connected: true, sidebarShown: true, hasBoards: false })[1]?.[0]?.disabled).toBe(true)
    expect(connected[0]?.every((item) => !item.disabled)).toBe(true)
    expect(canvasMenuGroups({ connected: false, sidebarShown: true, hasBoards: true })[0]?.every((item) => item.disabled)).toBe(true)
    expect(connected[1]?.[1]?.children?.map((item) => item.id)).toEqual([
      'rename-page',
      'change-icon',
      'copy-page-name',
      'copy-page-link',
    ])
  })

  it('names the sidebar item by its state and shows the real shortcuts', () => {
    const items = canvasMenuGroups({ connected: false, sidebarShown: false, hasBoards: true })[1]?.[2]?.children ?? []
    expect(items.map((item) => item.shortcut)).toEqual(['Ctrl+A', 'Shift+1', 'Shift+0', 'Ctrl+\\'])
    expect(items[3]?.label).toBe('Show sidebar')
    expect(canvasMenuGroups({ connected: false, sidebarShown: true, hasBoards: true })[1]?.[2]?.children?.[3]?.label).toBe(
      'Hide sidebar',
    )
  })
})

describe('menuGroups device copy modes', () => {
  const base = {
    names: ['ShopHome'],
    boards: [{ name: 'ShopHome' }],
    sections: [],
    connected: false,
    wholeSection: null,
  }
  const copyOf = (deviceCopy: Parameters<typeof menuGroups>[0]['deviceCopy']) =>
    menuGroups({ ...base, deviceCopy }).at(-1)?.find((item) => item.id === 'copy')?.children ?? []

  it('offers device, screen, and full page copy when under 5 screens', () => {
    const items = copyOf({
      deviceNote: 'With the phone',
      screenSize: '390 × 844',
      fullPage: { kind: 'allowed', screens: 4 },
    })
    expect(items.map((i) => i.id)).toEqual(['copy-name', 'copy-png', 'copy-screen', 'copy-full', 'copy-html'])
    expect(items[1]).toMatchObject({ label: 'Copy as image', note: 'With the phone', saveId: 'save-image' })
    expect(items[2]).toMatchObject({ label: 'Copy screen only', note: '390 × 844', saveId: 'save-screen' })
    expect(items[3]).toMatchObject({ label: 'Copy full page', note: '4 screens tall', saveId: 'save-full' })
  })

  it('disables Copy full page when taller than 5 screens', () => {
    const items = copyOf({
      deviceNote: 'With the phone',
      screenSize: '390 × 844',
      fullPage: { kind: 'too-long', screens: 13, max: 5 },
    })
    const full = items.find((i) => i.id === 'copy-full')
    expect(full).toMatchObject({
      label: 'Copy full page',
      note: '13 screens tall. The limit is 5.',
      disabled: true,
    })
    expect(full?.saveId).toBeUndefined()
  })

  it('omits Copy full page when the board fits one screen', () => {
    const items = copyOf({
      deviceNote: 'With the tablet',
      screenSize: '820 × 1180',
      fullPage: { kind: 'short' },
    })
    expect(items.map((i) => i.id)).toEqual(['copy-name', 'copy-png', 'copy-screen', 'copy-html'])
  })
})

it('while the server does not answer, only local items of a menu and its submenus stay on', () => {
  const groups = offlineGroups(canvasMenuGroups({ connected: true, sidebarShown: true, hasBoards: true }))
  const on = groups.flat().flatMap((item) => item.children ?? [item]).filter((item) => !item.disabled)
  expect(on.map((item) => item.id)).toEqual([
    'copy-page-name',
    'copy-page-link',
    'select-all',
    'zoom-fit',
    'zoom-100',
    'toggle-sidebar',
  ])
})
