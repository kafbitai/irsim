import { describe, expect, it } from 'vitest'
import { compareDesigns, type DesignComparison, type DesignFiles } from '../src/lib/compare-designs.mjs'

const board = (body: string, title = 'Board'): string => `<title>${title}</title><board>${body}</board>`
const canvas = (...boards: Record<string, unknown>[]): string =>
  JSON.stringify({ version: 1, pages: [{ id: 'main', title: 'Main', boards }] })
const files = (entries: Record<string, string | Uint8Array>): DesignFiles => new Map(Object.entries(entries))

const compared = (before: Record<string, string | Uint8Array>, after: Record<string, string | Uint8Array>) => {
  const result = compareDesigns(files(before), files(after))
  if (result.status !== 'compared') throw new Error('expected a comparison')
  return result
}
const summary = (result: Extract<DesignComparison, { status: 'compared' }>) => ({
  added: result.added.map(({ name }) => name),
  removed: result.removed.map(({ name }) => name),
  renamed: result.renamed.map(({ before, after }) => `${before.name} > ${after.name}`),
  changed: Object.fromEntries(result.changed.map(({ after, changes }) => [after.name, changes])),
  unchanged: result.unchanged.map(({ name }) => name),
})
const nothing = { added: [], removed: [], renamed: [], changed: {}, unchanged: [] }

