import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { designDir } from './design-dir'
import {
  CHECK_DEFAULTS,
  CHECK_LEVELS,
  resolveDesignRules,
  STARTER_RULES,
  type CheckLevel,
  type ResolvedDesignRules,
  type RuleException,
} from './design-rules.mjs'
import { DEFAULT_TAP_MIN, MAX_TAP_LIMIT, MIN_TAP_LIMIT } from './rule-groups'

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const MAX_REASON_LENGTH = 500
const MAX_BOARD_LENGTH = 120
const MAX_MATCH_LENGTH = 300

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export class RulesFileError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

const isKnownCheck = (code: string): boolean =>
  !UNSAFE_KEYS.has(code) && Object.hasOwn(CHECK_DEFAULTS, code)

const readRawRulesObject = (dir: string): Record<string, unknown> => {
  const file = join(dir, 'rules.json')
  if (!existsSync(file)) {
    return {
      version: 1,
      rules: STARTER_RULES.map((rule) => ({ ...rule })),
      checks: {},
      exceptions: [],
    }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new RulesFileError('Malformed design/rules.json: invalid JSON', 422)
  }
  if (Array.isArray(parsed)) {
    return { version: 1, rules: parsed, checks: {}, exceptions: [] }
  }
  if (!isPlainObject(parsed)) {
    throw new RulesFileError('Malformed design/rules.json: expected a JSON object or rules array', 422)
  }
  return { ...parsed }
}

