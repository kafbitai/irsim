import { canNest, sharedSection } from './sections'
import type { CanvasSection } from './types'

export type MenuItemId =
  | 'ask-agent'
  | 'copy'
  | 'copy-name'
  | 'copy-png'
  | 'copy-screen'
  | 'copy-full'
  | 'save-image'
  | 'save-screen'
  | 'save-full'
  | 'copy-html'
  | 'play'
  | 'comment'
  | 'changes'
  | 'compare-boards'
  | 'variants'
  | 'council'
  | 'section'
  | 'create-section'
  | 'rename-section'
  | 'create-sub-section'
  | 'remove-from-section'
  | 'delete-section'
  | 'show-on-canvas'
  | 'arrange'
  | 'arrange-as'
  | 'arrange-page'
  | 'page'
  | 'view'
  | 'copy-page-name'
  | 'copy-page-link'
  | 'select-all'
  | 'zoom-fit'
  | 'zoom-100'
  | 'toggle-sidebar'
  | 'rename-page'
  | 'change-icon'
  | 'reorganize'
  | 'choose-icon'

export type MenuItem = {
  id: MenuItemId
  label: string
  note?: string
  saveId?: MenuItemId
  saveLabel?: string
  shortcut?: string
  danger?: boolean
  disabled?: boolean
  busy?: boolean
  children?: MenuItem[]
}

/** Items that read or write on the server. The others only copy a name, move the camera or select. */
const NEEDS_SERVER: ReadonlySet<MenuItemId> = new Set<MenuItemId>([
  'ask-agent', 'reorganize', 'choose-icon', 'arrange', 'arrange-as', 'arrange-page', 'rename-page', 'change-icon',
  'comment', 'changes', 'compare-boards', 'variants', 'council', 'create-section', 'create-sub-section',
  'remove-from-section', 'rename-section', 'delete-section', 'copy-png', 'copy-screen', 'copy-full', 'copy-html',
  'save-image', 'save-screen', 'save-full',
])

/** The menu while the server does not answer: each item that needs it is off, with its submenu left open. */
export const offlineGroups = (groups: MenuItem[][]): MenuItem[][] =>
  groups.map((group) =>
    group.map((item) => ({
      ...item,
      ...(NEEDS_SERVER.has(item.id) ? { disabled: true, busy: false } : {}),
      ...(item.children ? { children: offlineGroups([item.children])[0] ?? [] } : {}),
    })),
  )

export function canvasMenuGroups(input: {
  connected: boolean
  sidebarShown: boolean
  hasBoards: boolean
}): MenuItem[][] {
  const { connected, sidebarShown, hasBoards } = input
  return [
    [
      { id: 'ask-agent', label: 'Ask the agent…', disabled: !connected },
      { id: 'reorganize', label: 'Reorganize frames with agent', disabled: !connected },
      { id: 'choose-icon', label: 'Choose icon with agent', disabled: !connected },
    ],
    [
      { id: 'arrange-page', label: 'Arrange page', shortcut: 'Shift+A', disabled: !hasBoards },
      {
        id: 'page',
        label: 'Page',
        children: [
          { id: 'rename-page', label: 'Rename page' },
          { id: 'change-icon', label: 'Change icon…' },
          { id: 'copy-page-name', label: 'Copy page name' },
          { id: 'copy-page-link', label: 'Copy page link' },
        ],
      },
      {
        id: 'view',
        label: 'View',
        children: [
          { id: 'select-all', label: 'Select all', shortcut: 'Ctrl+A' },
          { id: 'zoom-fit', label: 'Zoom to fit', shortcut: 'Shift+1' },
          { id: 'zoom-100', label: 'Zoom to 100%', shortcut: 'Shift+0' },
          { id: 'toggle-sidebar', label: sidebarShown ? 'Hide sidebar' : 'Show sidebar', shortcut: 'Ctrl+\\' },
        ],
      },
    ],
  ]
}

type MenuBoard = {
  name: string
  section?: string | undefined
  interactive?: boolean | undefined
  variantOf?: string | undefined
}

export type DeviceCopyInfo = {
  deviceNote: string
  screenSize: string
  fullPage:
    | { kind: 'short' }
    | { kind: 'allowed'; screens: number }
    | { kind: 'too-long'; screens: number; max: number }
}

