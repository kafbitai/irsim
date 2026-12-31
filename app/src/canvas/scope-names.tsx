import { cn } from '../ui'
import { BoxSelect, File, RectangleHorizontal, X } from '../ui/icons'
import type { ScopeNames } from './composer-model'

const ICON = { page: File, section: BoxSelect, board: RectangleHorizontal } as const

/**
 * What a prompt is about: up to `max` names and the count of the rest. Each name is isolated and
 * cut at its own end, so a right to left name keeps its direction and the names keep their order.
 */
export function ScopeLabel({ scope, max }: { scope: ScopeNames; max: number }) {
  const Icon = ICON[scope.kind]
  const shown = scope.names.slice(0, max)
  return (
    <>
      <Icon aria-hidden="true" className="size-3 shrink-0" />
      <span className="flex min-w-0 gap-1">
        {shown.map((name, index) => (
          <span key={`${index}-${name}`} className="flex min-w-0 gap-1">
            {index > 0 ? <span aria-hidden="true">·</span> : null}
            <bdi className="truncate">{name}</bdi>
          </span>
        ))}
      </span>
    </>
  )
}

export function ScopeChip({
  scope,
  max = 2,
  large = false,
  fill = false,
  onRemove,
}: {
  scope: ScopeNames
  max?: number
  /** The composer chip, as high as the controls beside it. */
  large?: boolean
  /** Take the free width of the row. */
  fill?: boolean
  onRemove?: (() => void) | undefined
}) {
  const rest = scope.names.length - max
  return (
    <>
      <span
        title={scope.names.join(', ')}
        className={cn(
          'inline-flex min-w-0 items-center gap-1 rounded-md border border-border-strong bg-card ps-1.5 pe-2 text-xs font-medium text-foreground',
          large ? 'h-7 ps-2 pointer-coarse:h-11' : 'h-5.5',
          fill && 'flex-1',
          onRemove && 'pe-0.5',
        )}
      >
        <ScopeLabel scope={scope} max={max} />
        {onRemove ? (
          <button
            type="button"
            aria-label="Remove context"
            title="Ask about the page instead"
            onClick={onRemove}
            className="ms-auto inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent p-0 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:size-8"
          >
            <X aria-hidden="true" className="size-3" />
          </button>
        ) : null}
      </span>
      {rest > 0 ? <span className="shrink-0 text-xs font-medium text-foreground">+{rest}</span> : null}
    </>
  )
}
