import { cn } from '../ui'

/** A row of joined buttons that picks one of a few views. */
export function Segments<T extends string>({
  label,
  options,
  value,
  onPick,
  className,
}: {
  label: string
  options: { id: T; label: string }[]
  value: T
  onPick: (id: T) => void
  className?: string
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn('inline-flex items-center gap-0.5 rounded-[10px] border border-border bg-card p-0.5 max-lg:w-full', className)}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onPick(option.id)}
          className={`inline-flex h-11 cursor-pointer items-center justify-center rounded-lg border-0 px-1.5 text-[13px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring min-w-0 max-lg:flex-1 lg:h-[30px] lg:px-3 ${
            option.id === value ? 'bg-secondary font-semibold text-foreground' : 'bg-transparent font-medium text-muted-foreground'
          }`}
        >
          <span className="max-w-40 truncate">{option.label}</span>
        </button>
      ))}
    </div>
  )
}
