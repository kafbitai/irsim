'use client'

import { useServerDown } from './use-server-status'
import { memo, type ReactNode, type SyntheticEvent, useEffect, useRef, useState } from 'react'
import { Button } from '../ui'
import { CopyIcon, LoaderCircle, RotateIcon, TriangleAlert } from '../ui/icons'
import { projectUrl } from './project'
import {
  checkingSeen,
  readThumbError,
  type Retry,
  retryOnOpen,
  type Seen,
  thumbFix,
  thumbIconStyle,
  thumbSummary,
  thumbUrl,
  thumbView,
} from './thumb-model'

function ScreenSized({ children }: { children: ReactNode }) {
  return (
    <div
      className="absolute start-0 top-0 origin-top-left [container-type:size]"
      style={{
        width: 'calc(var(--k, 1) * 100%)',
        height: 'calc(var(--k, 1) * 100%)',
        transform: 'scale(var(--inv, 1))',
      }}
    >
      {children}
    </div>
  )
}

/**
 * `active` is true once the server has said that the thumbnail is rendering. A lazy image far off
 * screen is not requested, and hundreds of running animations keep the main thread busy.
 */
function Pending({
  name,
  active,
  width,
  height,
}: {
  name: string
  active: boolean
  width: number
  height: number
}) {
  const iconStyle = thumbIconStyle(width, height)
  return (
    <div className="flex size-full flex-col items-center justify-center gap-0 overflow-hidden p-0 text-center text-[13px] leading-[18px] text-muted-foreground [@container_(width>=48px)_and_(height>=48px)]:p-2 [@container_(width>=80px)_and_(height>=50px)]:gap-1.5">
      <span className="max-w-full truncate font-medium [@container_(width<80px)]:hidden [@container_(height<50px)]:hidden">
        {name}
      </span>
      <span
        className={`flex items-center gap-0 text-xs whitespace-nowrap motion-reduce:animate-none [@container_(width>=160px)_and_(height>=80px)]:gap-1.5 ${active ? 'animate-pulse' : ''}`}
      >
        <LoaderCircle
          aria-hidden="true"
          style={iconStyle}
          className={`shrink-0 motion-reduce:animate-none ${active ? 'animate-spin' : ''}`}
        />
        <span className="[@container_(width<160px)]:sr-only [@container_(height<80px)]:sr-only">
          Rendering thumbnail
        </span>
      </span>
    </div>
  )
}

const DETAIL = '[@container_(width<200px)]:hidden [@container_(height<140px)]:hidden'

export function Failed({
  name,
  reason,
  width,
  height,
  onCopy,
  onRetry,
}: {
  name: string
  reason: string
  width: number
  height: number
  onCopy: () => void
  onRetry: () => void
}) {
  const serverDown = useServerDown()
  const fix = serverDown ? 'irsim is not answering. Retry when it runs again.' : thumbFix(reason)
  const iconStyle = thumbIconStyle(width, height)
  return (
    <div
      title={reason}
      className="flex size-full flex-col items-center justify-center gap-1 overflow-hidden p-1.5 text-center text-xs text-muted-foreground [@container_(width<48px)]:p-0 [@container_(height<48px)]:p-0 [@container_(width<80px)]:gap-0 [@container_(height<50px)]:gap-0 [@container_(width>=280px)_and_(height>=220px)]:gap-2 [@container_(width>=280px)_and_(height>=220px)]:p-4"
    >
      <span className="max-w-full shrink-0 truncate text-[13px] font-medium [@container_(width<80px)]:hidden [@container_(height<50px)]:hidden [@container_(width>=200px)_and_(height>=140px)_and_(height<170px)]:hidden">
        {name}
      </span>
      <span className="flex shrink-0 items-center gap-0 font-semibold whitespace-nowrap text-destructive [@container_(width>=140px)_and_(height>=60px)]:gap-1.5">
        <TriangleAlert aria-hidden="true" style={iconStyle} className="shrink-0" />
        <span className="[@container_(width<140px)]:sr-only [@container_(height<60px)]:sr-only">
          Thumbnail failed
        </span>
      </span>
      <span dir="auto" className={`line-clamp-2 max-w-full shrink-0 text-foreground wrap-anywhere [@container_(width>=280px)_and_(height>=220px)]:line-clamp-3 ${DETAIL}`}>
        {thumbSummary(reason)}
      </span>
      {fix ? <span className={`line-clamp-2 max-w-full shrink-0 ${DETAIL}`}>{fix}</span> : null}
      <div className="mt-0.5 flex shrink-0 flex-wrap items-center justify-center gap-1.5 [@container_(width<160px)]:hidden [@container_(height<100px)]:hidden">
        <Button
          variant="secondary"
          size="sm"
          aria-label={`Copy for agent: ${name}`}
          icon={<CopyIcon className="size-3.5" />}
          className="pointer-events-auto h-7 text-xs text-foreground in-data-blocked:pointer-events-none in-data-hand:pointer-events-none"
          onPointerDown={(event) => event.button === 0 && event.stopPropagation()}
          onClick={onCopy}
        >
          Copy for agent
        </Button>
        <Button
          variant="secondary"
          size="sm"
          aria-label={`Retry thumbnail: ${name}`}
          icon={<RotateIcon className="size-3.5" />}
          className="pointer-events-auto h-7 text-xs text-foreground in-data-blocked:pointer-events-none in-data-hand:pointer-events-none"
          onPointerDown={(event) => event.button === 0 && event.stopPropagation()}
          disabled={serverDown}
          onClick={onRetry}
        >
          Retry
        </Button>
      </div>
    </div>
  )
}

