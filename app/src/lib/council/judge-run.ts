import { spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, type WriteStream } from 'node:fs'
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { type Effort, type JudgeAgent, type JudgeEvent, record } from './judge-agent'
import { jsonOf } from './verdict'

const TIMEOUT_MS = 15 * 60_000
const KILL_AFTER_MS = 3_000
/** A line longer than this is not an event a judge needs, and would only fill the memory. */
const MAX_LINE = 4 * 1024 * 1024
const MAX_STDERR = 4096
const MODEL = /^[A-Za-z0-9][\w./:#@[\]-]*$/

export type JudgeProgress = { opened: number; images: number }
export type JudgeTokens = { input: number; output: number }
export type JudgeResult<T> = { tokens?: JudgeTokens } & (
  | { state: 'done'; answer: T }
  | { state: 'limit'; resetsAt?: string }
  | { state: 'failed'; message: string }
  | { state: 'stopped' }
)

export type JudgeRun<T> = {
  agent: JudgeAgent
  brief: string
  /** Paths of PNG files. The judge sees them under their file names. */
  images: readonly string[]
  schema: unknown
  /** Throws with a reason when the answer is not what the schema asks for. */
  parse: (value: unknown) => T
  /** The log of the run stays here, also when it fails. */
  logDir: string
  model?: string | undefined
  effort?: Effort | undefined
  timeoutMs?: number
  onProgress?: (progress: JudgeProgress) => void
}

const running = ((globalThis as { irsimJudges?: Set<ChildProcess> }).irsimJudges ??= new Set<ChildProcess>())
let watchesExit = false

/** An agent starts processes of its own, so the signal goes to its whole group. */
const signal = (child: ChildProcess, name: NodeJS.Signals) => {
  if (child.pid === undefined) return
  try {
    if (process.platform === 'win32') child.kill(name)
    else process.kill(-child.pid, name)
  } catch {}
}

const watchExit = () => {
  if (watchesExit) return
  watchesExit = true
  process.once('exit', () => running.forEach((child) => signal(child, 'SIGKILL')))
}

const closeStream = (stream: WriteStream): Promise<void> =>
  new Promise((resolve) => {
    if (stream.closed || stream.destroyed) return resolve()
    stream.once('close', () => resolve())
    stream.once('error', () => resolve())
    stream.end()
  })

const envFor = (agent: JudgeAgent): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => !agent.dropEnv?.test(name))) as NodeJS.ProcessEnv

/**
 * Starts one judge and reads its answer. The process runs in a new folder outside the project that holds only the
 * images, so it finds no code, no project rules and no other verdict. It ends with one answer, a limit or a reason.
 */
