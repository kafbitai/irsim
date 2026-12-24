import { describe, expect, it } from 'vitest'
import { jsonProblem } from '../src/lib/json-problem'

const at = (text: string) => {
  const problem = jsonProblem(text)
  return problem && [problem.line, problem.column, problem.reason]
}

describe('jsonProblem', () => {
  it('finds nothing in what JSON.parse accepts', () => {
    const text = JSON.stringify({ a: [1, -2.5e3, true, null, 'q"\\\n\u00e9', {}, []], b: { c: '' } }, null, 2)
    expect(jsonProblem(text)).toBeNull()
  })

  it('points at the place where a canvas.json stops being JSON', () => {
    expect(at('{\n  "pages": [\n    { "boards": [, {}] }\n  ]\n}')).toEqual([3, 18, 'A comma stands where a board should be.'])
    expect(at('{ "a": [1, 2,] }')).toEqual([1, 13, 'The last item has a comma after it.'])
    expect(at('{\n  "a": 1\n  "b": 2\n}')).toEqual([3, 3, 'A comma is missing before this.'])
    expect(at('{ "a" 1 }')).toEqual([1, 7, 'A colon is missing before this.'])
    expect(at('{ "a": [1 }')).toEqual([1, 11, 'This does not close the "[" that is open.'])
    expect(at('{ "a": "x\ny" }')).toEqual([1, 8, 'This text has no closing quote, or a character that JSON does not allow.'])
    expect(at('{ "a": 1')).toEqual([1, 9, 'The file ends before the JSON is complete.'])
    expect(at('')).toEqual([1, 1, 'The file ends before the JSON is complete.'])
    expect(at('<<<<<<< HEAD\n{}')).toEqual([1, 1, 'This is not a JSON value.'])
  })

  it('keeps the place of the problem in a line that is one very long', () => {
    const text = `{ "a": "${'x'.repeat(500)}", "boards": [,], "b": "${'y'.repeat(500)}" }`
    const [line] = jsonProblem(text)?.lines ?? []
    expect(line?.text).toContain('"boards": [,]')
    expect(line?.text.length).toBeLessThan(70)
  })
})
