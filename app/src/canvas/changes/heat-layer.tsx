import { type HeatArea, type HeatMap, SQUARE } from '../../lib/heat-map'

/** How strong each level is. The text under the strongest one can still be read. */
export const LEVELS = [0.22, 0.38, 0.54, 0.7]

/** One path for each level, so thousands of squares stay four elements. */
const pathOf = (cells: number[], level: number): string => {
  let path = ''
  for (let at = 0; at < cells.length; at += 3) {
    if (cells[at + 2] === level) path += `M${cells[at]! * SQUARE} ${cells[at + 1]! * SQUARE}h${SQUARE}v${SQUARE}h-${SQUARE}z`
  }
  return path
}

export function HeatLayer({ heat }: { heat: HeatMap }) {
  const count = heat.areas.length + heat.more
  return (
    <svg
      role="img"
      aria-label={`Heat map: ${count} changed ${count === 1 ? 'area' : 'areas'}`}
      width={heat.width}
      height={heat.height}
      className="absolute top-0 left-0 block fill-highlight"
      shapeRendering="crispEdges"
    >
      {LEVELS.map((opacity, index) => (
        <path key={opacity} d={pathOf(heat.cells, index + 1)} opacity={opacity} />
      ))}
    </svg>
  )
}

export function AreaOutline({ area }: { area: HeatArea }) {
  return (
    <span
      className="pointer-events-none absolute rounded-md border-2 border-play-solid"
      style={{ left: area.x, top: area.y, width: area.width, height: area.height }}
    />
  )
}

export const MARKER_SIZE = 22
const MARKER_GAP = 6
const EDGE = 2

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, Math.max(min, max)))

/**
 * Places a numbered marker beside `area` in the first side with free space (left, right, above,
 * below) so it never covers the element itself.
 */
export function placeAreaMarker(
  area: HeatArea,
  stage: { width: number; height: number },
  size = MARKER_SIZE,
  gap = MARKER_GAP,
): { left: number; top: number } {
  const maxLeft = stage.width - size - EDGE
  const maxTop = stage.height - size - EDGE
  const centeredTop = clamp(area.y + (area.height - size) / 2, EDGE, maxTop)
  const centeredLeft = clamp(area.x + (area.width - size) / 2, EDGE, maxLeft)
  if (area.x - gap - size >= EDGE) return { left: area.x - gap - size, top: centeredTop }
  if (area.x + area.width + gap <= maxLeft) return { left: area.x + area.width + gap, top: centeredTop }
  if (area.y - gap - size >= EDGE) return { left: centeredLeft, top: area.y - gap - size }
  if (area.y + area.height + gap <= maxTop) return { left: centeredLeft, top: area.y + area.height + gap }
  return { left: EDGE, top: EDGE }
}

/** Numbered buttons next to each changed area, clickable to select the matching row. */
export function AreaMarkers({
  areas,
  width,
  height,
  selected,
  onSelect,
}: {
  areas: HeatArea[]
  width: number
  height: number
  selected: number | null
  onSelect: (index: number) => void
}) {
  return (
    <>
      {areas.map((area, index) => {
        const spot = placeAreaMarker(area, { width, height })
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
            style={{ left: spot.left, top: spot.top, width: MARKER_SIZE, height: MARKER_SIZE }}
            className={`pointer-events-auto absolute flex cursor-pointer items-center justify-center rounded-full border p-0 text-[11px] font-semibold tabular-nums shadow-sm focus-visible:outline-2 focus-visible:outline-ring ${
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
