import { join } from 'node:path'
import { failureLimit } from '../../usage-limit.mjs'
import { count, option, record, withSchema, type JudgeAgent, type JudgeEvent } from '../judge-agent'

export const pi: JudgeAgent = {
  id: 'pi',
  command: 'pi',
  // Pi gets its images at the start, so it has no need to open them.
  reportsImages: false,
  hasEffort: true,
  start: (run) => ({
    args: [
      '-p',
      ...option('--mode', 'json'),
      '--no-session',
      '--no-extensions',
      '--no-skills',
      '--no-prompt-templates',
      '--no-context-files',
      '--no-mcp',
      '--no-approve',
      ...option('--tools', 'read'),
      ...option('--model', run.model),
      ...option('--thinking', run.effort),
      ...run.images.map((name) => `@${join(run.dir, name)}`),
      '--',
      withSchema(run),
    ],
  }),
  read: (line) => {
    const message = record(line.message)
    if (line.type !== 'message_end' || message.role !== 'assistant') return []
    const usage = record(message.usage)
    const events: JudgeEvent[] = [{ type: 'tokens', input: count(usage.input), output: count(usage.output) }]
    if (typeof message.errorMessage === 'string') {
      const limit = failureLimit({ message: message.errorMessage })
      return [...events, limit ? { type: 'limit', ...limit } : { type: 'failed', message: message.errorMessage }]
    }
    const text = (Array.isArray(message.content) ? message.content : [])
      .map(record)
      .filter((block) => block.type === 'text')
      .map((block) => String(block.text ?? ''))
      .join('')
    return text ? [...events, { type: 'answer', value: text }] : events
  },
}
