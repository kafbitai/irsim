import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { POST as replyRoute } from '../src/app/api/comments/[id]/reply/route'
import { formatAnswersSummary } from '../src/canvas/comments/question-card'
import { parseQuestionAnswers, parseQuestions } from '../src/lib/comments-input'
import { addReply, createPrompt, upsertSession } from '../src/lib/comments-store'
import { buildPromptText, buildTurnText } from '../src/lib/turn-text'
import { TOOL_SCHEMA, runTool } from '../../plugin/hooks/tool'
import type { Engine } from '../../plugin/hooks/api'

const sampleQuestions = [
  {
    id: 'audience',
    prompt: 'Who is this landing page for?',
    options: [
      { id: 'teams', label: 'Business owners and teams', recommended: true },
      { id: 'creators', label: 'Individual creators' },
    ],
  },
  {
    id: 'goal',
    prompt: 'What should visitors do first?',
    options: [
      { id: 'call', label: 'Book a call', recommended: true },
      { id: 'trial', label: 'Start a free trial' },
    ],
  },
]

describe('question batch validation', () => {
  it('accepts valid questions and rejects duplicate ids or multiple recommended options', () => {
    const parsed = parseQuestions(sampleQuestions)
    expect(Array.isArray(parsed)).toBe(true)

    expect(parseQuestions([])).toBeTypeOf('string')
    expect(parseQuestions([sampleQuestions[0], sampleQuestions[0]])).toBeTypeOf('string')
    expect(
      parseQuestions([sampleQuestions[0], { ...sampleQuestions[0]!, id: ' audience ' }]),
    ).toBeTypeOf('string')
    expect(
      parseQuestions([
        {
          id: 'q1',
          prompt: 'Pick one',
          options: [
            { id: 'a', label: 'A', recommended: true },
            { id: 'b', label: 'B', recommended: true },
          ],
        },
      ]),
    ).toBeTypeOf('string')
  })

  it('accepts valid user answers and rejects duplicate questionId', () => {
    const parsed = parseQuestionAnswers([
      { questionId: 'audience', optionId: 'teams' },
      { questionId: 'goal', text: 'Join waitlist' },
      { questionId: 'style', skipped: true },
    ])
    expect(Array.isArray(parsed)).toBe(true)
    expect(
      parseQuestionAnswers([
        { questionId: 'audience', optionId: 'teams' },
        { questionId: 'audience', skipped: true },
      ]),
    ).toBeTypeOf('string')
    expect(
      parseQuestionAnswers([
        { questionId: 'audience', optionId: 'teams' },
        { questionId: ' audience ', skipped: true },
      ]),
    ).toBeTypeOf('string')
  })

  it('formats answers summary cleanly', () => {
    expect(
      formatAnswersSummary(sampleQuestions, [
        { questionId: 'audience', optionId: 'teams' },
        { questionId: 'goal', skipped: true },
      ]),
    ).toBe('1. Who is this landing page for? Business owners and teams\n2. What should visitors do first? Skipped')
  })
})

