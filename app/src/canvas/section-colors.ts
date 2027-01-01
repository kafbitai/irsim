import type { SectionColor } from '../lib/canvas-layout'

type Tone = {
  /** The light fill of a top level section. A sub-section has none, so no card is drawn in a card. */
  area: string
  /** The border of a top level section. */
  line: string
  /** The border of a sub-section, stronger because it is all the section draws. */
  subLine: string
  /** The label tab, the sidebar dot and the inspector swatch. */
  dot: string
}

const light = (tint: string) => `color-mix(in srgb, ${tint} 60%, var(--canvas))`

const toneOf = (area: string, ink: string): Tone => ({
  area,
  line: `color-mix(in srgb, ${ink} 30%, transparent)`,
  subLine: `color-mix(in srgb, ${ink} 55%, transparent)`,
  dot: ink,
})

/** The colors of each section color, in one place for every part that draws one. Tokens only. */
export const SECTION_TONES: Record<SectionColor, Tone> = {
  gray: toneOf('var(--secondary)', 'var(--muted-foreground)'),
  blue: toneOf(light('var(--info)'), 'var(--info-foreground)'),
  green: toneOf(light('var(--success)'), 'var(--success-foreground)'),
  amber: toneOf(light('var(--warning)'), 'var(--warning-foreground)'),
  purple: toneOf(light('var(--rented)'), 'var(--rented-foreground)'),
  red: toneOf(light('var(--destructive-tint)'), 'var(--destructive)'),
}
