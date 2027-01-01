import type { SearchBoard, SearchData, SearchSection } from './search-dialog'
import type { PageManifest, PageSummary } from './types'

type KnownPage = { boards: SearchBoard[]; sections: SearchSection[] }

/** The boards the page list names, which are the first few of each page. */
const listed = (page: PageSummary | undefined, pageTitle: string): SearchBoard[] =>
  (page?.boards ?? []).map((name, index) => ({
    name,
    title: page?.boardTitles?.[index] ?? name,
    page: page?.id ?? '',
    pageTitle,
    width: 0,
    height: 0,
    usedBy: 0,
    interactive: false,
  }))

/**
 * What the browser has loaded of the project, in the shape of a search answer, so search works while
 * the server does not answer. The latest load of a page replaces what was known of it.
 */
export function createKnownSearch() {
  const pages = new Map<string, KnownPage>()
  let list = new Map<string, PageSummary>()
  let answered = false
  let titles = new Map<string, { title: string; boardCount: number }>()

  return {
    /** The list of every page. A page that is no longer in it is forgotten. */
    pages(next: PageSummary[]): void {
      list = new Map(next.map((page) => [page.id, page]))
      titles = new Map(next.map((page) => [page.id, { title: page.title, boardCount: page.boardCount }]))
      for (const id of pages.keys()) if (!titles.has(id)) pages.delete(id)
    },
    page({ id, title, boards, sections }: PageManifest): void {
      titles.set(id, { title, boardCount: boards.length })
      pages.set(id, {
        boards: boards.map((board) => {
          const section = sections.find((candidate) => candidate.id === board.section)
          return {
            name: board.name,
            title: board.title,
            page: id,
            pageTitle: title,
            ...(section ? { section: section.id, sectionTitle: section.title } : {}),
            width: board.width,
            height: board.height,
            usedBy: board.usedBy?.length ?? 0,
            interactive: board.interactive,
          }
        }),
        sections: sections.map((section) => ({
          id: section.id,
          title: section.title,
          page: id,
          pageTitle: title,
          boards: boards.filter((board) => board.section === section.id).length,
        })),
      })
    },
    answer(data: SearchData): void {
      answered = true
      titles = new Map(data.pages.map((page) => [page.id, { title: page.title, boardCount: page.boardCount }]))
      pages.clear()
      for (const { id } of data.pages) {
        pages.set(id, {
          boards: data.boards.filter((board) => board.page === id),
          sections: data.sections.filter((section) => section.page === id),
        })
      }
    },
    /** Whether the server has answered a search, so every page is known in full. */
    answered: () => answered,
    data(): SearchData {
      const known = [...titles].map(([id, { title }]) => pages.get(id) ?? { boards: listed(list.get(id), title), sections: [] })
      return {
        boards: known.flatMap((page) => page.boards),
        sections: known.flatMap((page) => page.sections),
        pages: [...titles].map(([id, page]) => ({ id, ...page })),
      }
    },
  }
}

export const knownSearch = createKnownSearch()
