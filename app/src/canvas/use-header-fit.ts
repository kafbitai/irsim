import { type RefObject, useLayoutEffect, useRef, useState } from 'react'

/** The title is cut at this width before the header gives way to the compact one. */
const TITLE_MAX = 160
/** Room for a longer size name or zoom value than the one that was measured. */
const SLACK = 16

const styleSize = (value: string) => Number.parseFloat(value) || 0

const rowWidth = (row: Element) => {
  const widths = [...row.children]
    .filter((child) => !child.hasAttribute('data-spare'))
    .map((child) =>
      child.hasAttribute('data-title') ? Math.min(child.scrollWidth, TITLE_MAX) : child.scrollWidth,
    )
  return (
    widths.reduce((sum, width) => sum + width, 0) +
    styleSize(getComputedStyle(row).columnGap) * Math.max(widths.length - 1, 0)
  )
}

type Size = { width: number; height: number }

/**
 * Whether the full Play header fits `root`. The header is measured once per `key` while it is
 * rendered, so a long title or a browser zoom counts and the choice does not change back and forth.
 */
export function useHeaderFit(root: RefObject<HTMLElement | null>, key: string) {
  const header = useRef<HTMLElement>(null)
  const [size, setSize] = useState<Size | null>(null)
  const [need, setNeed] = useState<{ key: string; start: number; total: number } | null>(null)
  const measured = need?.key === key ? need : null

  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const read = () => setSize({ width: element.clientWidth, height: element.clientHeight })
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [root])

  useLayoutEffect(() => {
    if (measured || !header.current) return
    const style = getComputedStyle(header.current)
    const [start = 0, ...rest] = [...header.current.children].map(rowWidth)
    const gaps =
      styleSize(style.columnGap) * rest.length +
      styleSize(style.paddingLeft) +
      styleSize(style.paddingRight)
    setNeed({ key, start, total: rest.reduce((sum, width) => sum + width, start) + gaps + SLACK })
  }, [key, measured])

  return {
    header,
    startWidth: measured?.start,
    compact: measured !== null && size !== null && size.width < measured.total,
    /** A phone held sideways: a sheet along the bottom would cover the whole board. */
    short: size !== null && size.height < 500 && size.width >= 600,
  }
}
