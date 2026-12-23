import { BoxSelect, File, RectangleHorizontal } from '../ui/icons'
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

export function ScopeChip({ scope }: { scope: ScopeNames }) {
  const rest = scope.names.length - 2
  return (
    <>
      <span
        title={scope.names.join(', ')}
        className="inline-flex h-5.5 min-w-0 items-center gap-1 rounded-md border border-border-strong bg-card ps-1.5 pe-2 text-xs font-medium text-foreground"
      >
        <ScopeLabel scope={scope} max={2} />
      </span>
      {rest > 0 ? <span className="shrink-0 text-xs font-medium text-foreground">+{rest}</span> : null}
    </>
  )
}