export const startJudge = <T>(run: JudgeRun<T>): { done: Promise<JudgeResult<T>>; stop: () => void } => {
  let child: ChildProcess | undefined
  let stopped = false
  let timedOut = false

  const end = () => {
    if (!child) return
    const target = child
    signal(target, 'SIGTERM')
    setTimeout(() => signal(target, 'SIGKILL'), KILL_AFTER_MS).unref()
  }

  const judge = async (dir: string): Promise<JudgeResult<T>> => {
    const { agent, model, effort } = run
    if (model !== undefined && !MODEL.test(model)) return { state: 'failed', message: `"${model}" is not a model name.` }
    const images = run.images.map((path) => basename(path))
    await Promise.all(run.images.map((path) => copyFile(path, join(dir, basename(path)))))
    await mkdir(run.logDir, { recursive: true })
    const schemaFile = join(dir, 'answer.schema.json')
    const startInput = { dir, brief: run.brief, images, schemaFile, schema: run.schema, model, effort }
    await writeFile(schemaFile, JSON.stringify(run.schema))

    const runOnce = async (command: ReturnType<JudgeAgent['start']>): Promise<{ result: JudgeResult<T>; code: number | null; stderr: string; hadAnswer: boolean; hadLimit: boolean }> => {
      if (command.files) {
        await Promise.all(Object.entries(command.files).map(([name, content]) => writeFile(join(dir, name), content)))
      }
      if (stopped) return { result: { state: 'stopped' }, code: null, stderr: '', hadAnswer: false, hadLimit: false }

      const opened = new Set<string>()
      const tokens: JudgeTokens = { input: 0, output: 0 }
      let answer: unknown
      let limit: Extract<JudgeEvent, { type: 'limit' }> | undefined
      let failure: string | undefined
      let stderr = ''
      const take = (event: JudgeEvent) => {
        if (event.type === 'answer') answer = event.value
        else if (event.type === 'limit') limit = event
        else if (event.type === 'failed') failure = event.message
        else if (event.type === 'tokens') {
          tokens.input += event.input
          tokens.output += event.output
        } else {
          const before = opened.size
          for (const name of images) if (event.path.includes(name)) opened.add(name)
          if (opened.size > before) run.onProgress?.({ opened: opened.size, images: images.length })
        }
      }
      const readLine = (line: string) => {
        if (!line.trim().startsWith('{')) return
        try {
          agent.read(record(JSON.parse(line))).forEach(take)
        } catch {}
      }

      watchExit()
      const log = createWriteStream(join(run.logDir, 'output.jsonl'))
      const errors = createWriteStream(join(run.logDir, 'errors.txt'))
      // A log that cannot be written must not end the run.
      log.on('error', () => {})
      errors.on('error', () => {})
      const started = spawn(agent.command, command.args, {
        cwd: dir,
        env: envFor(agent),
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      child = started
      running.add(started)
      const timer = setTimeout(() => {
        timedOut = true
        end()
      }, run.timeoutMs ?? TIMEOUT_MS)

      const decoder = new StringDecoder('utf8')
      let rest = ''
      started.stdout.on('data', (chunk: Buffer) => {
        log.write(chunk)
        // Split on LF only: an answer can hold the line separators that readline splits on too.
        const lines = (rest + decoder.write(chunk)).split('\n')
        rest = lines.pop() ?? ''
        if (rest.length > MAX_LINE) rest = ''
        lines.forEach(readLine)
      })
      started.stderr.on('data', (chunk: Buffer) => {
        errors.write(chunk)
        if (stderr.length < MAX_STDERR) stderr += chunk.toString('utf8').slice(0, MAX_STDERR - stderr.length)
      })
      // The process can end before it reads its input.
      started.stdin.on('error', () => {})
      started.stdin.end(command.stdin ?? '')

      const code = await new Promise<number | null>((resolve) => {
        started.once('error', (error: NodeJS.ErrnoException) => {
          failure = error.code === 'ENOENT' ? `The command ${agent.command} is not installed.` : error.message
          resolve(null)
        })
        started.once('close', resolve)
      })
      clearTimeout(timer)
      running.delete(started)
      readLine(rest)
      await Promise.all([closeStream(log), closeStream(errors)])

      const used = tokens.input + tokens.output > 0 ? { tokens } : {}
      const meta = { code, stderr, hadAnswer: answer !== undefined, hadLimit: limit !== undefined }
      if (stopped) return { result: { state: 'stopped', ...used }, ...meta }
      if (timedOut) return { result: { state: 'failed', message: 'The judge took too long and was stopped.', ...used }, ...meta }
      const exit = code === null ? undefined : agent.exitText?.[code]
      if (exit) take(exit)
      if (answer !== undefined && code === 0) {
        try {
          return { result: { state: 'done', answer: run.parse(typeof answer === 'string' ? jsonOf(answer) : answer), ...used }, ...meta }
        } catch (error) {
          if (!limit) return { result: { state: 'failed', message: error instanceof Error ? error.message : String(error), ...used }, ...meta }
        }
      }
      if (limit) return { result: { state: 'limit', ...(limit.resetsAt ? { resetsAt: limit.resetsAt } : {}), ...used }, ...meta }
      return { result: { state: 'failed', message: failure ?? `The agent ended without an answer (exit code ${code}).`, ...used }, ...meta }
    }

    const first = await runOnce(agent.start(startInput))
    if (!stopped && !timedOut && !first.hadAnswer && !first.hadLimit && first.result.state === 'failed') {
      const retry = agent.fallback?.(startInput, { code: first.code, stderr: first.stderr })
      if (retry) return (await runOnce(retry)).result
    }
    return first.result
  }

  const done = (async (): Promise<JudgeResult<T>> => {
    let dir: string | undefined
    try {
      dir = await mkdtemp(join(tmpdir(), 'irsim-judge-'))
      return await judge(dir)
    } catch (error) {
      return { state: 'failed', message: error instanceof Error ? error.message : String(error) }
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  })()

  return {
    done,
    stop: () => {
      stopped = true
      end()
    },
  }
}
