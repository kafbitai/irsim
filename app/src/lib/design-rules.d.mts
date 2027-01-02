import type { Problem } from './lint-design.mjs'

export type BoardSource = { name: string; file: string; source: string; props: Record<string, unknown> }
export type CheckLevel = 'error' | 'warning' | 'note' | 'off'
export type CheckDefaultsEntry = {
  level: CheckLevel
  ruleId?: string
  title: string
  description: string
  /** The WCAG 2.2 criteria the check covers, such as `1.4.3 AA`. */
  wcag?: string[]
}
export type ResolvedCheck = CheckDefaultsEntry & {
  source: 'file' | 'rule' | 'default'
  [option: string]: unknown
}
export type RuleException = {
  check: string
  board?: string
  match?: string
  reason?: string
  [option: string]: unknown
}
export type ResolvedDesignRules = {
  exists: boolean
  rules: Array<{
    id: string
    title: string
    category: string
    severity: string
    enforcement: string
    enabled: boolean
    description: string
    lintCode?: string
  }>
  checks: Record<string, ResolvedCheck>
  exceptions: RuleException[]
  summary: string
  error?: string
}
export const RULE_CHECKS: Record<'use-design-tokens-only' | 'support-light-dark-themes', string>
export const CHECK_LEVELS: Set<CheckLevel>
export const CHECK_DEFAULTS: Record<string, CheckDefaultsEntry>
export const STARTER_RULES: ResolvedDesignRules['rules']
export function checkOf(rule: { id: string; enforcement: string; lintCode?: string }): string | undefined
export function activeChecks(designDir: string): Set<string>
export function parseRulesText(text: string): {
  exists: boolean
  rules: ResolvedDesignRules['rules'] | null
  checks: Record<string, unknown>
  exceptions: RuleException[]
  error: string | null
}
export function parseRulesFromFiles(files: ReadonlyMap<string, string | Uint8Array>): {
  exists: boolean
  rules: ResolvedDesignRules['rules'] | null
  checks: Record<string, unknown>
  exceptions: RuleException[]
  error: string | null
}
export function parseRulesFile(designDir: string): {
  exists: boolean
  rules: ResolvedDesignRules['rules'] | null
  checks: Record<string, unknown>
  exceptions: RuleException[]
  error: string | null
}
export function resolveDesignRulesFromFiles(files: ReadonlyMap<string, string | Uint8Array>): ResolvedDesignRules
export function resolveDesignRules(designDir: string): ResolvedDesignRules
export function rulesSummary(designDir: string): string
export function formatRulesText(resolved: ResolvedDesignRules): string
export function groupProblems<T extends Pick<Problem, 'severity' | 'rule' | 'file' | 'message' | 'source' | 'boards'>>(
  problems: T[],
): T[]
export function lintDesignRulesFromFiles(
  files: ReadonlyMap<string, string | Uint8Array>,
  boards: BoardSource[],
  add: (severity: Problem['severity'], file: string, path: string, rule: string, message: string, fix: string) => void,
): void
export function lintDesignRules(
  designDir: string,
  boards: BoardSource[],
  add: (severity: Problem['severity'], file: string, path: string, rule: string, message: string, fix: string) => void,
): void
