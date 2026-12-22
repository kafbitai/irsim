import type { RuleCategory, RuleSeverity } from './design-system'

/** The starter rule that the Duplicates tab checks. */
export const DUPLICATES_RULE = 'reuse-repeated-elements'

export const RULE_GROUPS: { category: RuleCategory; label: string }[] = [
  { category: 'Components', label: 'Components' },
  { category: 'Tokens', label: 'Color and theme' },
  { category: 'Layout', label: 'Layout' },
  { category: 'Visual identity', label: 'Visual identity' },
]

export const RULE_LEVELS: { severity: RuleSeverity; label: string; text: string }[] = [
  { severity: 'error', label: 'Required', text: 'Agents always follow it.' },
  { severity: 'warning', label: 'Recommended', text: 'Agents follow it unless you say otherwise.' },
  { severity: 'guidance', label: 'Suggestion', text: 'Agents use it when it fits.' },
]

/** `Status pill` names the board `StatusPill`. Empty when the text has no Latin letter to start with. */
export const boardNameFromTitle = (title: string): string =>
  title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')
    .replace(/^\d+/, '')
    .slice(0, 64)

export const slugifyId = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || `rule-${Date.now()}`

export const titleFromSlug = (slug: string): string => {
  const words = slug.replace(/[-_]+/g, ' ').trim()
  return words.startsWith('irsim') ? words : words.charAt(0).toUpperCase() + words.slice(1)
}

/** One value of the front matter: on the line of its key, or folded over the indented lines after it. */
const frontmatterValue = (matter: string, key: string): string | undefined => {
  const match = new RegExp(`^${key}:[^\\S\\n]*(.*)((?:\\n(?:[^\\S\\n]+.*|[^\\S\\n]*(?=\\n)))*)`, 'm').exec(matter)
  if (!match) return undefined
  const [, first = '', rest = ''] = match
  const start = /^[>|][+-]?\d*\s*$/.test(first) ? '' : first
  const text = `${start} ${rest}`.replace(/\s+/g, ' ').trim()
  return text.replace(/^["']|["']$/g, '') || undefined
}

export const parseSkillFrontmatter = (
  content: string,
): { name?: string | undefined; description?: string | undefined } => {
  const matter = /^---\s*\n([\s\S]*?)\n---/.exec(content)?.[1]
  if (!matter) return {}
  return { name: frontmatterValue(matter, 'name'), description: frontmatterValue(matter, 'description') }
}

/** The instructions of a skill. The front matter stays when it holds more than a name and a description. */
export const skillInstructions = (content: string): string => {
  const match = /^---\s*\n([\s\S]*?)\n---[^\S\n]*(?:\n|$)/.exec(content)
  if (!match) return content.trim()
  const plain = (match[1] ?? '')
    .split('\n')
    .every((line) => line.trim() === '' || /^(?:(?:name|description):|\s)/.test(line))
  return (plain ? content.slice(match[0].length) : content).trim()
}