const writeRawRulesObject = (data: Record<string, unknown>, dir: string): void => {
  mkdirSync(dir, { recursive: true })
  const target = join(dir, 'rules.json')
  const suffix = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`
  const tmp = join(dir, `.rules.json.${suffix}.tmp`)
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  renameSync(tmp, target)
}

const cloneChecks = (raw: unknown): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  if (!isPlainObject(raw)) return out
  for (const key of Object.keys(raw)) {
    if (UNSAFE_KEYS.has(key)) continue
    out[key] = raw[key]
  }
  return out
}

const cloneExceptions = (raw: unknown): RuleException[] => {
  if (!Array.isArray(raw)) return []
  return raw.filter((item): item is RuleException => isPlainObject(item) && typeof item.check === 'string')
}

export const updateCheckInRulesFile = (
  input: {
    check: unknown
    level?: unknown
    min?: unknown
    reset?: unknown
  },
  dir: string = designDir(),
): ResolvedDesignRules => {
  if (typeof input.check !== 'string' || !isKnownCheck(input.check)) {
    throw new RulesFileError('Unknown check id', 400)
  }
  const check = input.check
  const meta = CHECK_DEFAULTS[check]!
  const doc = readRawRulesObject(dir)
  const checks = cloneChecks(doc.checks)

  if (input.reset === true) {
    delete checks[check]
    const nextDoc = { ...doc, checks }
    writeRawRulesObject(nextDoc, dir)
    // If the check still resolves to a non-default level from the legacy `rules` array,
    // store the default level explicitly in `checks` so Reset restores the default.
    const afterDelete = resolveDesignRules(dir)
    if (afterDelete.checks[check]?.source === 'rule' && afterDelete.checks[check]?.level !== meta.level) {
      checks[check] = meta.level
      writeRawRulesObject({ ...doc, checks }, dir)
      return resolveDesignRules(dir)
    }
    return afterDelete
  }

  if (input.level === undefined && input.min === undefined) {
    throw new RulesFileError('Provide level, min, or reset', 400)
  }

  const resolvedBefore = resolveDesignRules(dir).checks[check]
  const existingEntry = Object.hasOwn(checks, check) ? checks[check] : undefined
  const existingObj = isPlainObject(existingEntry) ? { ...existingEntry } : null
  let nextLevel: CheckLevel =
    typeof existingEntry === 'string' && CHECK_LEVELS.has(existingEntry as CheckLevel)
      ? (existingEntry as CheckLevel)
      : existingObj && typeof existingObj.level === 'string' && CHECK_LEVELS.has(existingObj.level as CheckLevel)
        ? (existingObj.level as CheckLevel)
        : (resolvedBefore?.level ?? meta.level)

  if (input.level !== undefined) {
    if (typeof input.level !== 'string' || !CHECK_LEVELS.has(input.level as CheckLevel)) {
      throw new RulesFileError('Invalid check level (expected error, warning, note, or off)', 400)
    }
    nextLevel = input.level as CheckLevel
  }

  let nextMin: number | undefined
  if (input.min !== undefined) {
    if (check !== 'tap-size') {
      throw new RulesFileError('Limit (min) can only be set for tap-size', 400)
    }
    if (
      typeof input.min !== 'number' ||
      !Number.isInteger(input.min) ||
      input.min < MIN_TAP_LIMIT ||
      input.min > MAX_TAP_LIMIT
    ) {
      throw new RulesFileError(`tap-size min must be an integer between ${MIN_TAP_LIMIT} and ${MAX_TAP_LIMIT}`, 400)
    }
    nextMin = input.min
  } else if (existingObj && typeof existingObj.min === 'number' && Number.isFinite(existingObj.min)) {
    nextMin = existingObj.min
  }

  const hasCustomMin = check === 'tap-size' && nextMin !== undefined && nextMin !== DEFAULT_TAP_MIN
  const extraProps: Record<string, unknown> = {}
  if (existingObj) {
    for (const [key, value] of Object.entries(existingObj)) {
      if (UNSAFE_KEYS.has(key) || key === 'level' || key === 'min') continue
      extraProps[key] = value
    }
  }

  if (hasCustomMin) {
    checks[check] = { ...extraProps, level: nextLevel, min: nextMin }
  } else if (Object.keys(extraProps).length > 0) {
    checks[check] = { ...extraProps, level: nextLevel }
  } else if (nextLevel === meta.level && resolvedBefore?.source !== 'rule') {
    delete checks[check]
  } else {
    checks[check] = nextLevel
  }

  writeRawRulesObject({ ...doc, checks }, dir)
  return resolveDesignRules(dir)
}

export const addExceptionToRulesFile = (
  input: {
    check: unknown
    board?: unknown
    match?: unknown
    reason: unknown
  },
  dir: string = designDir(),
): ResolvedDesignRules => {
  if (typeof input.check !== 'string' || !isKnownCheck(input.check)) {
    throw new RulesFileError('Unknown check id', 400)
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
  if (!reason) {
    throw new RulesFileError('Exception reason is required', 400)
  }
  if (reason.length > MAX_REASON_LENGTH) {
    throw new RulesFileError(`Exception reason must be ${MAX_REASON_LENGTH} characters or fewer`, 400)
  }

  let board = '*'
  if (input.board !== undefined) {
    if (typeof input.board !== 'string') {
      throw new RulesFileError('Exception board must be text', 400)
    }
    const trimmed = input.board.trim()
    if (trimmed.length > MAX_BOARD_LENGTH) {
      throw new RulesFileError(`Exception board must be ${MAX_BOARD_LENGTH} characters or fewer`, 400)
    }
    board = trimmed || '*'
  }

  let match: string | undefined
  if (input.match !== undefined) {
    if (typeof input.match !== 'string') {
      throw new RulesFileError('Exception match must be text', 400)
    }
    const trimmed = input.match.trim()
    if (trimmed.length > MAX_MATCH_LENGTH) {
      throw new RulesFileError(`Exception match must be ${MAX_MATCH_LENGTH} characters or fewer`, 400)
    }
    if (trimmed) match = trimmed
  }

  const doc = readRawRulesObject(dir)
  const exceptions = cloneExceptions(doc.exceptions)
  const nextEntry: RuleException = {
    check: input.check,
    board,
    ...(match ? { match } : {}),
    reason,
  }
  writeRawRulesObject({ ...doc, exceptions: [...exceptions, nextEntry] }, dir)
  return resolveDesignRules(dir)
}

export const removeExceptionFromRulesFile = (
  input: { index: unknown },
  dir: string = designDir(),
): ResolvedDesignRules => {
  if (typeof input.index !== 'number' || !Number.isInteger(input.index) || input.index < 0) {
    throw new RulesFileError('Invalid exception index', 400)
  }
  const doc = readRawRulesObject(dir)
  const exceptions = cloneExceptions(doc.exceptions)
  if (input.index >= exceptions.length) {
    throw new RulesFileError('Exception not found', 404)
  }
  writeRawRulesObject({ ...doc, exceptions: exceptions.toSpliced(input.index, 1) }, dir)
  return resolveDesignRules(dir)
}
