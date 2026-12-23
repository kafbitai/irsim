import type { ComponentEntry, LibrarySection } from '../../lib/design-system'
import type { Duplicate } from '../../lib/duplicates'

/** The longest prompt `/api/page-requests` takes. */
const MAX_PROMPT = 8000
const SNIPPETS = [600, 240, 0]

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`

export const usageOf = (component: ComponentEntry): string =>
  component.usedBy.length === 0 ? 'Not used' : `Used in ${plural(component.usedBy.length, 'board')}`

export const matchComponents = (
  components: ComponentEntry[],
  query: string,
  unusedOnly: boolean,
): ComponentEntry[] => {
  const wanted = query.trim().toLowerCase()
  return components.filter(
    (one) =>
      (!unusedOnly || one.usedBy.length === 0) &&
      [one.name, one.title, one.group].some((text) => text.toLowerCase().includes(wanted)),
  )
}

export const groupComponents = (
  components: ComponentEntry[],
): { key: string; title: string; items: ComponentEntry[] }[] => {
  const groups = new Map<string, { key: string; title: string; items: ComponentEntry[] }>()
  for (const one of components) {
    const group = groups.get(one.groupKey)
    if (group) group.items.push(one)
    else groups.set(one.groupKey, { key: one.groupKey, title: one.group, items: [one] })
  }
  return [...groups.values()]
}

export const listText = (items: string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

/** `component` is the title of the library component the element looks like. */
export const boardsText = ({ boards }: Duplicate, component?: string): string => {
  const names =
    boards.length > 6 ? `${boards.slice(0, 5).join(', ')} and ${boards.length - 5} more` : boards.join(', ')
  return `${plural(boards.length, 'board')}: ${names}${component ? `. Looks like the component ${component}.` : ''}`
}

/** What a request for `duplicates` leads to: boards it adds, boards it changes, places it replaces. */
export const requestSize = (duplicates: Duplicate[]) => ({
  added: duplicates.filter((one) => !one.component).length,
  changed: new Set(duplicates.flatMap((one) => one.boards)).size,
  places: duplicates.reduce((sum, one) => sum + one.boards.length, 0),
})

/** The one request that names every selected element, or null when it does not fit a prompt. */
export const duplicatesRequest = (
  duplicates: Duplicate[],
  sections: LibrarySection[],
): string | null => {
  const chosen = sections.filter((section) => section.chosen)
  const target =
    chosen.length > 0
      ? `one of these sections of design/canvas.json (page/section ids): ${chosen.map((one) => one.key).join(', ')}`
      : 'a section named "Components" on a page named "Design system" in design/canvas.json'
  const intro = [
    `Turn ${plural(duplicates.length, 'repeated element')} into components.`,
    `Draw each element once as its own component board and put the board in ${target}.`,
    'Give the board a theme option, and an option for each text that differs between boards.',
    'Then replace the element in every board listed with an <import> tag, and check each changed board with design_canvas.',
  ].join(' ')
  for (const limit of SNIPPETS) {
    const items = duplicates.map((one, index) => {
      const code = one.snippet.length > limit ? `${one.snippet.slice(0, limit)}…` : one.snippet
      return [
        `${index + 1}. ${one.title}, in ${one.boards.join(', ')}.`,
        ...(one.component ? [`Import the component ${one.component}, which exists already. Do not draw a new one.`] : []),
        ...(limit > 0 ? [`Markup in the boards: ${code}`] : []),
      ].join('\n')
    })
    const prompt = `${intro}\n\n${items.join('\n\n')}`
    if (prompt.length <= MAX_PROMPT) return prompt
  }
  return null
}
