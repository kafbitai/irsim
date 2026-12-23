import type { Problem } from './lint-design.mjs'

export type BoardSource = { name: string; file: string; source: string; props: Record<string, unknown> }
export const RULE_CHECKS: Record<'use-design-tokens-only' | 'support-light-dark-themes', string>
export function checkOf(rule: { id: string; enforcement: string; lintCode?: string }): string | undefined
export function activeChecks(designDir: string): Set<string>
export function lintDesignRules(
  designDir: string,
  boards: BoardSource[],
  add: (severity: Problem['severity'], file: string, path: string, rule: string, message: string, fix: string) => void,
): void
