import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPicker } from '../public/runtime/pick.js'

class FakeStyle {
  declarations = new Map<string, string>()
  set cssText(text: string) {
    this.declarations = new Map()
    for (const part of text.split(';')) {
      const at = part.indexOf(':')
      if (at > 0) this.declarations.set(part.slice(0, at).trim(), part.slice(at + 1).trim())
    }
  }
  set display(value: string) {
    this.declarations.set('display', value)
  }
  get(name: string) {
    return this.declarations.get(name)
  }
}

class FakeElement {
  style = new FakeStyle()
  constructor(
    public stamped = false,
    private box = { left: 10, top: 20, width: 100, height: 40, x: 10, y: 20 },
    public localName = 'td',
    private attrs: Record<string, string> = {},
    private children: FakeElement[] = [],
  ) {}
  parentElement: FakeElement | null = null
  getAttribute(name: string) {
    if (name in this.attrs) return this.attrs[name] ?? null
    return name === 'data-irsim-at' && this.stamped ? 'Table:142' : null
  }
  hasAttribute(name: string) {
    return this.getAttribute(name) !== null
  }
  contains(node: FakeElement): boolean {
    if (node === this) return true
    return this.children.some((child) => child.contains(node))
  }
  querySelectorAll(selector: string): FakeElement[] {
    if (selector !== '[data-irsim-at]') return []
    const out: FakeElement[] = []
    for (const child of this.children) {
      if (child.hasAttribute('data-irsim-at')) out.push(child)
      out.push(...child.querySelectorAll(selector))
    }
    return out
  }
  classList: string[] = []
  textContent = 'Name'
  closest(selector: string) {
    if (selector !== '[data-irsim-at]') return null
    if (this.hasAttribute('data-irsim-at')) return this
    for (let node: FakeElement | null = this.parentElement; node; node = node.parentElement) {
      if (node.hasAttribute('data-irsim-at')) return node
    }
    return null
  }
  getBoundingClientRect() {
    return this.box
  }
  remove() {}
}

type Handler = (event: unknown) => void

const setup = (
  ring: string | null,
  origin = { left: 0, top: 0 },
  post: (type: string, details?: unknown) => void = vi.fn(),
  scrolled = { x: 0, y: 0 },
  options: {
    elementsFromPoint?: (x: number, y: number) => FakeElement[]
    computedStyle?: (el: FakeElement) => { visibility: string }
  } = {},
) => {
  const handlers = new Map<string, Handler>()
  const made: FakeElement[] = []
  vi.stubGlobal('Element', FakeElement)
  vi.stubGlobal('getComputedStyle', (el: FakeElement) => options.computedStyle?.(el) ?? { visibility: 'visible' })
  const windowHandlers = new Map<string, Handler>()
  vi.stubGlobal('window', {
    addEventListener: (type: string, handler: Handler) => windowHandlers.set(type, handler),
    removeEventListener: (type: string) => windowHandlers.delete(type),
  })
  vi.stubGlobal('document', {
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
    removeEventListener: (type: string) => handlers.delete(type),
    elementsFromPoint: (x: number, y: number) => options.elementsFromPoint?.(x, y) ?? [],
    createElement: () => {
      const node = new FakeElement(false, { ...origin, width: 0, height: 0, x: 0, y: 0 })
      made.push(node)
      return node
    },
    documentElement: { append: vi.fn() },
  })
  const picker = createPicker(post, () => scrolled)
  if (ring !== null) picker.setLook({ scale: 1, color: ring })
  picker.setOn(true)
  const hover = (target: FakeElement, point?: { clientX: number; clientY: number }) =>
    handlers.get('mousemove')?.({ target, ...point })
  const resize = () => windowHandlers.get('resize')?.({})
  const click = (target: FakeElement, point?: { clientX: number; clientY: number }) =>
    handlers.get('click')?.({ target, ...point, preventDefault() {}, stopPropagation() {} })
  return { hover, click, resize, handlers, picker, outline: () => made[0] as FakeElement }
}

beforeEach(() => vi.unstubAllGlobals())
afterEach(() => vi.unstubAllGlobals())

const HOVER = [
  'mouseover',
  'mouseout',
  'mouseenter',
  'mouseleave',
  'pointerover',
  'pointerout',
  'pointerenter',
  'pointerleave',
]

