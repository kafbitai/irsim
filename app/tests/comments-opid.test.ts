import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseOpId } from '../src/lib/comments-input'
import { addReply, createComment, listComments, sendDrafts, upsertSession } from '../src/lib/comments-store'

let root = ''
let prevDataDir: string | undefined

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'irsim-opid-'))
  prevDataDir = process.env.IRSIM_DATA_DIR
  process.env.IRSIM_DATA_DIR = root
})

afterEach(() => {
  if (prevDataDir === undefined) delete process.env.IRSIM_DATA_DIR
  else process.env.IRSIM_DATA_DIR = prevDataDir
  rmSync(root, { recursive: true, force: true })
})

describe('opId idempotency', () => {
  it('validates opId values', () => {
    expect(parseOpId(undefined)).toBeUndefined()
    expect(parseOpId('op_abc-123.45:6')).toBe('op_abc-123.45:6')
    expect(parseOpId('')).toEqual({ error: 'opId must be a short identifier' })
    expect(parseOpId('has spaces')).toEqual({ error: 'opId must be a short identifier' })
  })

  it('deduplicates createComment by opId', async () => {
    const input = {
      page: 'home',
      board: 'Hero',
      file: 'design/Hero.html',
      line: 12,
      element: { tag: 'button', path: 'button', text: 'Save' },
      rect: { x: 0, y: 0, width: 100, height: 40 },
      body: 'Make this larger',
      opId: 'op_create_1',
    }
    const first = await createComment(input)
    const second = await createComment(input)
    expect(second.id).toBe(first.id)
    expect(await listComments()).toHaveLength(1)
  })

  it('deduplicates addReply by opId', async () => {
    await upsertSession({ id: 's_1', label: 'Agent', cwd: root })
    const created = await createComment({
      page: 'home',
      board: 'Hero',
      file: 'design/Hero.html',
      line: 1,
      element: { tag: 'p', path: 'p', text: 'Hi' },
      rect: { x: 0, y: 0, width: 50, height: 20 },
      body: 'Base comment',
    })
    await sendDrafts({ sessionId: 's_1', ids: [created.id] })

    const first = await addReply(created.id, { author: 'user', body: 'Follow up', opId: 'op_reply_1' })
    const second = await addReply(created.id, { author: 'user', body: 'Follow up', opId: 'op_reply_1' })
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (second.ok) expect(second.value.replies).toHaveLength(1)
  })
})
