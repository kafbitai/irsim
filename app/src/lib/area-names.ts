import type { HeatArea } from './heat-map'

/** A visible element of a rendered board. Its rectangle holds what it draws, in the pixels of the board. */
export type Drawn = {
  /** The place of the element in the document, as child numbers: `0.2.1`. */
  path: string
  tag: string
  /** The text directly in the element, without that of the elements inside it. */
  text: string
  /** The text a person would call it by: its own, its accessible name, or the text inside it. */
  label: string
  x: number
  y: number
  width: number
  height: number
  fill: string
  border: string
  corners: string
  opacity: string
  color: string
  weight: string
  textSize: string
}

type Kind = 'new' | 'removed' | 'text' | 'style' | 'moved' | 'size'
/** `named` is the element whose label names the change, when that is not `element`. */
type Change = { kind: Kind; element: Drawn; named?: Drawn; how: string }

/** An area can hold several changes. The first of these explains the others: a new element moves what is below it. */
const ORDER: Kind[] = ['new', 'removed', 'text', 'style', 'moved', 'size']
const LONGEST = 40

const NOUNS: Record<string, string> = {
  button: 'Button',
  a: 'Link',
  input: 'Field',
  textarea: 'Field',
  select: 'Field',
  img: 'Image',
}

const short = (text: string): string => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1).trimEnd()}…` : text)

const nameOf = ({ tag, label, text }: Drawn): string | undefined => {
  const noun = NOUNS[tag]
  if (label === '') return noun
  if (noun) return `${noun} "${short(label)}"`
  return text !== '' ? `Text "${short(label)}"` : short(label)
}

const listed = (parts: string[]): string => {
  const text = parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}

const weightWord = (before: string, after: string): string => {
  const prev = Number(before)
  const next = Number(after)
  if (Number.isFinite(prev) && Number.isFinite(next) && prev !== next) {
    return next > prev ? 'bolder text' : 'lighter text'
  }
  return 'text weight'
}

const sizeWord = (before: string, after: string): string => {
  const prev = Number.parseFloat(before)
  const next = Number.parseFloat(after)
  if (Number.isFinite(prev) && Number.isFinite(next) && prev !== next) {
    return next > prev ? 'larger text' : 'smaller text'
  }
  return 'text size'
}

const styleOf = (before: Drawn, after: Drawn): string[] => [
  ...(before.fill === after.fill ? [] : ['new color']),
  ...(before.border === after.border ? [] : ['border']),
  ...(before.corners === after.corners ? [] : ['corners']),
  ...(before.opacity === after.opacity ? [] : ['opacity']),
  // An element without text of its own only passes these on.
  ...(after.text === '' || before.color === after.color ? [] : ['text color']),
  ...(after.text === '' || before.weight === after.weight ? [] : [weightWord(before.weight, after.weight)]),
  ...(after.text === '' || before.textSize === after.textSize ? [] : [sizeWord(before.textSize, after.textSize)]),
]

const moveOf = (before: Drawn, after: Drawn): string => {
  const right = after.x - before.x
  const down = after.y - before.y
  return [
    ...(right === 0 ? [] : [`${Math.abs(right)} px ${right > 0 ? 'right' : 'left'}`]),
    ...(down === 0 ? [] : [`${Math.abs(down)} px ${down > 0 ? 'down' : 'up'}`]),
  ].join(' and ')
}

const changeOf = (before: Drawn, after: Drawn): Change | null => {
  if (before.text !== after.text) {
    const how =
      after.text === ''
        ? 'Text removed'
        : before.text === ''
          ? 'Added'
          : `Was "${short(before.text)}"`
    return { kind: 'text', element: after, named: after, how }
  }
  const style = styleOf(before, after)
  if (style.length > 0) return { kind: 'style', element: after, how: listed(style) }
  const move = moveOf(before, after)
  if (move) return { kind: 'moved', element: after, how: `Moved ${move}` }
  if (before.width === after.width && before.height === after.height) return null
  return { kind: 'size', element: after, how: `Size: ${before.width} x ${before.height} to ${after.width} x ${after.height}` }
}

/** What makes two elements the same one, from the surest sign to the weakest. Null leaves an element out of that step. */
const SIGNS: ((element: Drawn) => string | null)[] = [
  ({ tag, label, x, y, width, height }) => [tag, label, x, y, width, height].join('\n'),
  ({ tag, label, x, y }) => [tag, label, x, y].join('\n'),
  ({ path, tag, label }) => [path, tag, label].join('\n'),
  ({ tag, text }) => (text === '' ? null : [tag, text].join('\n')),
  ({ path, tag, text }) => [path, tag, text === ''].join('\n'),
]

const changesOf = (before: Drawn[], after: Drawn[]): Change[] => {
  const changes: Change[] = []
  let old = before
  let current = after
  for (const signOf of SIGNS) {
    const waiting = new Map<string, Drawn[]>()
    for (const element of old) {
      const sign = signOf(element)
      if (sign !== null) waiting.set(sign, [...(waiting.get(sign) ?? []), element])
    }
    const paired = new Set<Drawn>()
    current = current.filter((element) => {
      const match = waiting.get(signOf(element) ?? '')?.shift()
      if (!match) return true
      paired.add(match)
      const change = changeOf(match, element)
      if (change) changes.push(change)
      return false
    })
    old = old.filter((element) => !paired.has(element))
  }
  // A new part is named once, by its outermost element.
  const outermost = (elements: Drawn[]): Drawn[] => {
    const paths = new Set(elements.map(({ path }) => path))
    return elements.filter(({ path }) => {
      const steps = path.split('.')
      return !steps.some((_, index) => index > 0 && paths.has(steps.slice(0, index).join('.')))
    })
  }
  return [
    ...changes,
    ...outermost(current).map((element): Change => ({ kind: 'new', element, how: 'Added' })),
    ...outermost(old).map((element): Change => ({ kind: 'removed', element, how: 'Removed' })),
  ]
}

const sharedPixels = (a: HeatArea, b: HeatArea): number =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))

const distanceBetween = (a: HeatArea, b: Drawn): number => {
  const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width))
  const dy = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height))
  return Math.hypot(dx, dy)
}

const containsArea = (element: Drawn, area: HeatArea): boolean =>
  element.x <= area.x &&
  element.y <= area.y &&
  element.x + element.width >= area.x + area.width &&
  element.y + element.height >= area.y + area.height

const isJoinedContainer = (element: Drawn, all: Drawn[]): boolean => {
  if (element.text.trim() !== '') return false
  const prefix = `${element.path}.`
  let labeledChildren = 0
  for (const other of all) {
    if (other.path.startsWith(prefix) && other.label.trim() !== '') {
      labeledChildren += 1
      if (labeledChildren >= 2) return true
    }
  }
  return false
}

const nearestLabeled = (area: HeatArea, elements: Drawn[]): Drawn | undefined =>
  elements
    .filter((element) => element.label.trim() !== '' && !isJoinedContainer(element, elements))
    .sort((a, b) => distanceBetween(area, a) - distanceBetween(area, b) || a.width * a.height - b.width * b.height)[0]

/**
 * Says for each area which element changed and how. When no element explains the pixels, names the
 * nearest labeled element instead so the user never sees bare coordinates.
 */
export const nameAreas = (areas: HeatArea[], before: Drawn[], after: Drawn[]): HeatArea[] => {
  const changes = changesOf(before, after)
  return areas.map((area) => {
    const here = changes
      .map((change) => ({ ...change, shared: sharedPixels(area, change.element) }))
      // Most of the element lies in the area. A box around it that only grew does not name it.
      .filter(({ element, shared }) => shared * 2 >= element.width * element.height && shared > 0)
      .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.shared - a.shared)
    const [main] = here
    if (!main) {
      const near = nearestLabeled(area, after) ?? nearestLabeled(area, before)
      if (!near) return area
      const preposition = containsArea(near, area) ? 'In' : 'Next to'
      return {
        ...area,
        what: `${preposition} "${short(near.label)}"`,
        how: 'Something small changed here',
      }
    }
    const what = nameOf(main.named ?? main.element)
    return { ...area, ...(what ? { what } : {}), how: main.how }
  })
}