describe('comment mode hover outline', () => {
  it('stops the hover events from reaching the board and removes the handlers when off', () => {
    const { handlers, picker } = setup('#123456')
    for (const type of HOVER) {
      const handler = handlers.get(type)
      expect(handler).toBeDefined()
      const stopPropagation = vi.fn()
      const preventDefault = vi.fn()
      handler?.({ stopPropagation, preventDefault })
      expect(stopPropagation).toHaveBeenCalledTimes(1)
      expect(preventDefault).not.toHaveBeenCalled()
    }
    picker.setOn(false)
    for (const type of HOVER) expect(handlers.has(type)).toBe(false)
  })

  it('shows the outline over a stamped element, in the canvas ring colour', () => {
    const { hover, outline } = setup('#123456')
    hover(new FakeElement(true))
    const style = outline().style
    expect(style.get('display')).not.toBe('none')
    expect(style.get('outline')).toBe('2px solid #123456')
    expect(style.get('left')).toBe('10px')
    expect(style.get('width')).toBe('100px')
  })

  it('moves the outline back by the offset of the fixed layer, such as an RTL left scrollbar', () => {
    const { hover, outline } = setup('#123456', { left: 15, top: 0 })
    hover(new FakeElement(true))
    expect(outline().style.get('left')).toBe('-5px')
    expect(outline().style.get('top')).toBe('20px')
  })

  it('measures the origin of the fixed layer on every show', () => {
    const { hover, outline } = setup('#123456', { left: 15, top: 0 })
    const measure = vi.spyOn(outline(), 'getBoundingClientRect')
    hover(new FakeElement(true))
    hover(new FakeElement(true))
    hover(new FakeElement(true))
    expect(measure).toHaveBeenCalledTimes(3)
    expect(outline().style.get('left')).toBe('-5px')
  })

  it('measures the origin again when the scrollbar appears without a resize', () => {
    const { hover, outline } = setup('#123456')
    hover(new FakeElement(true))
    expect(outline().style.get('left')).toBe('10px')
    vi.spyOn(outline(), 'getBoundingClientRect').mockReturnValue({
      left: 15,
      top: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
    } as DOMRect)
    hover(new FakeElement(true))
    expect(outline().style.get('left')).toBe('-5px')
  })

  it('hides the outline again over an element with no stamp', () => {
    const { hover, outline } = setup('#123456')
    hover(new FakeElement(true))
    hover(new FakeElement(false))
    expect(outline().style.get('display')).toBe('none')
  })

  it('falls back to the default ring when the canvas sent none or an empty one', () => {
    for (const ring of [null, '']) {
      const { hover, outline } = setup(ring)
      hover(new FakeElement(true))
      expect(outline().style.get('outline')).toBe('2px solid #14161a')
    }
  })

  it('keeps the outline 2 screen pixels wide when the canvas scales the frame', () => {
    const { hover, outline, picker } = setup('#123456')
    hover(new FakeElement(true))
    picker.setLook({ scale: 0.5, color: '#123456' })
    expect(outline().style.get('outline')).toBe('4px solid #123456')
  })
})

describe('comment mode click', () => {
  it('reports the rect and the scroll of the frame with the pick', () => {
    const post = vi.fn()
    const { click } = setup('#123456', { left: 0, top: 0 }, post, { x: 12.4, y: 1199.6 })
    click(new FakeElement(true))
    expect(post).toHaveBeenCalledWith(
      'pick',
      expect.objectContaining({
        file: 'design/Table.html',
        line: 142,
        rect: { x: 22, y: 1220, width: 100, height: 40 },
        scroll: { x: 12, y: 1200 },
      }),
    )
  })
})