/** It takes the parts of the board it draws and not the board, so moving 300 frames renders no thumbnail. */
export const Thumbnail = memo(function Thumbnail({
  name,
  hash,
  width,
  height,
  rev,
  opens,
  live,
  sample,
  onStale,
  onQueued,
  onCopyError,
  onImageLoaded,
}: {
  name: string
  hash: string
  width: number
  height: number
  rev: number
  opens: number
  live: boolean
  /** Load the thumbnail even while live, so a device body can sample its status bar color. */
  sample?: boolean | undefined
  onStale: (rev: number, stale: boolean) => void
  onQueued: (name: string, waiting: boolean) => void
  onCopyError: (name: string, reason: string) => void
  onImageLoaded?: ((image: HTMLImageElement) => void) | undefined
}) {
  const [seen, setSeen] = useState<Seen | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retried = useRef<string | null>(null)
  const [retry, setRetry] = useState<Retry>({ opens, generation: 0 })
  const next = retryOnOpen(retry, opens, seen)
  if (next !== retry) setRetry(next)
  const latest = useRef('')
  const src = projectUrl('thumbs.read', { board: name }, { h: `${hash}-${width}x${height}` })
  const url = thumbUrl(src, rev, next.generation, attempt)
  const { requested, picture, reason, waiting } = thumbView(seen, url)

  useEffect(() => {
    latest.current = url
  }, [url])

  useEffect(() => {
    if (!waiting) return
    onQueued(name, true)
    return () => onQueued(name, false)
  }, [waiting, name, onQueued])

  const answered = (next: Seen) => {
    if (latest.current === next.url) setSeen(next)
  }
  // An event of the image's earlier URL may arrive after `url` changed.
  const current = (image: HTMLImageElement) => image.currentSrc.endsWith(url)
  const onLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    if (!current(event.currentTarget)) return
    retried.current = null
    setSeen({ url, status: 'loaded' })
    onImageLoaded?.(event.currentTarget)
    void fetch(url)
      .then((response) => {
        const stale = response.headers.get('X-Thumb-Stale') === '1'
        if (stale) answered({ url, status: 'stale' })
        onStale(rev, stale)
      })
      .catch(() => onStale(rev, false))
  }
  const onError = (event: SyntheticEvent<HTMLImageElement>) => {
    if (!current(event.currentTarget)) return
    setSeen((prev) => checkingSeen(prev, url))
    void fetch(url, { cache: 'no-store' })
      .then(readThumbError)
      .then((answer) => {
        if (answer.status !== 'ready') return answered({ url, ...answer })
        // The render ended between the image request and this one, so the image is asked for once more.
        const version = `${src} ${rev} ${next.generation}`
        if (retried.current === version) {
          answered({ url, status: 'failed', reason: 'the thumbnail did not load' })
        } else {
          retried.current = version
          setAttempt((value) => value + 1)
        }
      })
      .catch(() => answered({ url, status: 'failed', reason: 'the thumbnail request failed' }))
  }
  const onRetry = () => {
    retried.current = null
    setSeen({ url, status: 'pending' })
    void fetch(projectUrl('thumbs.queue'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ board: name, force: true }),
    })
      .then(async (response) => {
        if (!response.ok) {
          answered({ url, status: 'failed', reason: `the thumbnail request failed (${response.status})` })
          return
        }
        const counts = (await response.json().catch(() => null)) as { queued?: number } | null
        if (!counts?.queued) {
          setRetry((prev) => ({ ...prev, generation: prev.generation + 1 }))
        }
      })
      .catch(() => answered({ url, status: 'failed', reason: 'the thumbnail request failed' }))
  }
  return (
    <div className={`absolute inset-0 overflow-hidden ${picture ? 'bg-white' : 'bg-secondary'}`}>
      {picture || live ? null : (
        <ScreenSized>
          {reason ? (
            <Failed
              name={name}
              reason={reason}
              width={width}
              height={height}
              onCopy={() => onCopyError(name, reason)}
              onRetry={onRetry}
            />
          ) : (
            <Pending name={name} active={waiting} width={width} height={height} />
          )}
        </ScreenSized>
      )}
      {(!live || seen !== null || sample) && requested ? (
        // oxlint-disable-next-line next/no-img-element -- dev canvas thumbnails are served by the project, no optimiser
        <img
          src={url}
          alt=""
          draggable={false}
          loading="lazy"
          decoding="async"
          onLoad={onLoad}
          onError={onError}
          className={`absolute inset-0 size-full object-top ${picture === 'stale' ? 'object-contain' : 'object-cover'} ${picture === 'loaded' ? 'bg-white' : ''} ${picture ? '' : 'opacity-0'}`}
        />
      ) : null}
    </div>
  )
})
