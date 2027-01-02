import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentId } from '../src/lib/agents'
import { judgeAgent } from '../src/lib/council/judge-agents'
import { startJudge, type JudgeProgress, type JudgeRun } from '../src/lib/council/judge-run'
import { readVerdict, verdictSchema, type Verdict } from '../src/lib/council/verdict'

const CRITERIA = ['Clarity', 'Layout', 'Trust']
const VERDICT: Verdict = {
  sentence: 'The page is easy to read.',
  scores: { Clarity: 7, Layout: 8, Trust: 6 },
  overall: 7,
  findings: [
    { criterion: 'Clarity', severity: 'high', evidence: 'light-1440.png', defect: 'The main action is weak.', fix: 'Fill it.' },
  ],
  strengths: ['The table is easy to scan.'],
}
const ANSWER = JSON.stringify(VERDICT)

let root: string
let path: string | undefined

/** Puts a stand-in for an agent command on the PATH. No real agent runs in these tests. */
const standIn = (command: string, script: string) => {
  const file = join(root, 'bin', command)
  writeFileSync(file, `#!${process.execPath}\nconst out = (line) => console.log(JSON.stringify(line))\n${script}`)
  chmodSync(file, 0o755)
}

const judge = (id: AgentId, more: Partial<JudgeRun<Verdict>> = {}) => {
  const agent = judgeAgent(id)
  if (!agent) throw new Error(`no judge ${id}`)
  return startJudge<Verdict>({
    agent,
    brief: 'Score this page.',
    images: ['light-1440.png', 'dark-1440.png'].map((name) => join(root, name)),
    schema: verdictSchema(CRITERIA),
    parse: (value) => readVerdict(value, CRITERIA),
    logDir: join(root, 'log'),
    ...more,
  })
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 50))
  expect(check()).toBe(true)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'irsim-judge-test-'))
  mkdirSync(join(root, 'bin'))
  for (const name of ['light-1440.png', 'dark-1440.png']) writeFileSync(join(root, name), 'png')
  path = process.env.PATH
  process.env.PATH = `${join(root, 'bin')}:${path}`
})
afterEach(() => {
  process.env.PATH = path
  rmSync(root, { recursive: true, force: true })
})

