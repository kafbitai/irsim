import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mock } from 'bun:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import opencode from '../../plugin/harnesses/opencode/irsim.js'

mock.module('@earendil-works/pi-ai', () => ({
  StringEnum: () => ({}),
  Type: { Object: () => ({}), Optional: () => ({}), String: () => ({}) },
}))

const SESSION = 'ses_1'

/** A fake `irsim` that logs its arguments and calls every `--failed` report a limit. */
describe('connectors at a usage limit', () => {
  const real = globalThis.setInterval
  const savedBin = process.env.IRSIM_BIN
  let dir = ''
  let log = ''
  let poll: () => Promise<void> | void = () => undefined
  let cleanup: () => unknown = () => undefined

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'irsim-connector-'))
    log = join(dir, 'argv.log')
    const bin = join(dir, 'irsim')
    writeFileSync(
      bin,
      `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\ncase "$*" in *--failed*) echo limited ;; esac\n`,
    )
    chmodSync(bin, 0o755)
    process.env.IRSIM_BIN = bin
    globalThis.setInterval = ((run: () => void, ms?: number) => {
      if (ms === 2000) poll = run
      return real(() => undefined, 1 << 30)
    }) as unknown as typeof setInterval
  })
  afterEach(async () => {
    await cleanup()
    globalThis.setInterval = real
    if (savedBin === undefined) delete process.env.IRSIM_BIN
    else process.env.IRSIM_BIN = savedBin
    rmSync(dir, { recursive: true, force: true })
  })

  const lines = (command: string) =>
    (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [])
      .filter((line) => line.startsWith(`bridge ${command} `))
      .map((line) => line.replace(`bridge ${command} --session ${SESSION} --cwd ${dir}`, '').trim())
  const turns = () => lines('turn')
  const claims = async () => {
    const before = lines('claim').length
    await poll()
    return lines('claim').length - before
  }

  describe('OpenCode', () => {
    type Event = { type: string; data: Record<string, unknown> }
    const start = async () => {
      const waiting: Array<(value: IteratorResult<Event>) => void> = []
      const commands: Array<{ name: string; execute: (input: { sessionID: string }) => Promise<void> }> = []
      const events = {
        [Symbol.asyncIterator]: () => events,
        next: () => new Promise<IteratorResult<Event>>((resolve) => waiting.push(resolve)),
        return: async () => ({ done: true, value: undefined }),
      }
      const dispose = (await opencode.setup({
        location: { directory: dir },
        command: {
          transform: async (edit: (editor: { add: (command: (typeof commands)[number]) => void }) => void) =>
            edit({ add: (command) => commands.push(command) }),
        },
        tool: { transform: async () => undefined },
        session: { synthetic: async () => undefined, prompt: async () => undefined },
        event: { subscribe: () => events },
      })) as () => void
      cleanup = dispose
      await commands.find((command) => command.name === 'irsim')!.execute({ sessionID: SESSION })
      /** Resolves when the connector has handled the event and asks for the next one. */
      return async (type: string, data: Record<string, unknown> = {}) => {
        while (waiting.length === 0) await Bun.sleep(1)
        waiting.shift()!({ done: false, value: { type, data: { sessionID: SESSION, ...data } } })
        while (waiting.length === 0) await Bun.sleep(1)
      }
    }
    const failure = { error: { type: 'provider.go-limit', message: 'private text', retryAfterMs: 9 } }

    it('reports the failed turn without its text, and a prompt ends the limit', async () => {
      const emit = await start()
      await emit('session.execution.failed', failure)
      expect(turns()).toEqual(['--failed {"type":"provider.go-limit","retryAfterMs":9}'])
      await emit('session.execution.started')
      expect(turns()[1]).toBe('--replied')
      expect(await claims()).toBe(0)
      await emit('session.step.ended', { finish: 'stop' })
      expect(await claims()).toBe(1)
      await emit('session.execution.succeeded')
      expect(turns()[2]).toBe('--replied --finished')
    })

    it('ends the limit of an idle session on another credential or model', async () => {
      const emit = await start()
      await emit('session.execution.succeeded')
      await emit('credential.switched', { credentialID: 'cred_2' })
      await emit('session.model.selected')
      expect(turns()).toEqual(['--replied --finished'])
      await emit('session.execution.failed', failure)
      await emit('credential.switched', { credentialID: null })
      expect(turns()).toHaveLength(2)
      await emit('credential.switched', { credentialID: 'cred_2' })
      await emit('session.model.selected')
      expect(turns().slice(2)).toEqual(['--replied', '--replied'])
    })

    it('ignores the events of a session that does not listen', async () => {
      const emit = await start()
      await emit('session.execution.failed', { ...failure, sessionID: 'ses_other' })
      expect(turns()).toEqual([])
    })
  })

  describe('Pi', () => {
    const start = async () => {
      const { default: pi } = await import('../../plugin/harnesses/pi/irsim')
      const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>()
      const commands = new Map<string, { handler: (args: string, ctx: unknown) => Promise<void> }>()
      const ctx = { cwd: dir, sessionManager: { getSessionId: () => SESSION }, ui: { notify: () => undefined }, isIdle: () => true }
      pi({
        on: (name: string, run: (event: unknown, ctx: unknown) => unknown) => handlers.set(name, run),
        registerTool: () => undefined,
        registerCommand: (name: string, command: { handler: (args: string, ctx: unknown) => Promise<void> }) =>
          commands.set(name, command),
        sendUserMessage: () => undefined,
      } as never)
      cleanup = () => handlers.get('session_shutdown')!({}, ctx)
      await commands.get('irsim')!.handler('', ctx)
      return async (type: string, event: Record<string, unknown> = {}) => handlers.get(type)!(event, ctx)
    }
    const failed = { role: 'assistant', stopReason: 'error', errorMessage: 'GoUsageLimitError' }
    const answered = { role: 'assistant', stopReason: 'stop' }

    it('reports the failed turn, and a prompt ends the limit', async () => {
      const emit = await start()
      await emit('message_end', { message: failed })
      await emit('agent_end', { messages: [failed] })
      expect(turns()).toEqual(['--failed {"message":"GoUsageLimitError"}'])
      await emit('before_agent_start', { systemPrompt: '' })
      expect(await claims()).toBe(0)
      await emit('message_end', { message: answered })
      expect(await claims()).toBe(1)
      await emit('agent_end', { messages: [answered] })
      expect(turns().slice(1)).toEqual(['--replied', '--replied --finished'])
    })

    it('ends the limit of an idle session on another provider only', async () => {
      const emit = await start()
      await emit('message_end', { message: failed })
      await emit('model_select', { model: { provider: 'openai-codex' }, previousModel: { provider: 'openai-codex' } })
      expect(turns()).toHaveLength(1)
      await emit('model_select', { model: { provider: 'anthropic' }, previousModel: { provider: 'openai-codex' } })
      expect(turns()[1]).toBe('--replied')
    })
  })
})