describe('unstamped overlays', () => {
  const buildFooterFixture = () => {
    const copySpan = new FakeElement(
      true,
      { left: 100, top: 500, width: 92, height: 24, x: 100, y: 500 },
      'span',
      { 'data-irsim-at': 'HomeV3:397' },
    )
    const low = new FakeElement(
      true,
      { left: 50, top: 490, width: 1200, height: 65, x: 50, y: 490 },
      'div',
      { 'data-irsim-at': 'HomeV3:397' },
      [copySpan],
    )
    const word = new FakeElement(
      true,
      { left: 60, top: 580, width: 1215, height: 344, x: 60, y: 580 },
      'div',
      { 'data-irsim-at': 'HomeV3:398' },
    )
    const canvas = new FakeElement(
      false,
      { left: 0, top: 440, width: 1334, height: 464, x: 0, y: 440 },
      'canvas',
      { 'aria-hidden': 'true' },
    )
    const footer = new FakeElement(
      true,
      { left: 0, top: 140, width: 1334, height: 768, x: 0, y: 140 },
      'footer',
      { 'data-irsim-at': 'HomeV3:396' },
      [low, word, canvas],
    )
    copySpan.parentElement = low
    low.parentElement = footer
    word.parentElement = footer
    canvas.parentElement = footer
    return { footer, low, copySpan, word, canvas }
  }

  it('looks through an unstamped canvas overlay to select visible stamped elements underneath', () => {
    const { footer, low, copySpan, canvas } = buildFooterFixture()
    const post = vi.fn()
    const { hover, click, outline } = setup(
      '#123456',
      { left: 0, top: 0 },
      post,
      { x: 0, y: 11260 },
      { elementsFromPoint: () => [canvas, copySpan, low, footer] },
    )
    hover(canvas, { clientX: 120, clientY: 512 })
    expect(outline().style.get('left')).toBe('100px')
    expect(outline().style.get('width')).toBe('92px')
    click(canvas, { clientX: 120, clientY: 512 })
    expect(post).toHaveBeenCalledWith(
      'pick',
      expect.objectContaining({
        file: 'design/HomeV3.html',
        line: 397,
        rect: { x: 100, y: 11760, width: 92, height: 24 },
      }),
    )
  })

  it('selects a visibility:hidden stamped sibling replaced by an unstamped canvas overlay', () => {
    const { footer, word, canvas } = buildFooterFixture()
    const post = vi.fn()
    const { hover, click, outline } = setup(
      '#123456',
      { left: 0, top: 0 },
      post,
      { x: 0, y: 11260 },
      {
        elementsFromPoint: () => [canvas, footer],
        computedStyle: (el) => ({ visibility: el === word ? 'hidden' : 'visible' }),
      },
    )
    hover(canvas, { clientX: 600, clientY: 700 })
    expect(outline().style.get('left')).toBe('60px')
    expect(outline().style.get('width')).toBe('1215px')
    click(canvas, { clientX: 600, clientY: 700 })
    expect(post).toHaveBeenCalledWith(
      'pick',
      expect.objectContaining({
        file: 'design/HomeV3.html',
        line: 398,
        rect: { x: 60, y: 11840, width: 1215, height: 344 },
      }),
    )
  })

  it('looks through a floating unstamped overlay outside any stamped parent', () => {
    const button = new FakeElement(
      true,
      { left: 20, top: 40, width: 80, height: 32, x: 20, y: 40 },
      'button',
      { 'data-irsim-at': 'Card:12' },
    )
    const overlay = new FakeElement(false, { left: 0, top: 0, width: 400, height: 400, x: 0, y: 0 }, 'div')
    const post = vi.fn()
    const { click } = setup(
      '#123456',
      { left: 0, top: 0 },
      post,
      { x: 0, y: 0 },
      { elementsFromPoint: () => [overlay, button] },
    )
    click(overlay, { clientX: 40, clientY: 50 })
    expect(post).toHaveBeenCalledWith(
      'pick',
      expect.objectContaining({ file: 'design/Card.html', line: 12 }),
    )
  })

  it('falls back to the stamped parent when nothing deeper sits under the canvas', () => {
    const { footer, word, canvas } = buildFooterFixture()
    const post = vi.fn()
    const { click } = setup(
      '#123456',
      { left: 0, top: 0 },
      post,
      { x: 0, y: 11260 },
      {
        elementsFromPoint: () => [canvas, footer],
        computedStyle: (el) => ({ visibility: el === word ? 'hidden' : 'visible' }),
      },
    )
    click(canvas, { clientX: 20, clientY: 450 })
    expect(post).toHaveBeenCalledWith(
      'pick',
      expect.objectContaining({ file: 'design/HomeV3.html', line: 396 }),
    )
  })

  it('ignores hidden descendants when the overlay parent itself is visibility:hidden', () => {
    const { footer, word, canvas } = buildFooterFixture()
    const post = vi.fn()
    const { click } = setup(
      '#123456',
      { left: 0, top: 0 },
      post,
      { x: 0, y: 11260 },
      {
        elementsFromPoint: () => [canvas, footer],
        computedStyle: (el) => ({
          visibility: el === footer || el === word ? 'hidden' : 'visible',
        }),
      },
    )
    click(canvas, { clientX: 600, clientY: 700 })
    expect(post).toHaveBeenCalledWith(
      'pick',
      expect.objectContaining({ file: 'design/HomeV3.html', line: 396 }),
    )
  })
})
