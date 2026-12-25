'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ComponentEntry } from '../../lib/design-system'
import { cn } from '../../ui'
import { frameUrl } from '../project'
import { useTheme } from '../use-theme'
import { fitTo, measureBoard } from './preview-fit'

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

  const fit = useCallback(() => {
    const view = iframe.current?.contentWindow
    const size = box.current?.getBoundingClientRect()
    if (!view?.document.body || !size?.width) return
    const { content, background } = measureBoard(view)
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
    const listen = (event: MessageEvent<{ type?: string } | null>) => {
      if (event.source !== iframe.current?.contentWindow) return
      if (event.data?.type === 'ready') fit()
      if (event.data?.type === 'error') setState({ status: 'failed' })
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [fit])
  useEffect(() => {
    if (!ready || !box.current) return
    const observer = new ResizeObserver(fit)
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [ready, fit])

  return (
    <span
      ref={box}
      className="absolute inset-0 flex items-center justify-center"
      style={ready ? { background: state.background } : undefined}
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
            sandbox="allow-scripts allow-same-origin"
            src={src}
            className="pointer-events-none absolute top-0 left-0 block max-w-none origin-top-left border-0"
            style={{ width, height, opacity: ready ? 1 : 0, transform: ready ? state.transform : undefined }}
          />
        </>
      )}
    </span>
  )
}
