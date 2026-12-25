import { execFile } from 'node:child_process'
import type { AgentId } from '../agents'
import { JUDGE_AGENTS } from './judge-agents'

const TIMEOUT_MS = 10_000

export type FoundAgent = { id: AgentId; installed: boolean; version?: string; reportsImages: boolean; hasEffort: boolean }

/** The version of a command on this machine, or null when it does not run. Prints a version and spends nothing. */
const versionOf = (command: string): Promise<string | null> => {
  // On Windows `cmd` is the system shell and not Command Code.
  if (process.platform === 'win32' && command === 'cmd') return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(command, ['--version'], { timeout: TIMEOUT_MS }, (error, stdout) =>
      resolve(error ? null : (stdout.match(/\d+\.\d+[\w.-]*/)?.[0] ?? '')),
    )
  })
}

/** Which judges this machine can run. Whether an agent is signed in shows only when it runs. */
export const findAgents = (): Promise<FoundAgent[]> =>
  Promise.all(
    JUDGE_AGENTS.map(async ({ id, command, reportsImages, hasEffort }) => {
      const version = await versionOf(command)
      return { id, installed: version !== null, ...(version ? { version } : {}), reportsImages, hasEffort }
    }),
  )
