import { agentName } from '../../lib/agents'
import type { SessionLimit } from '../../lib/comments-types'
import type { Session } from './types'

type Shown = { agent: Session['agent']; limit: SessionLimit; freeSince?: number }
/** The sessions whose usage limit the canvas showed, by session id. */
export type ShownLimits = ReadonlyMap<string, Shown>
/** `works`: the session has no limit any more. `reset`: Codex is idle, so only its reset time says so. */
type Ended = { agent: Session['agent']; how: 'works' | 'reset'; isQueued: boolean }

/** An older connector clears the limit on a prompt, before its turn runs, so it can still fail for this long. */
const CONFIRM_MS = 4000

/** Reads one poll of the sessions: the limits to remember, and the ones that ended for good. */
export const endedLimits = (
  shown: ShownLimits,
  sessions: readonly Session[],
  now = Date.now(),
): { shown: ShownLimits; ended: Ended[] } => {
  const next = new Map<string, Shown>()
  const ended: Ended[] = []
  for (const { id, agent, limit } of sessions) if (limit) next.set(id, { agent, limit })
  for (const [id, one] of shown) {
    if (next.has(id)) continue
    const session = sessions.find((listed) => listed.id === id)
    const isListed = session !== undefined
    // A try is not a success yet.
    if (session?.tried) {
      next.set(id, { agent: one.agent, limit: one.limit })
      continue
    }
    const { agent, limit } = one
    // Codex answers nothing while it is idle, so after its reset time it needs a prompt or a new comment.
    const isReset = agent === 'codex' && limit.resetsAt !== undefined && Date.parse(limit.resetsAt) <= now
    if (!isListed && !isReset) continue
    const freeSince = one.freeSince ?? now
    if (now - freeSince < CONFIRM_MS) next.set(id, { ...one, freeSince })
    else ended.push({ agent, how: isReset ? 'reset' : 'works', isQueued: (limit.queued ?? 0) > 0 })
  }
  return { shown: next, ended }
}

const namesOf = (ended: readonly Ended[]): string[] => [...new Set(ended.map(({ agent }) => agentName(agent)))]

export const recoveryText = (ended: readonly Ended[]): string | null => {
  const works = ended.filter(({ how }) => how === 'works')
  const reset = ended.filter(({ how }) => how === 'reset')
  const names = namesOf(works)
  const isOne = names.length === 1
  const list = new Intl.ListFormat('en', { type: 'conjunction' })
  const texts = [
    ...(works.length > 0 ? [`${list.format(names)} ${isOne ? 'works' : 'work'} again.`] : []),
    ...(works.some(({ isQueued }) => isQueued) ? [`Sending ${isOne ? 'its' : 'their'} queued comments.`] : []),
    ...(reset.length > 0 ? [`The usage limit of ${list.format(namesOf(reset))} has reset.`] : []),
    ...(reset.some(({ isQueued }) => isQueued) ? ['Your next prompt there delivers its queued comments.'] : []),
  ]
  return texts.length > 0 ? texts.join(' ') : null
}
