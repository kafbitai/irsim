import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { knownSearch } from '../src/canvas/known-search'
import { SearchSkeleton } from '../src/canvas/search-dialog'
import { useSearchLoad } from '../src/canvas/use-search-load'
import { openEffectsRoot } from './effects-root'

const answer = { boards: [], sections: [], pages: [{ id: 'shop', title: 'Shop', boardCount: 0 }] }
const settle = () => new Promise((done) => setTimeout(done, 20))

describe('useSearchLoad', () => {
  const savedFetch = globalThis.fetch
  let root: ReturnType<typeof openEffectsRoot>
  let seen: ReturnType<typeof useSearchLoad>
  let requests: number
  const Probe = ({ offline }: { offline: boolean }) => {
    seen = useSearchLoad(offline)
    return null
  }
  const answerWith = (reply: () => Promise<Response>) => {
    globalThis.fetch = (() => {
      requests += 1
      return reply()
    }) as unknown as typeof fetch
  }

  beforeEach(() => {
    requests = 0
    root = openEffectsRoot()
  })
  afterEach(async () => {
    await root.close()
    globalThis.fetch = savedFetch
  })

  it('searches locally without a request while the server is down, then loads when it is back', async () => {
    answerWith(async () => Response.json(answer))
    root.render(createElement(Probe, { offline: true }))
    await settle()
    expect(seen.status).toBe('offline')
    expect(requests).toBe(0)
    root.render(createElement(Probe, { offline: false }))
    expect(seen.status).not.toBe('loading')
    await settle()
    expect(seen.status).toBe('ready')
    expect(knownSearch.data().pages.map((page) => page.id)).toEqual(['shop'])
  })

  it('tells a server that is unreachable from one that answers with an error', async () => {
    answerWith(async () => Promise.reject(new TypeError('Failed to fetch')))
    root.render(createElement(Probe, { offline: false }))
    await settle()
    expect(seen.status).toBe('offline')
    answerWith(async () => new Response('', { status: 500 }))
    seen.retry()
    await settle()
    expect(seen.status).toBe('failed')
  })

  it('loads again when the person tries again after an error', async () => {
    answerWith(async () => new Response('', { status: 500 }))
    root.render(createElement(Probe, { offline: false }))
    await settle()
    answerWith(async () => Response.json(answer))
    seen.retry()
    await settle()
    expect(seen.status).toBe('ready')
  })

  it('says so when a new answer is slow, also when an earlier one is known', async () => {
    knownSearch.answer(answer)
    answerWith(() => new Promise(() => {}))
    root.render(createElement(Probe, { offline: false }))
    expect(seen.status).toBe('ready')
    await new Promise((done) => setTimeout(done, 3100))
    expect(seen.status).toBe('slow')
  })
})

describe('SearchSkeleton', () => {
  it('has one pulse around every placeholder, so the rows cannot run out of step', () => {
    const html = renderToStaticMarkup(createElement(SearchSkeleton))
    expect(html.match(/skeleton-pulse/g)).toHaveLength(1)
    expect(html).toMatch(/^<div[^>]*skeleton-pulse/)
  })
})