export function menuGroups(input: {
  names: string[]
  boards: MenuBoard[]
  sections: CanvasSection[]
  connected: boolean
  wholeSection: string | null
  sidebar?: boolean
  sourceLoading?: boolean
  deviceCopy?: DeviceCopyInfo | null
}): MenuItem[][] {
  const { names, boards, sections, connected, wholeSection, sidebar = false, sourceLoading = false, deviceCopy = null } = input
  const [only] = names
  const single = names.length === 1 && wholeSection === null && only !== undefined
  const board = single ? boards.find((candidate) => candidate.name === only) : undefined
  const shared = sharedSection(names, boards)
  const target =
    wholeSection !== null
      ? 'section'
      : single
        ? 'frame'
        : typeof shared === 'string'
          ? 'part'
          : names.some((name) => boards.find((candidate) => candidate.name === name)?.section)
            ? 'mixed'
            : 'frames'

  const locate: MenuItem[] =
    sidebar && (target === 'frame' || target === 'section')
      ? [{ id: 'show-on-canvas', label: 'Show on canvas' }]
      : []

  const ask: MenuItem = { id: 'ask-agent', label: 'Ask the agent…', disabled: !connected }
  const agentItems: MenuItem[] = [ask]
  if (target === 'frame' && connected && !board?.variantOf) {
    agentItems.push({ id: 'variants', label: 'Generate variants…' })
  }
  // The seats are commands of this machine, so no session has to listen.
  if (target === 'frame') agentItems.push({ id: 'council', label: 'Council review…' })
  if (target === 'section') {
    agentItems.push({ id: 'reorganize', label: 'Reorganize with agent', disabled: !connected })
  }

  const frameItems: MenuItem[] = []
  if (target === 'frame') {
    if (board?.interactive) frameItems.push({ id: 'play', label: 'Play' })
    frameItems.push({ id: 'comment', label: 'Comment' }, { id: 'changes', label: 'Show changes' })
  }

  if (names.length === 2 && target !== 'section') frameItems.push({ id: 'compare-boards', label: 'Compare the two boards' })

  const direct =
    target === 'section' &&
    names.some((name) => boards.find((candidate) => candidate.name === name)?.section === wholeSection)
  const nestId = target === 'section' ? wholeSection : typeof shared === 'string' ? shared : null
  const nest: MenuItem = { id: 'create-sub-section', label: 'Create sub-section' }
  const remove: MenuItem = { id: 'remove-from-section', label: 'Remove from section' }
  const create: MenuItem = { id: 'create-section', label: 'Create section', shortcut: 'Shift+S' }
  const sectionChildren: MenuItem[] = []
  if (target === 'frame') sectionChildren.push(board?.section ? remove : create)
  if (target === 'frames') sectionChildren.push(create)
  if (target === 'mixed') sectionChildren.push(create, remove)
  if (target === 'part') {
    if (nestId !== null && canNest(nestId, sections)) sectionChildren.push(nest)
    sectionChildren.push(remove)
  }
  if (target === 'section') {
    if (direct && nestId !== null && canNest(nestId, sections)) sectionChildren.push(nest)
    const whole = wholeSection ? sections.find((candidate) => candidate.id === wholeSection) : undefined
    if (whole?.parent) sectionChildren.push(remove)
    sectionChildren.push(
      { id: 'rename-section', label: 'Rename section' },
      { id: 'delete-section', label: 'Delete section', danger: true },
    )
  }

  const copyLabel =
    target === 'section' ? 'Copy section name' : single ? 'Copy frame name' : `Copy ${names.length} frame names`
  const arrange: MenuItem[] =
    target === 'section'
      ? [
          { id: 'arrange', label: 'Arrange section' },
          { id: 'arrange-as', label: 'Arrange as…', disabled: !direct },
        ]
      : []
  // A picture and a source file are one frame's, so a section or a selection of frames gets the name only.
  const copyChildren: MenuItem[] = [{ id: 'copy-name', label: copyLabel }]
  if (single) {
    const html: MenuItem = { id: 'copy-html', label: 'Copy as HTML' }
    if (deviceCopy) {
      copyChildren.push(
        {
          id: 'copy-png',
          label: 'Copy as image',
          note: deviceCopy.deviceNote,
          saveId: 'save-image',
          saveLabel: 'Save as image',
        },
        {
          id: 'copy-screen',
          label: 'Copy screen only',
          note: deviceCopy.screenSize,
          saveId: 'save-screen',
          saveLabel: 'Save screen only',
        },
      )
      if (deviceCopy.fullPage.kind === 'allowed') {
        copyChildren.push({
          id: 'copy-full',
          label: 'Copy full page',
          note: `${deviceCopy.fullPage.screens} screens tall`,
          saveId: 'save-full',
          saveLabel: 'Save full page',
        })
      } else if (deviceCopy.fullPage.kind === 'too-long') {
        copyChildren.push({
          id: 'copy-full',
          label: 'Copy full page',
          note: `${deviceCopy.fullPage.screens} screens tall. The limit is ${deviceCopy.fullPage.max}.`,
          disabled: true,
        })
      }
    } else {
      copyChildren.push({
        id: 'copy-png',
        label: 'Copy as image',
        saveId: 'save-image',
        saveLabel: 'Save as image',
      })
    }
    copyChildren.push(sourceLoading ? { ...html, disabled: true, busy: true } : html)
  }
  const foot: MenuItem[] = [
    ...arrange,
    { id: 'section', label: 'Section', children: sectionChildren },
    { id: 'copy', label: 'Copy', children: copyChildren },
  ]

  return [locate, agentItems, frameItems, foot].filter((group) => group.length > 0)
}
