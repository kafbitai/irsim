import { afterEach, describe, expect, it } from 'vitest'
import { connectProject, frameUrl, localUrl, projectUrl } from '../src/canvas/project'
import { problemsOf } from '../src/protocol'
import { list, nullable, number, object, oneOf, text } from '../src/protocol/schema'

describe('the addresses of the project', () => {
  afterEach(() => connectProject({}))

  it('are those of the irsim server on this computer', () => {
    expect(projectUrl('pages.list')).toBe('/api/pages')
    expect(projectUrl('pages.read', { page: 'my page/1' })).toBe('/api/pages/my%20page%2F1')
    expect(projectUrl('changes', {}, { page: 'app', with: undefined })).toBe('/api/changes?page=app')
    expect(projectUrl('thumbs.read', { board: 'Home' }, { h: 'abc-400x300' })).toBe('/api/thumbs/Home?h=abc-400x300')
    expect(frameUrl('Home')).toBe('/b/Home')
    expect(frameUrl('Home', { canvas: '1', theme: 'dark', h: '' })).toBe('/b/Home?canvas=1&theme=dark&h=')
    expect(localUrl('/version', { latest: '0' })).toBe('/api/version?latest=0')
  })

  it('follow the project, and the tools of this computer stay', () => {
    connectProject({ api: 'https://example.com/v1/projects/p1', boards: 'https://boards.example.com/p1' })
    expect(projectUrl('events')).toBe('https://example.com/v1/projects/p1/events')
    expect(frameUrl('Home', { h: 'abc' })).toBe('https://boards.example.com/p1/Home?h=abc')
    expect(localUrl('/doctor')).toBe('/api/doctor')
  })
})

describe('problemsOf', () => {
  const schema = object({ id: text({ minLength: 1 }), sizes: list(number()) }, { kind: nullable(oneOf('a', 'b')) })

  it('accepts what fits, with fields it does not know', () => {
    expect(problemsOf(schema, { id: 'x', sizes: [1, 2], kind: null, more: true })).toEqual([])
  })

  it('names each place that does not fit', () => {
    expect(problemsOf(schema, { id: '', sizes: [1, '2'] })).toEqual(['$.id is too short', '$.sizes[1] must be number'])
    expect(problemsOf(schema, { sizes: [] })).toEqual(['$.id is missing'])
    expect(problemsOf(schema, { id: 'x', sizes: [], kind: 'c' })).toHaveLength(1)
    expect(problemsOf(schema, null)).toEqual(['$ must be object'])
  })
})
