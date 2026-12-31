'use client'

import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '../ui'

export const SEARCH_LABEL = 'Search boards, sections and actions'

const MAC_PATTERN = /mac|iphone|ipad|ipod/i

export function isMacPlatform(platform?: string): boolean {
  if (typeof platform === 'string') return MAC_PATTERN.test(platform)
  if (typeof navigator === 'undefined') return false
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  const candidate = nav.userAgentData?.platform || navigator.platform || navigator.userAgent || ''
  return MAC_PATTERN.test(candidate)
}

export function searchShortcutLabel(mac: boolean): string {
  return mac ? '⌘K' : 'Ctrl K'
}

export function useSearchShortcutLabel(): string {
  const [label, setLabel] = useState('Ctrl K')
  useEffect(() => {
    setLabel(searchShortcutLabel(isMacPlatform()))
  }, [])
  return label
}

export function SearchTrigger({
  onClick,
  showHint = true,
  className,
  hintClassName,
}: {
  onClick: () => void
  showHint?: boolean
  className?: string
  hintClassName?: string
}) {
  const shortcut = useSearchShortcutLabel()
  return (
    <button
      type="button"
      aria-label={SEARCH_LABEL}
      onClick={onClick}
      className={cn(
        'flex h-8 w-full max-w-105 cursor-pointer items-center gap-2 rounded-md border-0 bg-control ps-2.5 pe-2 text-start text-[13px] text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring',
        className,
      )}
    >
      <Search size={16} aria-hidden="true" className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{SEARCH_LABEL}</span>
      {showHint ? (
        <kbd
          className={cn(
            'shrink-0 rounded border border-border bg-muted px-1.5 font-sans text-[11px] leading-[18px]',
            hintClassName,
          )}
        >
          {shortcut}
        </kbd>
      ) : null}
    </button>
  )
}
