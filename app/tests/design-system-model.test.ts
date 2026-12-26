import { describe, expect, test } from 'bun:test'
import {
  boardsText,
  duplicatesRequest,
  listText,
  matchComponents,
  requestSize,
} from '../src/canvas/design-system/model'
import { covers, unionOf } from '../public/runtime/measure.js'
import { fitTo } from '../src/canvas/design-system/preview-fit'
import type { ComponentEntry } from '../src/lib/design-system'
import { boardNameFromTitle, parseSkillFrontmatter, skillInstructions } from '../src/lib/design-system-text'
import type { Duplicate } from '../src/lib/duplicates'

const duplicate = (id: string, boards: string[], more: Partial<Duplicate> = {}): Duplicate => ({
  id, title: `Button “${id}”`, snippet: `<button>${id}</button>`, boards, ...more,
})
const section = { key: 'app/controls', title: 'Controls', page: 'App', boards: 2, chosen: true }

describe('duplicatesRequest', () => {
  test('one request names every element, its boards and the chosen section', () => {
    const prompt = duplicatesRequest(
      [duplicate('a', ['Orders', 'Team']), duplicate('b', ['Team', 'Billing'], { component: 'Pill' })],
      [section, { ...section, key: 'app/screens', chosen: false }],
    )
    expect(prompt).toContain('1. Button “a”, in Orders, Team.')
    expect(prompt).toContain('Import the component Pill, which exists already.')
    expect(prompt).toContain('app/controls')
    expect(prompt).not.toContain('app/screens')
  })

  test('markup is shortened to fit the prompt limit, and too many elements give null', () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        duplicate(`${index}`, ['Orders', 'Team'], { snippet: 'x'.repeat(5000) }),
      )
    const prompt = duplicatesRequest(many(40), [section])
    expect(prompt?.length).toBeLessThanOrEqual(8000)
    expect(prompt).toContain('40. Button')
    expect(duplicatesRequest(many(400), [section])).toBeNull()
  })

  test('a board that holds two selected elements counts as one changed board', () => {
    const chosen = [duplicate('a', ['Orders', 'Team']), duplicate('b', ['Team', 'Billing'], { component: 'Pill' })]
    expect(requestSize(chosen)).toEqual({ added: 1, changed: 3, places: 4 })
  })
})

test('matchComponents joins the search with the Not used filter', () => {
  const make = (title: string, uses: number) =>
    ({ name: title, title, group: 'Controls', usedBy: Array(uses).fill({}) }) as unknown as ComponentEntry
  const all = [make('Status pill', 0), make('Pill row', 2), make('Card', 0)]
  expect(matchComponents(all, ' PILL ', false)).toHaveLength(2)
  expect(matchComponents(all, 'pill', true).map((one) => one.title)).toEqual(['Status pill'])
})

test('a long board list is cut without losing the count', () => {
  const boards = ['A', 'B', 'C', 'D', 'E', 'F', 'G']
  expect(boardsText(duplicate('a', boards))).toBe('7 boards: A, B, C, D, E and 2 more')
  expect(listText(['A', 'B', 'C'])).toBe('A, B and C')
})

test('boardNameFromTitle gives a valid board name or nothing', () => {
  expect(boardNameFromTitle('Status pill')).toBe('StatusPill')
  expect(boardNameFromTitle('2nd café-row')).toBe('ndCafeRow')
  expect(boardNameFromTitle('زر')).toBe('')
})

test('skillInstructions hides plain front matter and keeps front matter that holds more', () => {
  expect(skillInstructions('---\nname: a\ndescription: b\n---\n\n# Text\n')).toBe('# Text')
  const extra = '---\nname: a\nallowed-tools: Bash\n---\n# Text'
  expect(skillInstructions(extra)).toBe(extra)
})

test('parseSkillFrontmatter reads folded text and only the front matter', () => {
  const folded = '---\nname: "tables"\ndescription: >-\n  Column order\n\n  and alignment.\nlicense: MIT\n---\n# T'
  expect(parseSkillFrontmatter(folded)).toEqual({ name: 'tables', description: 'Column order and alignment.' })
  expect(parseSkillFrontmatter('---\nname: a\r\ndescription: b\r\n---\n')).toEqual({ name: 'a', description: 'b' })
  expect(parseSkillFrontmatter('# Text\nname: in the body\n')).toEqual({})
  expect(skillInstructions('---\nname: a\ndescription: |\n  b\n---\n# T')).toBe('# T')
})

describe('preview fit', () => {
  test('keeps a small component at its own size, in the middle of the box', () => {
    expect(fitTo({ x: 100, y: 50, width: 60, height: 20 }, { width: 200, height: 100 })).toEqual({
      scale: 1,
      x: -30,
      y: -10,
    })
  })

  test('scales a large component down to the box', () => {
    expect(fitTo({ x: 0, y: 0, width: 400, height: 100 }, { width: 200, height: 100 })).toEqual({
      scale: 0.5,
      x: 0,
      y: 25,
    })
  })

  test('joins the drawn parts and tells the page from its content', () => {
    expect(
      unionOf([
        { x: 10, y: 10, width: 20, height: 10 },
        { x: 40, y: 5, width: 10, height: 10 },
      ]),
    ).toEqual({ x: 10, y: 5, width: 40, height: 15 })
    expect(unionOf([])).toBeNull()
    const frame = { width: 320, height: 180 }
    expect(covers({ x: 0, y: 0, width: 320, height: 180 }, frame)).toBe(true)
    expect(covers({ x: 0, y: 0, width: 320, height: 60 }, frame)).toBe(false)
  })
})