describe('startJudge', () => {
  it('reads a Codex verdict from a folder that holds only the images', async () => {
    standIn(
      'codex',
      `const { readdirSync, writeFileSync } = require('node:fs')
      writeFileSync(${JSON.stringify(join(root, 'seen.json'))}, JSON.stringify({ files: readdirSync('.'), args: process.argv.slice(2) }))
      let brief = ''
      process.stdin.on('data', (part) => (brief += part)).on('end', () => {
        if (brief !== 'Score this page.') process.exit(1)
        out({ type: 'error', message: 'Reconnecting... 1/5' })
        out({ type: 'item.completed', item: { type: 'agent_message', text: 'I look at the images.' } })
        out({ type: 'item.completed', item: { type: 'agent_message', text: ${JSON.stringify(ANSWER)} } })
        out({ type: 'turn.completed', usage: { input_tokens: 900, output_tokens: 100 } })
      })`,
    )
    expect(await judge('codex').done).toEqual({ state: 'done', answer: VERDICT, tokens: { input: 900, output: 100 } })
    const seen = JSON.parse(readFileSync(join(root, 'seen.json'), 'utf8')) as { files: string[]; args: string[] }
    expect(seen.files.sort()).toEqual(['answer.schema.json', 'dark-1440.png', 'light-1440.png'])
    expect(seen.args.join(' ')).toContain('-s read-only')
  })

  it('counts each image an OpenCode judge opens once', async () => {
    const read = (name: string) =>
      `out({ type: 'tool_use', part: { tool: 'read', state: { input: { path: process.cwd() + '/${name}' } } } })`
    standIn(
      'opencode',
      `${read('light-1440.png')}\n${read('light-1440.png')}\n${read('dark-1440.png')}\n${read('notes.md')}
      out({ type: 'text', part: { text: 'Here it is:\\n\`\`\`json\\n' + ${JSON.stringify(ANSWER)} + '\\n\`\`\`' } })`,
    )
    const seen: JudgeProgress[] = []
    expect((await judge('opencode', { onProgress: (now) => seen.push(now) }).done).state).toBe('done')
    expect(seen).toEqual([
      { opened: 1, images: 2 },
      { opened: 2, images: 2 },
    ])
  })

  it('reports a usage limit with its reset time', async () => {
    const at = new Date(Date.now() + 3 * 60 * 60_000)
    const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    const date = at.toLocaleDateString('en-US', { month: 'short' })
    const text = `You've hit your usage limit. Try again at ${date} ${at.getDate()}th, ${at.getFullYear()} ${time}.`
    standIn('codex', `out({ type: 'turn.failed', error: { message: ${JSON.stringify(text)} } })\nprocess.exitCode = 1`)
    const result = await judge('codex').done
    expect(result.state).toBe('limit')
    at.setSeconds(0, 0)
    expect(result).toMatchObject({ resetsAt: at.toISOString() })
  })

  it('reads the limit a Pi message and a Command Code exit code report', async () => {
    standIn('pi', `out({ type: 'message_end', message: { role: 'assistant', content: [], errorMessage: 'Monthly usage limit reached' } })`)
    standIn('cmd', `out({ type: 'result', subtype: 'error', error: 'No credits' })\nprocess.exitCode = 10`)
    expect((await judge('pi').done).state).toBe('limit')
    expect((await judge('command-code').done).state).toBe('limit')
  })

  it('reads a Claude Code verdict, and a limit in place of one', async () => {
    const lines = (result: string) => `
      if (process.env.CLAUDECODE) process.exit(1)
      out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: process.cwd() + '/dark-1440.png' } }] } })
      ${result}`
    process.env.CLAUDECODE = '1'
    try {
      standIn('claude', lines(`out({ type: 'result', is_error: false, result: '', structured_output: ${ANSWER}, usage: { input_tokens: 5, cache_read_input_tokens: 20, output_tokens: 3 } })`))
      const seen: JudgeProgress[] = []
      const run = judge('claude-code', { onProgress: (now) => seen.push(now) })
      expect(await run.done).toEqual({ state: 'done', answer: VERDICT, tokens: { input: 25, output: 3 } })
      expect(seen).toEqual([{ opened: 1, images: 2 }])
      const resetsAt = Math.floor(Date.now() / 1000) + 3600
      standIn('claude', lines(`out({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: ${resetsAt} } })
        out({ type: 'result', is_error: true, result: 'limit' })
        process.exitCode = 1`))
      expect(await judge('claude-code').done).toMatchObject({ state: 'limit', resetsAt: new Date(resetsAt * 1000).toISOString() })
    } finally {
      delete process.env.CLAUDECODE
    }
  })

  it('gives no verdict when a score is missing, and keeps the log', async () => {
    const { overall: _, ...partial } = VERDICT
    standIn('pi', `out({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: ${JSON.stringify(JSON.stringify(partial))} }] } })`)
    expect(await judge('pi').done).toMatchObject({ state: 'failed', message: expect.stringContaining('no whole score') })
    expect(readFileSync(join(root, 'log/output.jsonl'), 'utf8')).toContain('message_end')
  })

  it('stops the agent, the processes it started, and removes its folder', async () => {
    standIn(
      'codex',
      `const { spawn } = require('node:child_process')
      const child = spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'], { stdio: 'inherit' })
      require('node:fs').writeFileSync(${JSON.stringify(join(root, 'pids'))}, [process.pid, child.pid, process.cwd()].join(' '))
      setInterval(() => {}, 1000)`,
    )
    const run = judge('codex')
    await until(() => existsSync(join(root, 'pids')) && readFileSync(join(root, 'pids'), 'utf8').split(' ').length === 3)
    const [parent, child, dir] = readFileSync(join(root, 'pids'), 'utf8').split(' ')
    run.stop()
    expect((await run.done).state).toBe('stopped')
    await until(() => !alive(Number(parent)) && !alive(Number(child)))
    expect(existsSync(String(dir))).toBe(false)
  })

  it('ends a judge that takes too long, and says when a command is missing', async () => {
    standIn('codex', 'setInterval(() => {}, 1000)')
    expect(await judge('codex', { timeoutMs: 300 }).done).toMatchObject({ state: 'failed', message: expect.stringContaining('too long') })
    process.env.PATH = join(root, 'bin')
    expect(await judge('pi').done).toMatchObject({ state: 'failed', message: expect.stringContaining('not installed') })
  })

  it('does not pass an option in place of a model', async () => {
    standIn('codex', '')
    expect(await judge('codex', { model: '--sandbox=danger-full-access' }).done).toMatchObject({ state: 'failed' })
    expect(readdirSync(root)).not.toContain('log')
  })

  it('falls back to -c model_reasoning_effort when an older Codex rejects --effort with exit code 2', async () => {
    const calls = join(root, 'calls.jsonl')
    standIn(
      'codex',
      `const { appendFileSync } = require('node:fs')
      const args = process.argv.slice(2)
      appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + '\\n')
      if (args.includes('--effort')) {
        process.stderr.write("error: unexpected argument '--effort' found\\n")
        process.exit(2)
      }
      let brief = ''
      process.stdin.on('data', (part) => (brief += part)).on('end', () => {
        if (!args.includes('model_reasoning_effort="high"') || brief !== 'Score this page.') process.exit(1)
        out({ type: 'item.completed', item: { type: 'agent_message', text: ${JSON.stringify(ANSWER)} } })
        out({ type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 5 } })
      })`,
    )
    expect(await judge('codex', { effort: 'high' }).done).toEqual({ state: 'done', answer: VERDICT, tokens: { input: 10, output: 5 } })
    const logged = readFileSync(calls, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as string[])
    expect(logged).toHaveLength(2)
    expect(logged[0]).toContain('--effort')
    expect(logged[1]).not.toContain('--effort')
    expect(logged[1]).toContain('model_reasoning_effort="high"')
    expect(readFileSync(join(root, 'log/errors.txt'), 'utf8')).toBe('')
  })

  it('does not retry Codex on exit code 2 when stderr does not mention --effort', async () => {
    const calls = join(root, 'calls-other.jsonl')
    standIn(
      'codex',
      `const { appendFileSync } = require('node:fs')
      appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + '\\n')
      process.stderr.write("error: unexpected argument '--unknown' found\\n")
      process.exit(2)`,
    )
    expect(await judge('codex', { effort: 'high' }).done).toMatchObject({ state: 'failed' })
    const logged = readFileSync(calls, 'utf8').trim().split('\n')
    expect(logged).toHaveLength(1)
  })
})