describe('compareDesigns', () => {
  it('says there is no baseline instead of listing every board as added', () => {
    const after = files({ 'Home.html': board('home') })
    expect(compareDesigns(null, after)).toEqual({ status: 'no-baseline' })
    expect(compareDesigns(files({ 'README.html': '<p>not a board</p>' }), after)).toEqual({ status: 'no-baseline' })
  })

  it('lists added, removed, changed and unchanged boards', () => {
    const result = compared(
      { 'Home.html': board('home'), 'Old.html': board('old'), 'Same.html': board('same') },
      { 'Home.html': board('home 2'), 'New.html': board('new'), 'Same.html': board('same') },
    )
    expect(summary(result)).toEqual({
      ...nothing,
      added: ['New'],
      removed: ['Old'],
      changed: { Home: [{ kind: 'source' }] },
      unchanged: ['Same'],
    })
  })

  it('names the imported board that caused a change, through another import and in a cycle', () => {
    const design = (icon: string) => ({
      'Home.html': board('<import name="Card"></import>'),
      'Card.html': board('<import name="Icon"></import><import name="Home"></import>'),
      'Icon.html': board(icon),
    })
    expect(summary(compared(design('a'), design('b'))).changed).toEqual({
      Home: [{ kind: 'import', name: 'Icon' }],
      Card: [{ kind: 'import', name: 'Icon' }],
      Icon: [{ kind: 'source' }],
    })
  })

  it('reports a board whose import was removed', () => {
    const home = { 'Home.html': board('<import name="Card"></import>') }
    expect(summary(compared({ ...home, 'Card.html': board('card') }, home))).toEqual({
      ...nothing,
      removed: ['Card'],
      changed: { Home: [{ kind: 'import', name: 'Card' }] },
    })
  })

  it('finds a rename with a new title, and does not flag the boards that follow it', () => {
    const result = compared(
      { 'Home.html': board('<import name="Card"></import><a href="Card.html">x</a>'), 'Card.html': board('card', 'Card') },
      { 'Home.html': board('<import name="Tile"></import><a href="Tile.html">x</a>'), 'Tile.html': board('card', 'Tile') },
    )
    expect(summary(result)).toEqual({ ...nothing, renamed: ['Card > Tile'], unchanged: ['Home'] })
    expect(result.renamed[0]?.changes).toEqual([{ kind: 'title' }])
  })

  it('finds the rename of a board that imports another renamed board', () => {
    const result = compared(
      { 'Home.html': board('<import name="Card"></import>'), 'Card.html': board('card') },
      { 'Landing.html': board('<import name="Tile"></import>'), 'Tile.html': board('card') },
    )
    expect(summary(result)).toEqual({ ...nothing, renamed: ['Home > Landing', 'Card > Tile'] })
  })

  it('reports a board that still imports the old name of a renamed board', () => {
    const home = { 'Home.html': board('<import name="Card"></import>') }
    const result = compared({ ...home, 'Card.html': board('card') }, { ...home, 'Tile.html': board('card') })
    expect(summary(result)).toEqual({
      ...nothing,
      renamed: ['Card > Tile'],
      changed: { Home: [{ kind: 'import', name: 'Card' }] },
    })
  })

  it('does not guess between equal boards unless the title settles it', () => {
    const before = { 'A.html': board('same', 'One'), 'B.html': board('same', 'Two') }
    expect(summary(compared(before, { 'C.html': board('same', 'Two'), 'D.html': board('same', 'Three') }))).toEqual({
      ...nothing,
      renamed: ['B > C', 'A > D'],
    })
    expect(summary(compared(before, { 'C.html': board('same', 'Three') }))).toEqual({
      ...nothing,
      added: ['C'],
      removed: ['A', 'B'],
    })
  })

  it('lists a renamed and edited board as removed and added, and a copy as added', () => {
    expect(summary(compared({ 'A.html': board('one') }, { 'B.html': board('two') }))).toEqual({
      ...nothing,
      added: ['B'],
      removed: ['A'],
    })
    expect(summary(compared({ 'A.html': board('one') }, { 'A.html': board('one'), 'B.html': board('one') }))).toEqual({
      ...nothing,
      added: ['B'],
      unchanged: ['A'],
    })
  })

  it('marks new and removed variants with their base, and never as a rename of the base', () => {
    const variant = { name: 'HomeVariantA', title: 'Home: A', variantOf: 'Home', variantLabel: 'A' }
    const plain = { 'Home.html': board('home'), 'canvas.json': canvas({ name: 'Home', title: 'Home' }) }
    const withVariant = {
      'Home.html': board('home'),
      'HomeVariantA.html': board('home'),
      'canvas.json': canvas({ name: 'Home', title: 'Home' }, variant),
    }
    const info = { ...variant, page: 'main' }
    expect(compared(plain, withVariant).added).toEqual([info])
    expect(compared(withVariant, plain).removed).toEqual([info])

    const onlyVariant = { 'HomeVariantA.html': board('home'), 'canvas.json': canvas(variant) }
    expect(summary(compared(plain, onlyVariant))).toEqual({ ...nothing, added: ['HomeVariantA'], removed: ['Home'] })
  })

  it('keeps a variant with its base when the base is renamed', () => {
    const design = (base: string) => ({
      [`${base}.html`]: board('home'),
      [`${base}VariantA.html`]: board('variant'),
      'canvas.json': canvas(
        { name: base, title: 'Home' },
        { name: `${base}VariantA`, title: 'A', variantOf: base, variantLabel: 'A' },
      ),
    })
    const result = compared(design('Home'), design('Landing'))
    expect(summary(result)).toEqual({ ...nothing, renamed: ['Home > Landing', 'HomeVariantA > LandingVariantA'] })
    expect(result.renamed.flatMap(({ changes }) => changes)).toEqual([])
  })

  it('ignores a move and reports a new size, title and props', () => {
    const at = (entry: Record<string, unknown>) => ({
      'Home.html': board('home'),
      'canvas.json': canvas({ name: 'Home', title: 'Home', x: 0, y: 0, width: 800, height: 600, ...entry }),
    })
    expect(summary(compared(at({}), at({ x: 90, section: 's' }))).unchanged).toEqual(['Home'])
    expect(summary(compared(at({}), at({ width: 390, title: 'Start', props: { a: 1 } }))).changed).toEqual({
      Home: [{ kind: 'title' }, { kind: 'props' }, { kind: 'frame' }],
    })
  })

  it('reports a frame that renders a changed board file under another name', () => {
    const design = (body: string) => ({
      'Home.html': board(body),
      'canvas.json': canvas({ name: 'HomeDark', board: 'Home', props: { theme: 'dark' } }, { name: 'Home' }),
    })
    expect(summary(compared(design('a'), design('b'))).changed).toEqual({
      HomeDark: [{ kind: 'import', name: 'Home' }],
      Home: [{ kind: 'source' }],
    })
  })

  it('reports shared CSS on every board, and an image only where it is used', () => {
    const design = (css: string, image: number) => ({
      'Home.html': board('<img src="shared/logo.png">'),
      'Plain.html': board('plain'),
      'shared/tokens.css': css,
      'shared/logo.png': new Uint8Array([image]),
      'shared/unused.png': new Uint8Array([image]),
    })
    const image = compared(design('a{}', 1), design('a{}', 2))
    expect(summary(image)).toMatchObject({
      changed: { Home: [{ kind: 'shared', path: 'shared/logo.png' }] },
      unchanged: ['Plain'],
    })
    expect(image.sharedFiles).toEqual(['shared/logo.png', 'shared/unused.png'])
    const css = [{ kind: 'shared', path: 'shared/tokens.css' }]
    expect(summary(compared(design('a{}', 1), design('b{}', 1))).changed).toEqual({ Home: css, Plain: css })
  })

  it('does not report a board that only moved to the current file format', () => {
    const result = compared(
      { 'Home.dc.html': '<x-dc><dc-import name="Card"></dc-import></x-dc>', 'Card.dc.html': '<x-dc>card</x-dc>' },
      { 'Home.html': '<board><import name="Card"></import></board>', 'Card.html': '<board>card</board>' },
    )
    expect(summary(result)).toEqual({ ...nothing, unchanged: ['Home', 'Card'] })
  })

  it('does not report a tall phone or tablet board converted to device size', () => {
    const html = board('home')
    const result = compared(
      {
        'Home.html': html,
        'canvas.json': JSON.stringify({
          pages: [{ id: 'p', title: 'P', boards: [{ name: 'Home', width: 390, height: 1840 }] }],
        }),
      },
      {
        'Home.html': html,
        'canvas.json': JSON.stringify({
          pages: [
            {
              id: 'p',
              title: 'P',
              boards: [{ name: 'Home', width: 390, height: 844, device: 'phone' }],
            },
          ],
        }),
      },
    )
    expect(summary(result)).toEqual({ ...nothing, unchanged: ['Home'] })
  })

  it('does not report a tall tablet board converted to device size', () => {
    const html = board('orders')
    const result = compared(
      {
        'Orders.html': html,
        'canvas.json': JSON.stringify({
          pages: [{ id: 'p', title: 'P', boards: [{ name: 'Orders', width: 820, height: 1920 }] }],
        }),
      },
      {
        'Orders.html': html,
        'canvas.json': JSON.stringify({
          pages: [
            {
              id: 'p',
              title: 'P',
              boards: [{ name: 'Orders', width: 820, height: 1180, device: 'tablet' }],
            },
          ],
        }),
      },
    )
    expect(summary(result)).toEqual({ ...nothing, unchanged: ['Orders'] })
  })

  it('still reports a frame change when converting to a different device or changing source', () => {
    const result = compared(
      {
        'Home.html': board('home'),
        'canvas.json': JSON.stringify({
          pages: [{ id: 'p', title: 'P', boards: [{ name: 'Home', width: 390, height: 1840 }] }],
        }),
      },
      {
        'Home.html': board('home'),
        'canvas.json': JSON.stringify({
          pages: [
            {
              id: 'p',
              title: 'P',
              boards: [{ name: 'Home', width: 820, height: 1180, device: 'tablet' }],
            },
          ],
        }),
      },
    )
    expect(summary(result)).toMatchObject({ changed: { Home: [{ kind: 'frame' }] } })
  })

  it('throws on a canvas.json it cannot read', () => {
    const good = { 'Home.html': board('home') }
    expect(() => compared({ ...good, 'canvas.json': '<<<<<<<' }, good)).toThrow('baseline version')
  })
})
