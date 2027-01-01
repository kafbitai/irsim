'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { type ReactNode, Suspense, useCallback, useEffect } from 'react'
import { useEvents } from './comments/use-events'
import { KeepDrafts } from './kept-drafts'
import { knownSearch } from './known-search'
import { LoadError } from './load-error'
import { PageCanvas } from './page-canvas'
import { usePagesChanged } from './page-menu'
import { projectUrl } from './project'
import { useMountEffect } from './use-mount-effect'
import type { PageManifest, PageSummary } from './types'
import { type ApiState, useApi } from './use-api'

export const STATUS_TEXT =
  'flex h-screen flex-col items-center justify-center gap-3 text-sm text-muted-foreground'

/** Wraps every route in the LTR chrome shell; the boards inside the frames keep their own direction. */
const NATIVE_MENU = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

export function Shell({ children }: { children: ReactNode }) {
  useMountEffect(() => {
    const block = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (event.defaultPrevented || target?.closest(NATIVE_MENU)) return
      event.preventDefault()
    }
    document.addEventListener('contextmenu', block)
    return () => document.removeEventListener('contextmenu', block)
  })
  return (
    <div dir="ltr" lang="en" className="min-h-screen bg-canvas text-foreground">
      <Suspense fallback={null}>{children}</Suspense>
    </div>
  )
}

/** `/p/<pageId>` is that page's canvas; `?play=canvas|full` plays `?board=`. */
export function PageRoute({
  pageId,
  projectName,
  branchName,
}: {
  pageId: string
  projectName?: string | undefined
  branchName?: string | undefined
}) {
  return (
    <Shell>
      <PageData key={pageId} pageId={pageId} projectName={projectName} branchName={branchName} />
    </Shell>
  )
}

function PageData({
  pageId,
  projectName,
  branchName,
}: {
  pageId: string
  projectName?: string | undefined
  branchName?: string | undefined
}) {
  const params = useSearchParams()
  const board = params.get('board')
  const play = params.get('play')
  const manifest = useApi<PageManifest>(projectUrl('pages.read', { page: pageId }))
  const pages = useApi<PageSummary[]>(projectUrl('pages.list'))
  usePagesChanged(pages.refetch)
  const refetchManifest = manifest.refetch
  const refetchPages = pages.refetch
  const onCanvasChange = useCallback(() => {
    refetchManifest()
    refetchPages()
  }, [refetchManifest, refetchPages])
  const { catchUp: catchUpManifest } = manifest
  const { catchUp: catchUpPages } = pages
  const onRevision = useCallback(
    (revision: string) => {
      catchUpPages(revision)
      return catchUpManifest(revision)
    },
    [catchUpManifest, catchUpPages],
  )

  const loadedPage = manifest.status === 'ready' ? manifest.data : null
  const loadedPages = pages.status === 'ready' ? pages.data : null
  useEffect(() => {
    if (loadedPages) knownSearch.pages(loadedPages)
    if (loadedPage) knownSearch.page(loadedPage)
  }, [loadedPage, loadedPages])

  if (manifest.status === 'ready') {
    return (
      <KeepDrafts>
        <PageCanvas
          manifest={manifest.data}
          sentAt={manifest.sentAt}
          onCanvasChange={onCanvasChange}
          onRevision={onRevision}
          pages={pages.status === 'ready' ? pages.data : []}
          focus={board}
          play={play === 'full' || play === 'canvas' ? play : null}
          projectName={projectName}
          branchName={branchName}
        />
      </KeepDrafts>
    )
  }
  return (
    <>
      {manifest.status === 'loading' ? null : <PageReturn onChange={onCanvasChange} onRevision={onRevision} />}
      <Status state={manifest} missing={`No page named ${pageId}.`} onRetry={onCanvasChange} />
    </>
  )
}

const noop = () => {}

/** Listens while the page is missing, so it shows again when `canvas.json` or the page comes back. */
function PageReturn({ onChange, onRevision }: { onChange: () => void; onRevision: (revision: string) => void }) {
  useEvents({ onBoard: onChange, onComments: noop, onCanvas: onChange, onRevision })
  return null
}

export function Status({
  state,
  missing,
  onRetry,
}: {
  state: ApiState<unknown>
  missing: string
  onRetry: () => void
}) {
  if (state.status === 'loading') return <div className={STATUS_TEXT}>Loading</div>
  if (state.status === 'failed') {
    return <LoadError message={state.message} url={state.url} problem={state.problem} onRetry={onRetry} />
  }
  return (
    <div className={STATUS_TEXT}>
      <p>{missing}</p>
      <Link href="/" className="underline">
        All pages
      </Link>
    </div>
  )
}
