import { describe, expect, it } from 'vitest'
import { type Drawn, nameAreas } from '../src/lib/area-names'

const drawn = (path: string, label: string, box: [x: number, y: number, width: number, height: number], extra: Partial<Drawn> = {}): Drawn => ({
  path,
  tag: 'div',
  text: label,
  label,
  x: box[0],
  y: box[1],
  width: box[2],
  height: box[3],
  fill: 'none',
  border: 'none',
  corners: '0px',
  opacity: '1',
  color: 'black',
  weight: '400',
  textSize: '14px',
  ...extra,
})
const whole = { x: 0, y: 0, width: 400, height: 400 }
const named = (before: Drawn[], after: Drawn[], area = whole) => {
  const [{ what, how } = {}] = nameAreas([area], before, after)
  return [what, how]
}

describe('nameAreas', () => {
  it('names a part once when all of it is new, also when it pushed other parts down', () => {
    const notice = [
      drawn('0.1', '2 invites See', [0, 100, 300, 40], { text: '' }),
      drawn('0.1.0', '2 invites', [10, 110, 80, 20]),
    ]
    expect(named([drawn('0.1', 'Total', [0, 100, 80, 20])], [...notice, drawn('0.2', 'Total', [0, 160, 80, 20])])).toEqual([
      '2 invites See',
      'New element',
    ])
  })

  it('tells a moved element from a changed one', () => {
    const before = drawn('0.1', 'Total', [0, 100, 80, 20])
    expect(named([before], [{ ...before, y: 112 }])).toEqual(['Total', 'Moved 12 px down'])
    expect(named([before], [{ ...before, color: 'red', weight: '600' }])).toEqual(['Total', 'Text color and text weight'])
  })

  it('follows a button whose text and place changed', () => {
    const button = { tag: 'button' }
    expect(named([drawn('0.1', 'Invite', [300, 10, 60, 34], button)], [drawn('0.1', 'Invite people', [250, 10, 110, 34], button)])).toEqual([
      'Invite button',
      'Text: "Invite people"',
    ])
  })

  it('says what was removed', () => {
    expect(named([drawn('0.1', 'Total', [0, 100, 80, 20])], [])).toEqual(['Total', 'Removed'])
  })

  it('gives no name when nothing in the area explains the pixels', () => {
    const page = drawn('0', '', [0, 0, 400, 400])
    expect(named([page], [page])).toEqual([undefined, undefined])
    // A box around the area only grew.
    expect(named([page], [{ ...page, height: 460 }], { x: 0, y: 0, width: 40, height: 40 })).toEqual([undefined, undefined])
  })
})
