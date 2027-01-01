import { type CSSProperties, useMemo } from 'react'

const COLUMNS = 6
const ROWS = 2
const SIZE = 4
const STEP = 8

export type Dot = { x: number; y: number; seconds: number; delay: number; still: number }

/** The dots of one grid. The same seed gives the same pattern, so a render or a reload does not change it. */
export const dotsOf = (seed: string): Dot[] => {
  let value = 2166136261
  for (const letter of seed) value = Math.imul(value ^ letter.charCodeAt(0), 16777619) >>> 0
  const next = () => {
    value = (value + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(value ^ (value >>> 15), value | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
  return Array.from({ length: COLUMNS * ROWS }, (_, at) => {
    const seconds = 1.2 + next() * 0.8
    return {
      x: (at % COLUMNS) * STEP,
      y: Math.floor(at / COLUMNS) * STEP,
      seconds,
      delay: -next() * seconds,
      still: 0.2 + next() * 0.8,
    }
  })
}

/** A grid of small dots that twinkle while an agent works, in the text color. It has no name of its own. */
export function AgentDots({ seed }: { seed: string }) {
  const dots = useMemo(() => dotsOf(seed), [seed])
  const width = COLUMNS * STEP - (STEP - SIZE)
  const height = ROWS * STEP - (STEP - SIZE)
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="currentColor"
      aria-hidden="true"
      className="block shrink-0"
    >
      {dots.map(({ x, y, seconds, delay, still }) => (
        <circle
          key={`${x}-${y}`}
          className="agent-dot"
          cx={x + SIZE / 2}
          cy={y + SIZE / 2}
          r={SIZE / 2}
          style={
            {
              '--dot-time': `${seconds.toFixed(2)}s`,
              '--dot-delay': `${delay.toFixed(2)}s`,
              '--dot-still': still.toFixed(2),
            } as CSSProperties
          }
        />
      ))}
    </svg>
  )
}
