/**
 * irsim connector for pi.
 *
 * Place at ~/.pi/agent/extensions/irsim.ts (or load with `pi --extension ./irsim.ts`).
 * It registers /irsim, /irsim-stop, /irsim-comments and the design_canvas tool, and polls the
 * canvas for comments while the session listens. Every canvas call goes through
 * `irsim bridge`, so this file holds no HTTP or port logic of its own.
 */

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { StringEnum, Type } from '@earendil-works/pi-ai'
import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent'

const BRIDGE_MS = 15000
const POLL_MS = 2000

const bridgeBin = (): string => {
  const value = process.env.IRSIM_BIN
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : 'irsim'
}

type BridgeResult = { ok: boolean; text: string }

const bridge = (args: string[], cwd: string, signal?: AbortSignal): Promise<BridgeResult> =>
  new Promise((resolve) => {
    execFile(
      bridgeBin(),
      ['bridge', ...args],
      { cwd, timeout: BRIDGE_MS, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8', signal },
      (error, stdout, stderr) => {
        resolve(
          error
            ? { ok: false, text: String(stderr || error.message).trim() }
            : { ok: true, text: String(stdout).trim() },
        )
      },
    )
  })

const SESSION_CONTEXT =
  'This project keeps its screens as irsim boards. Load the `irsim-design` skill before you create or edit a board file or design/canvas.json, and the `irsim-workflow` skill before you change what a screen shows. Run `irsim lint` and design_canvas check, and look at the picture with the `irsim-review` skill before you report. When the work has an Orca work item, put the address that `irsim link` prints on it, as the workflow skill says.'

const hasIrsimConfig = (from: string): boolean => {
  let dir = from
  for (;;) {
    if (existsSync(join(dir, '.irsim.json'))) return true
    const parent = dirname(dir)
    if (parent === dir) return false
    dir = parent
  }
}

const flag = (args: string[], name: string, value: unknown): void => {
  if (typeof value === 'string' && value !== '') args.push(`--${name}`, value)
}

const toolArgs = (params: Record<string, unknown>, cwd: string): string[] => {
  const args = ['tool', '--action', String(params.action ?? ''), '--cwd', cwd]
  flag(args, 'page', params.page)
  flag(args, 'board', params.board)
  flag(args, 'status', params.status)
  flag(args, 'id', params.id)
  flag(args, 'body', params.body)
  if (params.questions !== undefined) flag(args, 'questions', JSON.stringify(params.questions))
  flag(args, 'session', params.session)
  if (params.rest === true) args.push('--rest')
  return args
}

export default function (pi: ExtensionAPI): void {
  const timers = new Map<string, ReturnType<typeof setInterval>>()
  const contexts = new Map<string, ExtensionCommandContext>()
  let listening: string | null = null
  // Sessions whose last turn worked. Any other session may be at its usage limit.
  const working = new Set<string>()
  // One report at a time, so they arrive in the order of the events.
  let reports: Promise<unknown> = Promise.resolve()

  const turn = (sessionId: string, cwd: string, ...args: string[]): Promise<BridgeResult> => {
    const report = reports.then(() => bridge(['turn', '--session', sessionId, '--cwd', cwd, ...args], cwd))
    reports = report
    return report
  }

  const clear = (sessionId: string | null): void => {
    if (!sessionId) return
    const timer = timers.get(sessionId)
    if (timer) clearInterval(timer)
    timers.delete(sessionId)
    contexts.delete(sessionId)
  }

  const listen = async (ctx: ExtensionCommandContext): Promise<string> => {
    const sessionId = ctx.sessionManager.getSessionId()
    const registered = await bridge(
      ['register', '--agent', 'pi', '--session', sessionId, '--cwd', ctx.cwd],
      ctx.cwd,
    )
    if (!registered.ok) return registered.text
    contexts.set(sessionId, ctx)
    listening = sessionId
    if (!timers.has(sessionId)) {
      const timer = setInterval(async () => {
        const current = contexts.get(sessionId)
        if (!current) return
        const claimed = await bridge(
          ['claim', '--session', sessionId, '--cwd', current.cwd, '--json'],
          current.cwd,
        )
        if (!claimed.ok || claimed.text === '') return
        let count = 0
        let text = ''
        try {
          ;({ count, text } = JSON.parse(claimed.text) as { count: number; text: string })
        } catch {
          return
        }
        if (!(count > 0 && text)) return
        let delivered = true
        try {
          if (current.isIdle()) pi.sendUserMessage(text)
          else pi.sendUserMessage(text, { deliverAs: 'followUp' })
        } catch {
          delivered = false
        }
        if (!delivered)
          await bridge(
            ['release', '--session', sessionId, '--cwd', current.cwd, '--claim', claimed.text],
            current.cwd,
          )
      }, POLL_MS)
      timer.unref?.()
      timers.set(sessionId, timer)
    }
    return `Listening for irsim comments in ${sessionId}.`
  }

  pi.on('before_agent_start', (event, ctx) =>
    hasIrsimConfig(ctx.cwd) ? { systemPrompt: `${event.systemPrompt}\n\n${SESSION_CONTEXT}` } : undefined,
  )

  pi.on('message_end', async (event, ctx) => {
    const sessionId = ctx.sessionManager.getSessionId()
    const { message } = event
    if (!timers.has(sessionId) || message.role !== 'assistant' || message.stopReason === 'aborted') return
    if (message.stopReason !== 'error') {
      if (working.has(sessionId)) return
      working.add(sessionId)
      await turn(sessionId, ctx.cwd, '--replied')
      return
    }
    const failure = JSON.stringify({ message: (message.errorMessage ?? '').slice(0, 4000) })
    const failed = await turn(sessionId, ctx.cwd, '--failed', failure)
    if (failed.text === 'limited') working.delete(sessionId)
  })

  pi.on('agent_end', async (event, ctx) => {
    const sessionId = ctx.sessionManager.getSessionId()
    if (!timers.has(sessionId)) return
    const last = event.messages.findLast((message) => message.role === 'assistant')
    if (!last || last.stopReason === 'error' || last.stopReason === 'aborted') return
    await turn(sessionId, ctx.cwd, '--replied', '--finished')
  })

  pi.on('model_select', async (event, ctx) => {
    const sessionId = ctx.sessionManager.getSessionId()
    if (!timers.has(sessionId) || working.has(sessionId)) return
    if (!event.previousModel || event.previousModel.provider === event.model.provider) return
    await turn(sessionId, ctx.cwd, '--tried')
  })

  pi.registerTool({
    name: 'design_canvas',
    label: 'Design canvas',
    description:
      'Reads and answers design canvas comments, asks structured questions, checks boards, lints the design folder, prints the active design rules, and checks the project. Actions: open, page, comments, reply, ask, resolve, check, lint, rules, doctor. ask sends a batch of structured questions with optional recommended options to a thread. check renders a board (or every board of a page) in headless Chromium and returns errors, warnings and a screenshot path to look at, after the format and layout problems of the design folder. lint lists the format and layout problems of the board files and design/canvas.json. rules prints the active design rules, checks (with defaults) and exceptions. doctor checks the project rules, git setup and config. Reply in at most three short sentences. Put long detail in the board or a file and link to it, not in the reply.',
    parameters: Type.Object({
      action: StringEnum(['open', 'page', 'comments', 'reply', 'ask', 'resolve', 'approve', 'check', 'lint', 'rules', 'doctor'] as const),
      page: Type.Optional(Type.String({ description: 'Page id, for open, page, comments and check.' })),
      board: Type.Optional(Type.String({ description: 'Board name, for open and check.' })),
      rest: Type.Optional(
        Type.Boolean({
          description:
            'For check with page: true checks only the boards that the earlier checks did not reach, or that changed since. Leave it out for a new check of the whole page.',
        }),
      ),
      status: Type.Optional(
        StringEnum(['draft', 'queued', 'delivered', 'resolved'] as const),
      ),
      id: Type.Optional(Type.String({ description: 'Comment id, for reply and resolve.' })),
      body: Type.Optional(
        Type.String({
          description:
            'Reply text, for reply, ask and resolve. Reply in at most three short sentences. Put long detail in the board or a file and link to it, not in the reply.',
        }),
      ),
      questions: Type.Optional(
        Type.Array(
          Type.Object({
            id: Type.String(),
            prompt: Type.String(),
            allowFreeText: Type.Optional(Type.Boolean()),
            options: Type.Array(
              Type.Object({
                id: Type.String(),
                label: Type.String(),
                recommended: Type.Optional(Type.Boolean()),
              }),
            ),
          }),
          { description: 'Structured questions for ask.' },
        ),
      ),
      session: Type.Optional(Type.String({ description: 'Pi session for a reply.' })),
    }),
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const args = toolArgs(params, ctx.cwd)
      if (!args.includes('--session')) {
        args.push('--session', ctx.sessionManager.getSessionId())
      }
      const result = await bridge(args, ctx.cwd, signal)
      return {
        content: [{ type: 'text', text: result.ok ? result.text : `irsim: ${result.text}` }],
        details: { action: params.action, ok: result.ok },
      }
    },
  })

  pi.registerCommand('irsim', {
    description: 'Open irsim and listen for its comments',
    handler: async (args, ctx) => {
      const opened = await bridge(
        [
          'tool',
          '--action',
          'open',
          '--agent',
          'pi',
          '--session',
          ctx.sessionManager.getSessionId(),
          '--cwd',
          ctx.cwd,
          ...(args.trim() ? ['--target', args.trim()] : []),
        ],
        ctx.cwd,
      )
      const started = await listen(ctx)
      ctx.ui.notify(opened.ok ? `${opened.text} ${started}` : `irsim: ${opened.text}`, opened.ok ? 'info' : 'error')
    },
  })

  pi.registerCommand('irsim-stop', {
    description: 'Stop listening for irsim comments',
    handler: async (_args, ctx) => {
      const sessionId = ctx.sessionManager.getSessionId()
      clear(sessionId)
      if (listening === sessionId) listening = null
      await bridge(['leave', '--session', sessionId, '--cwd', ctx.cwd], ctx.cwd)
      ctx.ui.notify('Stopped listening for irsim comments.', 'info')
    },
  })

  pi.registerCommand('irsim-comments', {
    description: 'Count the open irsim comments per page',
    handler: async (args, ctx) => {
      const tool = ['tool', '--action', 'comments', '--cwd', ctx.cwd]
      if (args.trim()) tool.push('--page', args.trim())
      const listed = await bridge(tool, ctx.cwd)
      ctx.ui.notify(listed.ok ? listed.text : `irsim: ${listed.text}`, listed.ok ? 'info' : 'error')
    },
  })

  pi.on('session_shutdown', async () => {
    for (const sessionId of [...timers.keys()]) {
      clear(sessionId)
      await bridge(['leave', '--session', sessionId], process.cwd()).catch(() => undefined)
    }
  })
}
