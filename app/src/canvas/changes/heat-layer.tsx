import { useMemo } from 'react'
import { heatField, LEVELS } from '../../lib/heat-field'
import type { HeatArea, HeatMap } from '../../lib/heat-map'

export { LEVELS }

const maskUrlOf = (heat: HeatMap): string | null => {
  if (typeof document === 'undefined') return null
  const field = heatField(heat)
  if (field.width === 0 || field.height === 0) return null
  const canvas = document.createElement('canvas')
  canvas.width = field.width
  canvas.height = field.height
  const context = canvas.getContext('2d')
  if (!context) return null
  const image = context.createImageData(field.width, field.height)
  const pixels = image.data
  for (let i = 0; i < field.data.length; i += 1) {
    const p = i * 4
    pixels[p] = 255
    pixels[p + 1] = 255
    pixels[p + 2] = 255
    pixels[p + 3] = Math.round(Math.min(1, Math.max(0, field.data[i]!)) * 255)
  }
  context.putImageData(image, 0, 0)
  return canvas.toDataURL()
}

export function HeatLayer({ heat }: { heat: HeatMap }) {
  const count = heat.areas.length + heat.more
  const maskUrl = useMemo(() => maskUrlOf(heat), [heat])
  const label = `Heat map: ${count} changed ${count === 1 ? 'area' : 'areas'}`
  if (!maskUrl) {
    return (
      <div
        role="img"
        aria-label={label}
        className="pointer-events-none absolute top-0 left-0"
        style={{ width: heat.width, height: heat.height }}
      />
    )
  }
  const mask = `url(${maskUrl})`
  return (
    <div
      role="img"
      aria-label={label}
      className="pointer-events-none absolute top-0 left-0"
      style={{
        width: heat.width,
        height: heat.height,
        background: 'var(--highlight)',
        WebkitMaskImage: mask,
        maskImage: mask,
        WebkitMaskSize: '100% 100%',
        maskSize: '100% 100%',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
      }}
    />
  )
}

export function AreaOutline({ area, scale = 1 }: { area: HeatArea; scale?: number }) {
  const s = scale > 0 ? scale : 1
  return (
    <span
      className="pointer-events-none absolute border-play-solid"
      style={{
        left: area.x,
        top: area.y,
        width: area.width,
        height: area.height,
        borderWidth: 2 / s,
        borderRadius: 6 / s,
      }}
    />
  )
}

export const MARKER_SIZE = 22
const MARKER_GAP = 6
const EDGE = 2

type Spot = { left: number; top: number }

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, Math.max(min, max)))

const boxesOverlap = (a: Spot, b: Spot, size: number): boolean =>
  a.left < b.left + size &&
  a.left + size > b.left &&
  a.top < b.top + size &&
  a.top + size > b.top

const candidatesFor = (
  area: HeatArea,
  stage: { width: number; height: number },
  size: number,
  gap: number,
  edge: number,
): Spot[] => {
  const maxLeft = stage.width - size - edge
  const maxTop = stage.height - size - edge
  const centeredTop = clamp(area.y + (area.height - size) / 2, edge, maxTop)
  const centeredLeft = clamp(area.x + (area.width - size) / 2, edge, maxLeft)
  const spots: Spot[] = []
  if (area.x - gap - size >= edge) spots.push({ left: area.x - gap - size, top: centeredTop })
  if (area.x + area.width + gap <= maxLeft) spots.push({ left: area.x + area.width + gap, top: centeredTop })
  if (area.y - gap - size >= edge) spots.push({ left: centeredLeft, top: area.y - gap - size })
  if (area.y + area.height + gap <= maxTop) spots.push({ left: centeredLeft, top: area.y + area.height + gap })
  return spots
}

/**
 * Places numbered markers beside each area at screen-consistent size (`size = 22 / scale`,
 * `gap = 6 / scale`), avoiding the element and any previously placed marker.
 */
export function placeAreaMarkers(
  areas: HeatArea[],
  stage: { width: number; height: number },
  scale = 1,
): Spot[] {
  const s = scale > 0 ? scale : 1
  const size = MARKER_SIZE / s
  const gap = MARKER_GAP / s
  const edge = EDGE / s
  const maxLeft = stage.width - size - edge
  const maxTop = stage.height - size - edge
  const placed: Spot[] = []
  for (const area of areas) {
    const candidates = candidatesFor(area, stage, size, gap, edge)
    const clear = candidates.find((spot) => !placed.some((other) => boxesOverlap(spot, other, size)))
    if (clear) {
      placed.push(clear)
      continue
    }
    // If every preferred side is already taken, step along the side until clear.
    let fallback: Spot | undefined
    const step = size + gap
    for (const base of candidates) {
      for (const dir of [1, -1]) {
        for (let n = 1; n <= 10; n += 1) {
          const shifted = {
            left: clamp(base.left, edge, maxLeft),
            top: clamp(base.top + dir * n * step, edge, maxTop),
          }
          if (!placed.some((other) => boxesOverlap(shifted, other, size))) {
            fallback = shifted
            break
          }
        }
        if (fallback) break
      }
      if (fallback) break
    }
    placed.push(fallback ?? candidates[0] ?? { left: edge, top: edge })
  }
  return placed
}

/** Places a single numbered marker beside `area` in the first side with free space. */
export function placeAreaMarker(
  area: HeatArea,
  stage: { width: number; height: number },
  scale = 1,
): Spot {
  return placeAreaMarkers([area], stage, scale)[0]!
}

/** Numbered buttons next to each changed area, sized in screen pixels at every stage scale. */
export function AreaMarkers({
  areas,
  width,
  height,
  scale = 1,
  selected,
  onSelect,
}: {
  areas: HeatArea[]
  width: number
  height: number
  scale?: number
  selected: number | null
  onSelect: (index: number) => void
}) {
  const s = scale > 0 ? scale : 1
  const size = MARKER_SIZE / s
  const spots = placeAreaMarkers(areas, { width, height }, s)
  return (
    <>
      {areas.map((area, index) => {
        const spot = spots[index]!
        const active = selected === index
        return (
          <button
            key={`${area.x},${area.y},${area.width},${area.height}`}
            type="button"
            aria-label={`Change ${index + 1}`}
            aria-pressed={active}
            onClick={(event) => {
              event.stopPropagation()
              onSelect(index)
            }}
            style={{
              left: spot.left,
              top: spot.top,
              width: size,
              height: size,
              fontSize: 11 / s,
              borderWidth: 1 / s,
            }}
            className={`pointer-events-auto absolute flex cursor-pointer items-center justify-center rounded-full p-0 font-semibold tabular-nums shadow-sm focus-visible:outline-2 focus-visible:outline-ring ${
              active
                ? 'border-play-solid bg-play-solid text-white'
                : 'border-border-strong bg-card text-foreground hover:bg-accent'
            }`}
          >
            {index + 1}
          </button>
        )
      })}
    </>
  )
}
