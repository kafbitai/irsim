'use client'

import { useServerDown } from './use-server-status'
import { useRouter } from 'next/navigation'
import { memo, useEffect } from 'react'
import { knownSearch } from './known-search'
import { projectUrl } from './project'
import {
  SearchDialog,
  type SearchAction,
  type SearchBoard,
  type SearchData,
  type SearchPage,
  type SearchSection,
} from './search-dialog'
import { fromFrame } from './board-frame'
import { useTheme } from './use-theme'
import { playHref } from './use-play-links'

export type GlobalSearchProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  pageId?: string
  onSelectBoards?: (names: string[]) => void
  onOpenSettings?: () => void
  onArrangePage?: (() => void) | undefined
}

const boardHref = (page: string, board: string) =>
  `/p/${encodeURIComponent(page)}?board=${encodeURIComponent(board)}`

const loadSearch = async (): Promise<SearchData> => {
  const response = await fetch(projectUrl('search'), { cache: 'no-store' })
  if (!response.ok) throw new Error('search')
  return (await response.json()) as SearchData
}

/** The boards in a section, from what the browser has loaded while the server does not answer. */
async function membersOf(section: SearchSection, offline: boolean): Promise<string[]> {
  const data = offline ? knownSearch.data() : await loadSearch().catch(() => knownSearch.data())
  return data.boards
    .filter((board) => board.page === section.page && board.section === section.id)
    .map((board) => board.name)
}

export const GlobalSearch = memo(function GlobalSearch({ open, onOpenChange, pageId, onSelectBoards, onOpenSettings, onArrangePage }: GlobalSearchProps) {
  const router = useRouter()
  const { toggle } = useTheme()
  const serverDown = useServerDown()

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!fromFrame(event)) return
      const data = event.data as { type?: unknown } | null
      if (data?.type === 'search-chord') onOpenChange(true)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [onOpenChange])

  const actions: SearchAction[] = [
    ...(onArrangePage
      ? [{ id: 'arrange-page', label: 'Arrange page', hint: 'Shift+A', run: onArrangePage }]
      : []),
    { id: 'pages', label: 'All pages', hint: 'Go to the page index', run: () => router.push('/') },
    { id: 'toggle-theme', label: 'Toggle theme', hint: 'Light or dark', run: toggle },
    ...(onOpenSettings
      ? [{ id: 'settings', label: 'Settings', hint: 'Version, project and health', run: onOpenSettings }]
      : []),
  ]

  const onOpenBoard = (board: SearchBoard, options?: { play?: boolean }) => {
    if (options?.play) router.push(playHref(board.page, board.name, 'full'))
    else if (board.page === pageId && onSelectBoards) onSelectBoards([board.name])
    else router.push(boardHref(board.page, board.name))
  }

  const onOpenSection = (section: SearchSection) => {
    void membersOf(section, serverDown).then((names) => {
      if (section.page === pageId && onSelectBoards) {
        if (names.length > 0) onSelectBoards(names)
      } else if (names[0]) router.push(boardHref(section.page, names[0]))
      else router.push(`/p/${encodeURIComponent(section.page)}`)
    })
  }

  const onOpenPage = (page: SearchPage) => router.push(`/p/${encodeURIComponent(page.id)}`)

  return (
    <SearchDialog
      open={open}
      offline={serverDown}
      onOpenChange={onOpenChange}
      pageId={pageId ?? ''}
      actions={actions}
      onOpenBoard={onOpenBoard}
      onOpenSection={onOpenSection}
      onOpenPage={onOpenPage}
    />
  )
})
