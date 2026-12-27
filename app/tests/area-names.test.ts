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
      'Added',
    ])
  })

  it('tells a moved element from a changed one', () => {
    const before = drawn('0.1', 'Total', [0, 100, 80, 20])
    expect(named([before], [{ ...before, y: 112 }])).toEqual(['Text "Total"', 'Moved 12 px down'])
    expect(named([before], [{ ...before, color: 'red', weight: '600' }])).toEqual([
      'Text "Total"',
      'Text color and bolder text',
    ])
    expect(named([before], [{ ...before, fill: 'blue', border: '1px solid red' }])).toEqual([
      'Text "Total"',
      'New color and border',
    ])
  })

  it('follows a button whose text and place changed', () => {
    const button = { tag: 'button' }
    expect(named([drawn('0.1', 'Invite', [300, 10, 60, 34], button)], [drawn('0.1', 'Invite people', [250, 10, 110, 34], button)])).toEqual([
      'Button "Invite people"',
      'Was "Invite"',
    ])
  })

  it('says what was removed', () => {
    expect(named([drawn('0.1', 'Total', [0, 100, 80, 20])], [])).toEqual(['Text "Total"', 'Removed'])
  })

  it('names the nearest labeled element when nothing in the area explains the pixels', () => {
    const page = drawn('0', '', [0, 0, 400, 400])
    const team = drawn('0.1', 'Team', [120, 140, 20, 20])
    expect(named([page, team], [page, team], { x: 146, y: 144, width: 16, height: 16 })).toEqual([
      'Next to "Team"',
      'Something small changed here',
    ])
  })

  it('says In when the nearest element contains the area and skips joined container labels', () => {
    const wrapper = drawn('0.1', 'Team Invite Cancel', [100, 100, 200, 80], { text: '' })
    const team = drawn('0.1.0', 'Team', [110, 110, 100, 40])
    const invite = drawn('0.1.1', 'Invite', [220, 110, 60, 30])
    expect(
      named([wrapper, team, invite], [wrapper, team, invite], { x: 120, y: 120, width: 16, height: 16 }),
    ).toEqual(['In "Team"', 'Something small changed here'])
  })

  it('gives no name when no element has a label', () => {
    const page = drawn('0', '', [0, 0, 400, 400])
    expect(named([page], [page])).toEqual([undefined, undefined])
    // A box around the area only grew.
    expect(named([page], [{ ...page, height: 460 }], { x: 0, y: 0, width: 40, height: 40 })).toEqual([undefined, undefined])
  })
})
