export type Severity = 'high' | 'medium' | 'low'
export type Finding = { criterion: string; severity: Severity; evidence: string; defect: string; fix: string }
export type Verdict = {
  sentence: string
  /** Whole numbers from 0 to 10, one for each criterion. */
  scores: Record<string, number>
  overall: number
  findings: Finding[]
  strengths: string[]
}

const SEVERITIES: readonly Severity[] = ['high', 'medium', 'low']
const MAX_STRENGTHS = 3
const text = { type: 'string' } as const
const score = { type: 'integer', minimum: 0, maximum: 10 } as const
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
})

/** The JSON Schema of a verdict. Every field is required, because Codex refuses optional ones. */
export const verdictSchema = (criteria: readonly string[]) =>
  object({
    sentence: text,
    scores: object(Object.fromEntries(criteria.map((name) => [name, score]))),
    overall: score,
    findings: {
      type: 'array',
      items: object({
        criterion: { type: 'string', enum: [...criteria] },
        severity: { type: 'string', enum: [...SEVERITIES] },
        evidence: text,
        defect: text,
        fix: text,
      }),
    },
    strengths: { type: 'array', items: text },
  })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isScore = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10

/** Reads a verdict, or throws with the reason a person sees. A judge without all scores gave no verdict. */
export const readVerdict = (value: unknown, criteria: readonly string[]): Verdict => {
  if (!isRecord(value)) throw new Error('The answer was not a verdict.')
  const { sentence, scores, overall, findings, strengths } = value
  if (!isRecord(scores) || !isScore(overall) || !criteria.every((name) => isScore(scores[name])))
    throw new Error('The answer had no whole score from 0 to 10 for every criterion.')
  if (typeof sentence !== 'string' || !sentence.trim()) throw new Error('The answer had no sentence.')
  if (!Array.isArray(findings)) throw new Error('The answer had no list of findings.')
  return {
    sentence: sentence.trim(),
    scores: Object.fromEntries(criteria.map((name) => [name, scores[name] as number])),
    overall,
    findings: findings.map((item: unknown) => {
      if (
        !isRecord(item) ||
        !SEVERITIES.includes(item.severity as Severity) ||
        !criteria.includes(item.criterion as string) ||
        ![item.evidence, item.defect, item.fix].every((part) => typeof part === 'string')
      )
        throw new Error('A finding in the answer was not complete.')
      const { criterion, severity, evidence, defect, fix } = item as Finding
      return { criterion, severity, evidence, defect, fix }
    }),
    strengths: Array.isArray(strengths)
      ? strengths.filter((item): item is string => typeof item === 'string').slice(0, MAX_STRENGTHS)
      : [],
  }
}

export type Choice = { better: 'A' | 'B' | 'same'; reason: string }

export const choiceSchema = object({ better: { type: 'string', enum: ['A', 'B', 'same'] }, reason: text })

/** Reads a blind pick, or throws with the reason a person sees. */
export const readChoice = (value: unknown): Choice => {
  if (!isRecord(value) || (value.better !== 'A' && value.better !== 'B' && value.better !== 'same'))
    throw new Error('The answer did not pick A, B or same.')
  if (typeof value.reason !== 'string' || !value.reason.trim()) throw new Error('The answer gave no reason.')
  return { better: value.better, reason: value.reason.trim() }
}

/** The JSON object in an answer: the whole text, a fenced block, or the outermost braces. */
export const jsonOf = (answer: string): unknown => {
  const fenced = answer.match(/```(?:json)?\s*\n([^]*?)\n```/)?.[1]
  const braces = answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)
  for (const candidate of [answer, fenced, braces]) {
    if (!candidate?.trim()) continue
    try {
      return JSON.parse(candidate)
    } catch {}
  }
  throw new Error('The answer was not JSON.')
}
