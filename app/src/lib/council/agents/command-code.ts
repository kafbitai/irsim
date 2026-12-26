import { count, option, record, withSchema, type JudgeAgent } from '../judge-agent'

export const commandCode: JudgeAgent = {
  id: 'command-code',
  command: 'cmd',
  reportsImages: true,
  hasEffort: true,
  start: (run) => ({
    args: [
      '-p',
      // There is no option for an image, so the judge opens the files.
      `${withSchema(run)}\n\nOpen these images in the current folder first: ${run.images.join(', ')}`,
      ...option('--output-format', 'json'),
      '--no-session',
      ...option('-m', run.model),
      ...option('--effort', run.effort),
    ],
  }),
  read: (line) => {
    const event = record(line.event)
    if (line.type === 'event' && event.type === 'tool_running' && typeof event.description === 'string')
      return [{ type: 'opened', path: event.description }]
    if (line.type !== 'result') return []
    if (line.subtype === 'error')
      return [{ type: 'failed', message: typeof line.error === 'string' ? line.error : 'Command Code stopped with an error.' }]
    const usage = record(line.usage)
    return [
      { type: 'tokens', input: count(usage.inputTokens), output: count(usage.outputTokens) },
      { type: 'answer', value: line.finalText },
    ]
  },
  exitText: {
    5: { type: 'failed', message: 'Command Code is rate limited. Run this seat again later.' },
    10: { type: 'limit' },
  },
}
