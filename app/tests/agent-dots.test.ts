import { expect, it } from 'vitest'
import { dotsOf } from '../src/ui/agent-dots'

it('keeps the pattern of a board between renders and gives another board its own', () => {
  expect(dotsOf('Checkout')).toEqual(dotsOf('Checkout'))
  expect(dotsOf('Checkout')).not.toEqual(dotsOf('Cart'))
  for (const { seconds, delay, still } of dotsOf('Checkout')) {
    expect(seconds).toBeGreaterThanOrEqual(1.2)
    expect(seconds).toBeLessThanOrEqual(2)
    expect(delay).toBeLessThanOrEqual(0)
    expect(still).toBeGreaterThanOrEqual(0.2)
  }
})
