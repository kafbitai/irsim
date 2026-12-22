import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { setDuplicateIgnored } from '../src/lib/design-system-config'
import { duplicatePreview, listDuplicates } from '../src/lib/duplicates'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'irsim-dup-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const board = (name: string, body: string, css = '') =>
  writeFileSync(
    join(dir, `${name}.html`),
    `<board><helmet><style>${css}</style></helmet><div class="root {{themeClass}}" style="--gap: 4px; padding: 90px"><h1>${name}</h1>${body}</div></board>`,
  )
const PILL = '<span style="border-radius: 999px; background: var(--success)">Active</span>'

describe('listDuplicates', () => {
  test('lists a drawn element of two boards by its text, and not one of a single board', () => {
    board('Orders', `${PILL}<button>Only here</button>`)
    board('Refunds', PILL)
    const { duplicates, scannedBoards } = listDuplicates([], dir)
    expect(scannedBoards).toBe(2)
    expect(duplicates.map(({ title, boards }) => ({ title, boards }))).toEqual([
      { title: 'Pill “Active”', boards: ['Orders', 'Refunds'] },
    ])
  })

  test('leaves out plain text, dividers and elements that hold an import', () => {
    const body = [
      '<span style="color: var(--muted-foreground); font-size: 12px">Updated today</span>',
      '<div style="height: 1px; background: var(--border)"></div>',
      '<div style="border: 1px solid var(--border)"><import name="Pill"></import></div>',
      '<span style="background: transparent; border: 0">Plain</span>',
    ].join('')
    board('Orders', body)
    board('Refunds', body)
    expect(listDuplicates([], dir).duplicates).toEqual([])
  })

  test('reads the box of an element from the class rules of its board', () => {
    const css = '.chip{border:1px solid var(--border)} .note{color:red}'
    const body = '<span class="chip">Open</span><span class="note">Note</span>'
    board('Orders', body, css)
    board('Refunds', body, css)
    expect(listDuplicates([], dir).duplicates.map((one) => one.title)).toEqual(['Label “Open”'])
  })

  test('counts a part with its card, and on its own once it is used outside the card', () => {
    const card = `<div style="border: 1px solid var(--border)"><div>Order</div>${PILL}</div>`
    board('Orders', card)
    board('Refunds', card)
    expect(listDuplicates([], dir).duplicates.map((one) => one.title)).toEqual(['Card “Order, Active”'])
    board('Team', PILL)
    expect(listDuplicates([], dir).duplicates).toHaveLength(2)
  })

  test('names the component that holds the element and does not count its board', () => {
    board('Orders', PILL)
    board('StatusPill', PILL)
    expect(listDuplicates(['StatusPill'], dir).duplicates).toEqual([])
    board('Refunds', PILL)
    const [one] = listDuplicates(['StatusPill'], dir).duplicates
    expect(one).toMatchObject({ boards: ['Orders', 'Refunds'], component: 'StatusPill' })
  })

  test('an ignored element keeps its id when other boards change, and restore brings it back', () => {
    board('Orders', PILL)
    board('Refunds', PILL)
    const id = listDuplicates([], dir).duplicates[0]?.id ?? ''
    setDuplicateIgnored(id, true, dir)
    board('Billing', `${PILL}<button class="wide">Pay</button>`)
    board('Accounts', '<button class="wide">Pay</button>')
    const after = listDuplicates([], dir)
    expect(after.ignored.map((one) => one.id)).toEqual([id])
    expect(after.duplicates.map((one) => one.title)).toEqual(['Button “Pay”'])
    setDuplicateIgnored(id, false, dir)
    expect(listDuplicates([], dir).ignored).toEqual([])
  })
})

describe('duplicatePreview', () => {
  test('keeps the theme class and variables of the board and drops the layout of its root', () => {
    board('Orders', PILL)
    board('Refunds', PILL)
    const id = listDuplicates([], dir).duplicates[0]?.id ?? ''
    const html = duplicatePreview(id, { theme: 'dark', nonce: 'n1' }, dir)
    expect(html).toContain('class="root dark" style=" --gap: 4px"'.replace('" --gap', '"--gap'))
    expect(html).toContain('>Active</span>')
    expect(duplicatePreview('missing', { theme: 'dark', nonce: 'n1' }, dir)).toBeNull()
  })

  test('a prop default cannot add markup, and an unknown value shows as an ellipsis', () => {
    const source = (name: string) =>
      writeFileSync(
        join(dir, `${name}.html`),
        `<board><div><p>x</p><button class="b">{{label}} {{count}}</button></div></board><script type="text/x-board" data-props='{"label":{"default":"<img src=x>"}}'></script>`,
      )
    source('Orders')
    source('Refunds')
    const id = listDuplicates([], dir).duplicates[0]?.id ?? ''
    expect(duplicatePreview(id, { theme: 'light', nonce: 'n' }, dir)).toContain('&lt;img src=x> …</button>')
  })
})
