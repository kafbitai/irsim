'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ComponentEntry } from '../../lib/design-system'
import { cn } from '../../ui'
import { BOARD_FRAME, postToFrame } from '../board-frame'
import { frameUrl } from '../project'
import { useTheme } from '../use-theme'
import { fitTo, measuredOf } from './preview-fit'

type State = { status: 'loading' | 'failed' } | { status: 'ready'; transform: string; background: string }

/** A component board drawn live in the theme of the page. */
export function ComponentPreview({
  component,
  padding,
  className,
}: {
  component: ComponentEntry
  padding: number
  className: string
}) {
  const { theme } = useTheme()
  const { frame, rev, width, height } = component
  const src = frameUrl(frame, { canvas: '1', theme, h: rev ?? '' })
  return (
    <span aria-hidden="true" inert className={cn('relative block overflow-hidden bg-shell', className)}>
      <Live key={src} src={src} width={width} height={height} padding={padding} />
    </span>
  )
}

function Live({
  src,
  width,
  height,
  padding,
}: {
  src: string
  width: number
  height: number
  padding: number
}) {
  const box = useRef<HTMLSpanElement>(null)
  const iframe = useRef<HTMLIFrameElement>(null)
  const [state, setState] = useState<State>({ status: 'loading' })

  const measure = useCallback(() => postToFrame(iframe.current?.contentWindow, { type: 'measure' }), [])
  const fit = useCallback((details: unknown) => {
    const size = box.current?.getBoundingClientRect()
    const measured = measuredOf(details)
    if (!measured || !size?.width) return
    const { content, background } = measured
    const { scale, x, y } = fitTo(content, {
      width: size.width - padding * 2,
      height: size.height - padding * 2,
    })
    setState({
      status: 'ready',
      transform: `translate(${x + padding}px, ${y + padding}px) scale(${scale})`,
      background,
    })
  }, [padding])

  const ready = state.status === 'ready'
  useEffect(() => {
    const listen = (event: MessageEvent<{ type?: string; details?: unknown } | null>) => {
      if (event.source !== iframe.current?.contentWindow) return
      if (event.data?.type === 'ready') measure()
      if (event.data?.type === 'measured') fit(event.data.details)
      if (event.data?.type === 'error') setState({ status: 'failed' })
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [fit, measure])
  useEffect(() => {
    if (!ready || !box.current) return
    const observer = new ResizeObserver(measure)
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [ready, measure])

  return (
    <span
      ref={box}
      className="absolute inset-0 flex items-center justify-center"
      style={ready ? { backgroundColor: state.background } : undefined}
    >
      {state.status === 'failed' ? (
        <span className="text-xs text-muted-foreground">No preview</span>
      ) : (
        <>
          {ready ? null : (
            <span className="h-1/2 w-2/3 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
          )}
          <iframe
            ref={iframe}
            title="Component preview"
            tabIndex={-1}
            loading="lazy"
            {...BOARD_FRAME}
            src={src}
            className="pointer-events-none absolute top-0 left-0 block max-w-none origin-top-left border-0"
            style={{ width, height, opacity: ready ? 1 : 0, transform: ready ? state.transform : undefined }}
          />
        </>
      )}
    </span>
  )
}
