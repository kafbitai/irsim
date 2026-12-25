import { join } from 'node:path'
import { failureLimit } from '../../usage-limit.mjs'
import { count, option, record, withSchema, type JudgeAgent } from '../judge-agent'

/** The last rule that matches wins. */
const READ_ONLY = {
  agents: {
    judge: {
      mode: 'primary',
      permissions: [
        { action: '*', resource: '*', effect: 'deny' },
        { action: 'read', resource: '*.png', effect: 'allow' },
      ],
    },
  },
}

export const opencode: JudgeAgent = {
  id: 'opencode',
  command: 'opencode',
  reportsImages: true,
  hasEffort: false,
  start: (run) => ({
    args: [
      'run',
      // The shared background service would keep running after a stop.
      '--standalone',
      ...option('--format', 'json'),
      ...option('--agent', 'judge'),
      ...option('-m', run.model),
      ...run.images.flatMap((name) => ['-f', join(run.dir, name)]),
      '--',
      withSchema(run),
    ],
    files: { 'opencode.jsonc': JSON.stringify(READ_ONLY) },
  }),
  read: (line) => {
    const part = record(line.part)
    if (line.type === 'text') return [{ type: 'answer', value: part.text }]
    if (line.type === 'tool_use') {
      const { path, filePath } = record(record(part.state).input)
      const opened = path ?? filePath
      return part.tool === 'read' && typeof opened === 'string' ? [{ type: 'opened', path: opened }] : []
    }
    if (line.type === 'step_finish') {
      const tokens = record(part.tokens)
      return [{ type: 'tokens', input: count(tokens.input), output: count(tokens.output) }]
    }
    if (line.type !== 'error') return []
    const error = record(line.error)
    const limit = failureLimit(error)
    if (limit) return [{ type: 'limit', ...limit }]
    return [{ type: 'failed', message: typeof error.message === 'string' ? error.message : 'OpenCode stopped with an error.' }]
  },
}
