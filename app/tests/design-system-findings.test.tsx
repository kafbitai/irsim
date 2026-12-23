import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { Findings } from '../src/canvas/design-system/rules-tab'

const html = (count: number, boards: number) =>
  renderToStaticMarkup(
    <Findings
      status={{ ruleId: 'r', count, boards: Array.from({ length: boards }, (_, i) => ({ name: `B${i}`, title: `B${i}` })) }}
    />,
  )

test('the count of boards is a closed button, and a problem outside a board does not read as a followed rule', () => {
  expect(html(3, 2)).toContain('aria-expanded="false"')
  expect(html(3, 2)).toContain('2 boards break this rule')
  expect(html(1, 1)).toContain('1 board breaks this rule')
  expect(html(0, 0)).toContain('No board breaks this rule')
  expect(html(2, 0)).toContain('2 problems found')
  expect(html(2, 0)).not.toContain('No board')
})
