import { count, option, record, type JudgeAgent, type JudgeEvent } from '../judge-agent'

const resetOf = (seconds: unknown): { resetsAt?: string } =>
  typeof seconds === 'number' && seconds * 1000 > Date.now() ? { resetsAt: new Date(seconds * 1000).toISOString() } : {}

export const claudeCode: JudgeAgent = {
  id: 'claude-code',
  command: 'claude',
  reportsImages: true,
  hasEffort: true,
  // Never `--bare`: it does not read the sign-in of the user's plan.
  start: ({ brief, images, schema, model, effort }) => ({
    args: [
      '-p',
      '--verbose',
      ...option('--output-format', 'stream-json'),
      ...option('--json-schema', JSON.stringify(schema)),
      // No shell, no settings of the user or project, and files only from the folder of the run.
      '--restricted',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--no-session-persistence',
      ...option('--tools', 'Read'),
      ...option('--model', model),
      ...option('--effort', effort),
    ],
    stdin: `${brief}\n\nOpen these images in the current folder first: ${images.join(', ')}`,
  }),
  read: (line) => {
    if (line.type === 'assistant') {
      const { content } = record(line.message)
      return (Array.isArray(content) ? content : []).map(record).flatMap((block): JudgeEvent[] => {
        const path = record(block.input).file_path
        return block.type === 'tool_use' && block.name === 'Read' && typeof path === 'string' ? [{ type: 'opened', path }] : []
      })
    }
    if (line.type === 'rate_limit_event') {
      const info = record(line.rate_limit_info)
      return info.status === 'rejected' ? [{ type: 'limit', ...resetOf(info.resetsAt) }] : []
    }
    if (line.type !== 'result') return []
    const usage = record(line.usage)
    const tokens: JudgeEvent = {
      type: 'tokens',
      input: count(usage.input_tokens) + count(usage.cache_read_input_tokens) + count(usage.cache_creation_input_tokens),
      output: count(usage.output_tokens),
    }
    if (line.is_error === true || line.structured_output === undefined) {
      const reason = [line.result, ...(Array.isArray(line.errors) ? line.errors : [])].find((text) => typeof text === 'string' && text)
      return [tokens, { type: 'failed', message: typeof reason === 'string' ? reason : 'Claude Code gave no answer in the asked form.' }]
    }
    return [tokens, { type: 'answer', value: line.structured_output }]
  },
  // The server can run inside a Claude Code session, and its variables would tie the judge to that session.
  dropEnv: /^(CLAUDECODE$|CLAUDE_CODE_(SIMPLE|ENTRYPOINT|SESSION|SSE|CHILD))/,
}