describe('question batch replies and security', () => {
  let dir = ''
  const previous = process.env.IRSIM_DATA_DIR

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'irsim-questions-'))
    process.env.IRSIM_DATA_DIR = dir
    await upsertSession({ id: 's1', label: 'Test', cwd: dir, agent: 'claude-code' })
  })

  afterEach(async () => {
    if (previous === undefined) delete process.env.IRSIM_DATA_DIR
    else process.env.IRSIM_DATA_DIR = previous
    await rm(dir, { recursive: true, force: true })
  })

  it('creates a waiting batch on agent ask and prevents agent from answering its own batch', async () => {
    const created = await createPrompt({
      page: 'home',
      body: 'Design a landing page',
      sessionId: 's1',
      prompt: { scope: 'page' },
    })
    if (created === 'no_session') throw new Error('expected prompt')

    const asked = await addReply(
      created.id,
      { author: 'claude', body: 'Asking questions', session: 's1', questions: sampleQuestions },
      1_000,
    )
    expect(asked.ok).toBe(true)
    if (!asked.ok) return
    const batchReply = asked.value.replies[0]!
    expect(batchReply.questions?.status).toBe('waiting')

    // Store layer ignores answers/replyAt from agent replies.
    const selfAnswer = await addReply(
      created.id,
      {
        author: 'claude',
        body: 'Self answer',
        session: 's1',
        replyAt: batchReply.at,
        answers: [{ questionId: 'audience', optionId: 'teams' }],
      },
      2_000,
    )
    expect(selfAnswer.ok).toBe(true)
    if (!selfAnswer.ok) return
    expect(selfAnswer.value.replies[0]!.questions?.status).toBe('waiting')

    // HTTP route explicitly rejects answers or replyAt on agent replies.
    const routeReject = await replyRoute(
      new Request(`http://localhost:3000/api/comments/${created.id}/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          author: 'claude',
          body: 'Trying to answer',
          replyAt: batchReply.at,
          answers: [{ questionId: 'audience', optionId: 'teams' }],
        }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    )
    expect(routeReject.status).toBe(400)

    // User reply marks the matching question batch answered and queues the thread.
    const answered = await addReply(
      created.id,
      {
        author: 'user',
        body: '1. Who is this landing page for? Business owners and teams',
        replyAt: batchReply.at,
        answers: [
          { questionId: 'audience', optionId: 'teams' },
          { questionId: 'goal', skipped: true },
        ],
      },
      3_000,
    )
    expect(answered.ok).toBe(true)
    if (!answered.ok) return
    expect(answered.value.status).toBe('queued')
    expect(answered.value.replies[0]!.questions?.status).toBe('answered')
    expect(answered.value.replies[0]!.questions?.answers).toEqual([
      { questionId: 'audience', optionId: 'teams' },
      { questionId: 'goal', skipped: true },
    ])
    expect(answered.value.replies[0]!.questions?.answeredAt).toBeDefined()
  })
})

describe('turn text question mode line', () => {
  const baseComment = {
    id: 'c1',
    page: 'home',
    board: 'Hero',
    file: 'design/Hero.html',
    line: 10,
    element: { tag: 'h1', path: 'h1', text: 'Title' },
    rect: { x: 0, y: 0, width: 100, height: 40 },
    body: 'Tighten this heading',
    images: [],
    status: 'delivered' as const,
    sessionId: 's1',
    batch: 'b1',
    replies: [],
    createdAt: '2026-12-31T00:00:00.000Z',
  }

  it('includes auto and interview lines in buildTurnText and buildPromptText', () => {
    expect(buildTurnText([baseComment], {}, 'design', undefined, 'auto')).toContain('Question mode: auto')
    expect(buildTurnText([baseComment], {}, 'design', undefined, 'interview')).toContain(
      'Question mode: interview',
    )
    const prompt = { ...baseComment, prompt: { scope: 'page' as const } }
    expect(buildPromptText([prompt], { home: 'Home' }, 'design', {}, 'auto')).toContain(
      'Question mode: auto',
    )
    expect(buildPromptText([prompt], { home: 'Home' }, 'design', {}, 'interview')).toContain(
      'Question mode: interview',
    )
  })
})

describe('design_canvas ask action', () => {
  it('exposes ask in TOOL_SCHEMA and posts questions to /api/comments/:id/reply', async () => {
    expect(TOOL_SCHEMA.properties.action.enum).toContain('ask')
    const calls: { path: string; body: unknown }[] = []
    const $ = {
      env: { get: async (name: string) => (name === 'IRSIM_PORT' ? '3999' : undefined) },
      session: { cwd: async () => '/work', id: async () => 's1' },
      process: { run: async () => ({ exitCode: 0, stdout: '/work', stderr: '' }) },
      http: {
        fetch: async (url: string, init?: { body?: string }) => {
          calls.push({ path: new URL(url).pathname, body: init?.body ? JSON.parse(init.body) : null })
          return { status: 200, ok: true, headers: {}, text: '{}' }
        },
      },
    } as unknown as Engine

    const output = await runTool($, { action: 'ask', id: 'p_1', questions: sampleQuestions })
    expect(output).toBe('Asked 2 questions on p_1.')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.path).toBe('/api/comments/p_1/reply')
    expect((calls[0]!.body as Record<string, unknown>).author).toBe('claude')
    expect((calls[0]!.body as Record<string, unknown>).questions).toEqual(sampleQuestions)
  })
})
