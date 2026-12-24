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
      className="absolute rounded-md border-2 border-play-solid"
      style={{ left: area.x, top: area.y, width: area.width, height: area.height }}
    />
  )
}
