import { isAgentId } from '../agents'
import { isRecord, isText } from '../comments-input'
import { VALID_CHECK_GROUP_IDS, type CheckGroupId } from '../rule-groups'
import { MAX_CRITERIA, MAX_SEATS, MIN_CRITERIA, type Criterion, type SeatSetup } from './council-types'
import { EFFORTS, type Effort } from './judge-agent'
import { judgeAgent } from './judge-agents'

const MAX_NAME = 40
const MAX_TEXT = 300
const MAX_DECIDED = 10

export const parseSeat = (value: unknown): SeatSetup | string => {
  if (!isRecord(value) || !isAgentId(value.agent) || !judgeAgent(value.agent)) return 'a seat needs an agent that irsim can run'
  const { agent, model, effort } = value
  if (model !== undefined && (!isText(model) || model.length > 200)) return 'model must be text'
  if (effort !== undefined && !EFFORTS.includes(effort as Effort)) return `effort must be ${EFFORTS.join(', ')}`
  return { agent, ...(model ? { model } : {}), ...(effort ? { effort: effort as Effort } : {}) }
}

export const parseSeats = (value: unknown): SeatSetup[] | string => {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_SEATS) return `seats must hold 1 to ${MAX_SEATS} agents`
  const seats = value.map(parseSeat)
  return seats.find((seat) => typeof seat === 'string') ?? (seats as SeatSetup[])
}

export const parseCriteria = (value: unknown): Criterion[] | string => {
  if (!Array.isArray(value) || value.length < MIN_CRITERIA || value.length > MAX_CRITERIA)
    return `choose ${MIN_CRITERIA} to ${MAX_CRITERIA} criteria`
  const criteria: Criterion[] = []
  for (const item of value as unknown[]) {
    if (!isRecord(item) || !isText(item.name) || !isText(item.text)) return 'a criterion needs a name and a text'
    const name = item.name.trim()
    if (name.length > MAX_NAME || item.text.length > MAX_TEXT) return 'a criterion is too long'
    if (criteria.some((other) => other.name === name)) return `there are two criteria named ${name}`
    criteria.push({ name, text: item.text.trim() })
  }
  return criteria
}

export const parseDecided = (value: unknown): string[] | string =>
  value === undefined
    ? []
    : Array.isArray(value) && value.length <= MAX_DECIDED && value.every((item) => isText(item) && item.length <= MAX_TEXT)
      ? value.map((item: string) => item.trim())
      : `decided must hold up to ${MAX_DECIDED} short texts`

export const parseRuleGroups = (value: unknown): CheckGroupId[] | string => {
  if (value === undefined) return []
  if (!Array.isArray(value)) return 'ruleGroups must be a list of group names'
  const out: CheckGroupId[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !VALID_CHECK_GROUP_IDS.has(item as CheckGroupId)) {
      return 'ruleGroups must hold only lint, rendered, phone, or rtl'
    }
    if (!out.includes(item as CheckGroupId)) out.push(item as CheckGroupId)
  }
  return out
}
