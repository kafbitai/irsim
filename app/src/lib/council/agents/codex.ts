import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { codexLimit } from '../../usage-limit.mjs'
import { count, option, record, type JudgeAgent, type JudgeEvent } from '../judge-agent'

const failure = (message: unknown): JudgeEvent[] => {
  const error = typeof message === 'string' ? message : 'Codex stopped with an error.'
  const limit = codexLimit({ status: 'failed', error })
  return [limit ? { type: 'limit', ...limit } : { type: 'failed', message: error }]
}

/**
 * The model the user set in Codex. The run ignores the rest of `config.toml`, because its MCP servers could change
 * things outside the read-only sandbox.
 */
const userModel = (): string | undefined => {
  try {
    const config = readFileSync(join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml'), 'utf8')
    return config.split(/^\s*\[/m)[0]?.match(/^\s*model\s*=\s*["']([^"']+)["']/m)?.[1]
  } catch {
    return undefined
  }
}

export const codex: JudgeAgent = {
  id: 'codex',
  command: 'codex',
  // Codex gets its images at the start, so it opens no files.
  reportsImages: false,
  hasEffort: true,
  start: ({ dir, brief, images, schemaFile, model, effort }) => ({
    args: [
      'exec',
      '--json',
      '--ephemeral',
      '--skip-git-repo-check',
      '--ignore-user-config',
      '--ignore-rules',
      '--no-subagents',
      ...option('-s', 'read-only'),
      ...option('--output-schema', schemaFile),
      ...option('-m', model ?? userModel()),
      ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : []),
      ...images.flatMap((name) => ['-i', join(dir, name)]),
      '-',
    ],
    stdin: brief,
  }),
  read: (line) => {
    const item = record(line.item)
    if (line.type === 'item.completed' && item.type === 'agent_message') return [{ type: 'answer', value: item.text }]
    if (line.type === 'turn.completed') {
      const usage = record(line.usage)
      return [{ type: 'tokens', input: count(usage.input_tokens), output: count(usage.output_tokens) }]
    }
    if (line.type === 'turn.failed') return failure(record(line.error).message)
    return line.type === 'error' ? failure(line.message) : []
  },
}
