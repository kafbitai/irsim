import type { AgentId } from '../agents'
import { claudeCode } from './agents/claude-code'
import { codex } from './agents/codex'
import { commandCode } from './agents/command-code'
import { opencode } from './agents/opencode'
import { pi } from './agents/pi'
import type { JudgeAgent } from './judge-agent'

/** Every agent irsim can run as a judge. A seat for another agent is one file and one entry here. */
export const JUDGE_AGENTS: readonly JudgeAgent[] = [claudeCode, codex, opencode, pi, commandCode]

export const judgeAgent = (id: AgentId): JudgeAgent | undefined => JUDGE_AGENTS.find((agent) => agent.id === id)
