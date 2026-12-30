import { designDir } from '../../../../lib/design-dir'
import {
  checkDesignRules,
  DEFAULT_DESIGN_RULES,
  isDesignRule,
  readBoundedJson,
  readDesignRules,
  VALID_RULE_CATEGORIES,
  VALID_RULE_ENFORCEMENTS,
  VALID_RULE_SEVERITIES,
  writeDesignRules,
  type DesignRule,
  type RuleCategory,
  type RuleEnforcement,
  type RuleSeverity,
} from '../../../../lib/design-system'
import { slugifyId } from '../../../../lib/design-system-text'
import { startedFromCanvas } from '../../../../lib/local-request'
import { withRulesLock } from '../../../../lib/rules-file'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const VALID_LINT_CODE = /^[a-z0-9][a-z0-9-]{0,47}$/

const save = async (
  rules: DesignRule[],
  extra: Record<string, unknown> = {},
  status = 200,
): Promise<Response> => {
  writeDesignRules(rules)
  return Response.json({ ...extra, rules, statuses: await checkDesignRules() }, { status })
}

const current = (): DesignRule[] | Response => {
  try {
    return readDesignRules()
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not read the rules'
    return Response.json(
      { error: `${message}. Fix the file, then try again. Nothing was changed.` },
      { status: 422 },
    )
  }
}

export async function GET(): Promise<Response> {
  const rules = current()
  if (rules instanceof Response) return rules
  return Response.json({ rules, statuses: await checkDesignRules() })
}

export async function POST(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403 })
  }
  const parsed = await readBoundedJson(request)
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: parsed.status })
  }
  const body = parsed.data
  if (body.action === 'add-starters') {
    return withRulesLock(designDir(), async () => {
      const rules = current()
      if (rules instanceof Response) return rules
      const missing = DEFAULT_DESIGN_RULES.filter((one) => !rules.some((rule) => rule.id === one.id))
      return save([...rules, ...missing], {}, 201)
    })
  }
  if (body.action === 'restore') {
    const { rule, index } = body
    if (!isDesignRule(rule) || typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
      return Response.json({ error: 'Invalid rule' }, { status: 400 })
    }
    return withRulesLock(designDir(), async () => {
      const rules = current()
      if (rules instanceof Response) return rules
      if (rules.some((one) => one.id === rule.id)) {
        return Response.json({ error: 'This rule exists already' }, { status: 409 })
      }
      return save(rules.toSpliced(index, 0, rule), { rule }, 201)
    })
  }
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  if (!title) {
    return Response.json({ error: 'Rule title is required' }, { status: 400 })
  }

  const category = (body?.category ?? 'Components') as RuleCategory
  if (!VALID_RULE_CATEGORIES.has(category)) {
    return Response.json({ error: 'Invalid rule category' }, { status: 400 })
  }
  const severity = (body?.severity ?? 'warning') as RuleSeverity
  if (!VALID_RULE_SEVERITIES.has(severity)) {
    return Response.json({ error: 'Invalid rule severity' }, { status: 400 })
  }
  const enforcement = (body?.enforcement ?? 'agent-only') as RuleEnforcement
  if (!VALID_RULE_ENFORCEMENTS.has(enforcement)) {
    return Response.json({ error: 'Invalid rule enforcement' }, { status: 400 })
  }
  if (body?.lintCode !== undefined) {
    if (typeof body.lintCode !== 'string' || !VALID_LINT_CODE.test(body.lintCode)) {
      return Response.json({ error: 'Invalid lintCode' }, { status: 400 })
    }
  }

  return withRulesLock(designDir(), async () => {
    const rules = current()
    if (rules instanceof Response) return rules
    const rawId = typeof body?.id === 'string' ? body.id.trim() : ''
    const baseId = rawId ? slugifyId(rawId) : slugifyId(title)
    const id = rules.some((r) => r.id === baseId) ? `${baseId}-${Date.now().toString(36)}` : baseId
    const next: DesignRule = {
      id,
      title,
      category,
      severity,
      enforcement,
      enabled: typeof body?.enabled === 'boolean' ? body.enabled : true,
      description: typeof body?.description === 'string' ? body.description.trim() : '',
      ...(typeof body?.lintCode === 'string' ? { lintCode: body.lintCode } : {}),
    }
    return save([...rules, next], { rule: next }, 201)
  })
}

export async function PATCH(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403 })
  }
  const parsed = await readBoundedJson(request)
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: parsed.status })
  }
  const body = parsed.data
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  if (!id) {
    return Response.json({ error: 'Rule id is required' }, { status: 400 })
  }
  if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim())) {
    return Response.json({ error: 'Rule title is required' }, { status: 400 })
  }
  if (body?.category !== undefined && !VALID_RULE_CATEGORIES.has(body.category as RuleCategory)) {
    return Response.json({ error: 'Invalid rule category' }, { status: 400 })
  }
  if (body?.severity !== undefined && !VALID_RULE_SEVERITIES.has(body.severity as RuleSeverity)) {
    return Response.json({ error: 'Invalid rule severity' }, { status: 400 })
  }
  if (
    body?.enforcement !== undefined &&
    !VALID_RULE_ENFORCEMENTS.has(body.enforcement as RuleEnforcement)
  ) {
    return Response.json({ error: 'Invalid rule enforcement' }, { status: 400 })
  }

  return withRulesLock(designDir(), async () => {
    const rules = current()
    if (rules instanceof Response) return rules
    const index = rules.findIndex((r) => r.id === id)
    if (index === -1) {
      return Response.json({ error: 'Rule not found' }, { status: 404 })
    }
    const before = rules[index]!
    const updatedRule: DesignRule = {
      ...before,
      ...(typeof body?.title === 'string' && body.title.trim() ? { title: body.title.trim() } : {}),
      ...(body?.category !== undefined ? { category: body.category as RuleCategory } : {}),
      ...(body?.severity !== undefined ? { severity: body.severity as RuleSeverity } : {}),
      ...(body?.enforcement !== undefined
        ? { enforcement: body.enforcement as RuleEnforcement }
        : {}),
      ...(typeof body?.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body?.description === 'string' ? { description: body.description.trim() } : {}),
    }
    const updated = [...rules]
    updated[index] = updatedRule
    return save(updated, { rule: updatedRule })
  })
}

export async function DELETE(request: Request): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403 })
  }
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')?.trim()
  if (!id) {
    return Response.json({ error: 'Rule id is required' }, { status: 400 })
  }
  return withRulesLock(designDir(), async () => {
    const rules = current()
    if (rules instanceof Response) return rules
    const index = rules.findIndex((r) => r.id === id)
    if (index === -1) return Response.json({ error: 'Rule not found' }, { status: 404 })
    return save(rules.toSpliced(index, 1), { rule: rules[index], index })
  })
}
