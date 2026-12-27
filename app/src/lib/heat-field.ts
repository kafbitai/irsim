import { type HeatMap, SQUARE } from './heat-map'

/** Strength of each heat level. Text under the strongest level stays readable. */
export const LEVELS = [0.22, 0.38, 0.54, 0.7] as const

/** Grid spacing of the heat field, in board pixels. */
export const FIELD_STEP = 4

/** Default Gaussian spread, in board pixels. */
export const DEFAULT_SIGMA = 14

export type HeatField = {
  width: number
  height: number
  /** Strength at each grid point, from 0 to 0.7, row by row. */
  data: Float32Array
}

/**
 * Turns changed squares into a smooth strength field (1 point per 4 px).
 * Each point takes the maximum Gaussian-weighted strength from nearby cells so
 * a single small change keeps its peak and large areas do not get darker.
 * A 3x3 box blur then softens the steps between levels.
 */
export const heatField = (heat: HeatMap, sigma = DEFAULT_SIGMA): HeatField => {
  if (heat.cells.length === 0 || heat.width <= 0 || heat.height <= 0) {
    return { width: 0, height: 0, data: new Float32Array(0) }
  }
  const width = Math.ceil(heat.width / FIELD_STEP)
  const height = Math.ceil(heat.height / FIELD_STEP)
  const base = new Float32Array(width * height)
  const perSquare = SQUARE / FIELD_STEP

  for (let at = 0; at < heat.cells.length; at += 3) {
    const column = heat.cells[at]!
    const row = heat.cells[at + 1]!
    const level = Math.max(1, Math.min(LEVELS.length, heat.cells[at + 2]!))
    const strength = LEVELS[level - 1]!
    const x0 = Math.max(0, column * perSquare)
    const y0 = Math.max(0, row * perSquare)
    const x1 = Math.min(width, x0 + perSquare)
    const y1 = Math.min(height, y0 + perSquare)
    for (let y = y0; y < y1; y += 1) {
      const offset = y * width
      for (let x = x0; x < x1; x += 1) {
        if (strength > base[offset + x]!) base[offset + x] = strength
      }
    }
  }

  const radius = Math.ceil((3 * sigma) / FIELD_STEP)
  const denom = 2 * sigma * sigma
  const kernel = new Float32Array(radius + 1)
  kernel[0] = 1
  for (let d = 1; d <= radius; d += 1) {
    const px = d * FIELD_STEP
    kernel[d] = Math.exp(-(px * px) / denom)
  }

  // Separable max-Gaussian: horizontal pass, then vertical pass.
  const temp = new Float32Array(width * height)
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width
    for (let x = 0; x < width; x += 1) {
      const value = base[rowOffset + x]!
      if (value === 0) continue
      const left = Math.max(0, x - radius)
      const right = Math.min(width - 1, x + radius)
      for (let nx = left; nx <= right; nx += 1) {
        const candidate = value * kernel[Math.abs(nx - x)]!
        const idx = rowOffset + nx
        if (candidate > temp[idx]!) temp[idx] = candidate
      }
    }
  }

  const dilated = new Float32Array(width * height)
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width
    const top = Math.max(0, y - radius)
    const bottom = Math.min(height - 1, y + radius)
    for (let x = 0; x < width; x += 1) {
      const value = temp[rowOffset + x]!
      if (value === 0) continue
      for (let ny = top; ny <= bottom; ny += 1) {
        const candidate = value * kernel[Math.abs(ny - y)]!
        const idx = ny * width + x
        if (candidate > dilated[idx]!) dilated[idx] = candidate
      }
    }
  }

  // Small 3x3 box blur to soften transitions between levels.
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y += 1) {
    const y0 = y > 0 ? y - 1 : 0
    const y1 = y < height - 1 ? y + 1 : height - 1
    for (let x = 0; x < width; x += 1) {
      const x0 = x > 0 ? x - 1 : 0
      const x1 = x < width - 1 ? x + 1 : width - 1
      let sum = 0
      let count = 0
      for (let ny = y0; ny <= y1; ny += 1) {
        const rowOffset = ny * width
        for (let nx = x0; nx <= x1; nx += 1) {
          sum += dilated[rowOffset + nx]!
          count += 1
        }
      }
      out[y * width + x] = sum / count
    }
  }

  return { width, height, data: out }
}
