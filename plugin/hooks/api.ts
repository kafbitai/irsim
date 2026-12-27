import type { EngineInterface } from 'claude-code'

export type Engine = EngineInterface

export type PageSummary = { id: string; title: string; boardCount: number }
type PageBoard = {
  name: string
  title?: string
  width: number
  height: number
  closure?: string[]
  openComments?: number
  section?: string
  variantOf?: string
  variantLabel?: string
}
export type PageSection = { id: string; title: string; variantOf?: string }
export type Page = { id: string; title: string; sections?: PageSection[]; boards: PageBoard[] }
export type Comment = {
  id: string
  page: string
  board: string
  file: string
  line: number
  element: { path: string; text: string }
  body: string
  view?: { width: number; height: number }
  status: 'draft' | 'queued' | 'delivered' | 'resolved'
  /** Set on a prompt from the composer, which has no place on a board. */
  prompt?: unknown
  replies: { author: string; body: string }[]
}
export type CheckResult = {
  board: string
  ok: boolean
  ms: number
  errors: string[]
  warnings: string[]
  notes?: string[]
  screenshot?: string
}
export type LintProblem = {
  severity: 'error' | 'warning' | 'note'
  file: string
  path: string
  rule: string
  message: string
  fix?: string
}
export type LintReport = { ok: boolean; problems: LintProblem[] }
export type RulesReport = {
  exists: boolean
  rules: Array<{
    id: string
    title: string
    description: string
    severity: string
    enforcement: string
    enabled: boolean
    lintCode?: string
  }>
  checks: Record<string, { level: string; title: string; description: string; [option: string]: unknown }>
  exceptions: Array<{ check: string; board?: string; match?: string; reason?: string }>
  summary: string
  error?: string
}
type ClaimedReply = { at: string }
export type Claim = {
  count: number
  text?: string
  comments?: { id: string; newReplies?: ClaimedReply[] }[]
  approvals?: { id: string }[]
  variants?: { id: string }[]
  pages?: { id: string }[]
}
export type Release = {
  sessionId: string
  comments: string[]
  approvals: string[]
  variants: string[]
  pages: string[]
  replies: { comment: string; at: string }[]
}

const START_TIMEOUT_MS = 30_000
const START_STEP_MS = 500

export class CanvasError extends Error {}

export const listenKey = (sessionId: string): string => `listening:${sessionId}`
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()
export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const worktrees = new Map<string, { root: string; port: number }>()

async function forcedPort($: Engine): Promise<number> {
  for (const raw of [await $.env.get('IRSIM_PORT'), await $.env.get('DESIGN_PORT')]) {
    const value = Number(raw)
    if (Number.isInteger(value) && value >= 1) return value
  }
  return 0
}

async function worktreeOf($: Engine): Promise<{ root: string; port: number }> {
  const cwd = await $.session.cwd()
  const known = worktrees.get(cwd)
  if (known) return known
  const top = await $.process.run(['git', 'rev-parse', '--show-toplevel'], { cwd })
  const root = top.exitCode === 0 && top.stdout.trim() ? top.stdout.trim() : cwd
  let port = await forcedPort($)
  if (port === 0) {
    const resolved = await $.process.run(['irsim', 'port'], { cwd })
    port = Number(resolved.stdout.trim())
    if (resolved.exitCode !== 0 || !Number.isInteger(port))
      throw new CanvasError(`no irsim port for ${root}: ${oneLine(resolved.stderr)}`)
  }
  const found = { root, port }
  worktrees.set(cwd, found)
  return found
}

export async function baseUrl($: Engine): Promise<string> {
  return `http://localhost:${(await worktreeOf($)).port}`
}

export async function publicBaseUrl($: Engine): Promise<string> {
  const { port } = await worktreeOf($)
  return `http://${await publicHostOf($)}:${port}`
}

async function publicHostOf($: Engine): Promise<string> {
  const configured = ((await $.env.get('IRSIM_PUBLIC_HOST')) ?? '').trim()
  if (configured && configured.toLowerCase() !== 'auto') return configured
  try {
    const health = await api<{ publicHost?: unknown }>($, '/api/health')
    const served = typeof health?.publicHost === 'string' ? health.publicHost.trim() : ''
    if (served && served.toLowerCase() !== 'auto') return served
  } catch {}
  return 'localhost'
}

export async function api<T>(
  $: Engine,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const url = `${await baseUrl($)}${path}`
  let response
  try {
    response = await $.http.fetch(url, {
      method: init.method ?? 'GET',
      ...(init.body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) }),
    })
  } catch {
    throw new CanvasError('the irsim server is not running, run /irsim')
  }
  let data: unknown = null
  try {
    data = JSON.parse(response.text)
  } catch {
    data = null
  }
  if (!response.ok) {
    const reason = (data as { error?: unknown } | null)?.error
    throw new CanvasError(
      typeof reason === 'string'
        ? reason
        : `${init.method ?? 'GET'} ${path} answered ${response.status}`,
    )
  }
  return data as T
}

async function isUp($: Engine): Promise<boolean> {
  try {
    await api($, '/api/health')
    return true
  } catch {
    return false
  }
}

export async function ensureServer($: Engine): Promise<void> {
  if (await isUp($)) return
  worktrees.delete(await $.session.cwd())
  if (await isUp($)) return
  const { root } = await worktreeOf($)
  await $.process.run(
    [
      'sh',
      '-c',
      'mkdir -p "$1/.irsim" && IRSIM_AUTO_STARTED=1 nohup irsim serve --detach > "$1/.irsim/canvas.log" 2>&1 < /dev/null &',
      'sh',
      root,
    ],
    { cwd: await $.session.cwd() },
  )
  for (let waited = 0; waited < START_TIMEOUT_MS; waited += START_STEP_MS) {
    await $.clock.sleep(START_STEP_MS)
    if (await isUp($)) return
  }
  throw new CanvasError(
    `the irsim server did not answer within 30 s, see ${root}/.irsim/canvas.log`,
  )
}

export async function registerSession($: Engine, cwd: string, sessionId: string): Promise<void> {
  const parts = cwd.split('/').filter(Boolean)
  const label = `${parts[parts.length - 1] ?? cwd} ${sessionId.slice(0, 6)}`
  await api($, '/api/sessions', {
    method: 'POST',
    body: { id: sessionId, label, cwd, agent: 'claude-code' },
  })
}

export type DoctorCheck = {
  id: string
  group: 'config' | 'rules' | 'git' | 'runtime'
  title: string
  status: 'ok' | 'warn' | 'fail' | 'skip'
  detail: string
  fix?: string
}

export type DoctorReport = {
  ok: boolean
  root: string
  summary: { ok: number; warn: number; fail: number; skip: number }
  checks: DoctorCheck[]
  context: {
    root: string
    designDir: string | null
    boards: number
    repo: string | null
    branch: string | null
    commit: string | null
    detached: boolean
    dirty: number
    port: number | null
    running: boolean
    irsim: string
  }
}

const MARKS: Record<DoctorCheck['status'], string> = { ok: 'ok', warn: 'warn', fail: 'FAIL', skip: 'skip' }
const GROUPS: DoctorCheck['group'][] = ['config', 'rules', 'git', 'runtime']

/** One line per check with its fix, then the summary, for the agent to read. */
export function doctorLines(report: DoctorReport): string {
  const lines = [`irsim doctor: ${report.root}`]
  for (const group of GROUPS) {
    const members = report.checks.filter((one) => one.group === group)
    if (members.length === 0) continue
    lines.push(`${group}:`)
    for (const one of members) {
      lines.push(`  ${MARKS[one.status]} ${one.title} · ${one.detail}`)
      if (one.fix) lines.push(`    fix: ${one.fix}`)
    }
  }
  const { ok, warn, fail, skip } = report.summary
  const parts = [`${ok} ok`]
  if (warn > 0) parts.push(`${warn} warning${warn === 1 ? '' : 's'}`)
  if (fail > 0) parts.push(`${fail} failed`)
  if (skip > 0) parts.push(`${skip} skipped`)
  lines.push(parts.join(', '))
  return lines.join('\n')
}

/** One line per problem, then the count, or the pass line. */
export function lintLines(report: LintReport): string {
  const problems = report.problems ?? []
  if (problems.length === 0) return 'The design folder passes the lint.'
  const lines = problems.map((one) =>
    oneLine(
      `${one.severity} ${one.file} ${one.path} ${one.rule}: ${one.message}${one.fix ? ` (fix: ${one.fix})` : ''}`,
    ),
  )
  const errors = problems.filter((one) => one.severity === 'error').length
  const warnings = problems.filter((one) => one.severity === 'warning').length
  const notes = problems.filter((one) => one.severity === 'note').length
  const counts = [
    `${errors} ${errors === 1 ? 'error' : 'errors'}`,
    `${warnings} ${warnings === 1 ? 'warning' : 'warnings'}`,
    ...(notes > 0 ? [`${notes} ${notes === 1 ? 'note' : 'notes'}`] : []),
  ]
  lines.push(counts.join(', '))
  return lines.join('\n')
}

export const boardNameOf = (value: string): string => value.replace(/\.dc\.html$/, '').replace(/\.html$/, '')

const problemLine = (one: LintProblem): string =>
  oneLine(
    `${one.severity} ${one.file} ${one.path} ${one.rule}: ${one.message}${one.fix ? ` (fix: ${one.fix})` : ''}`,
  )

/** The lint errors, the warnings/notes of the checked boards and a count of the others, or `''` when there is nothing to print. */
export function checkLintLines(report: LintReport, checked: string[]): string {
  const names = new Set(checked)
  const shown: string[] = []
  let otherWarnings = 0
  let otherNotes = 0
  for (const one of report.problems ?? []) {
    if (one.severity === 'error') shown.push(problemLine(one))
    else if (names.has(boardNameOf(one.file.split('/').pop() ?? ''))) shown.push(problemLine(one))
    else if (one.severity === 'note') otherNotes += 1
    else otherWarnings += 1
  }
  if (otherWarnings > 0) shown.push(`${otherWarnings} other ${otherWarnings === 1 ? 'warning' : 'warnings'}, run design_canvas lint to list them`)
  if (otherNotes > 0) shown.push(`${otherNotes} other ${otherNotes === 1 ? 'note' : 'notes'}, run design_canvas lint to list them`)
  return shown.join('\n')
}

/** Formats the active design rules, checks and exceptions returned by `GET /api/rules`. */
export function rulesLines(report: RulesReport): string {
  const lines: string[] = []
  if (report.error) {
    lines.push(`Warning: design/rules.json could not be read (${report.error}); using defaults.`)
  } else if (!report.exists) {
    lines.push('No design/rules.json found; showing starter defaults.')
  }
  lines.push('Checks:')
  for (const [code, entry] of Object.entries(report.checks ?? {})) {
    const extra = Object.entries(entry)
      .filter(([key]) => !['level', 'title', 'description', 'ruleId', 'source'].includes(key))
      .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
      .join(', ')
    lines.push(`  ${code} [${entry.level}]${extra ? ` (${extra})` : ''}: ${entry.title}`)
  }
  const enabled = (report.rules ?? []).filter((rule) => rule.enabled)
  const disabled = (report.rules ?? []).filter((rule) => !rule.enabled)
  if (enabled.length > 0) {
    lines.push('Rules:')
    for (const rule of enabled) {
      const level = (rule.lintCode && report.checks?.[rule.lintCode]?.level) || rule.severity
      const kind = rule.lintCode ? `check: ${rule.lintCode}` : 'agent-only'
      lines.push(`  ${rule.id} [${level}] (${kind}): ${rule.description || rule.title}`)
    }
  }
  if (disabled.length > 0) {
    lines.push(`Disabled rules: ${disabled.map((rule) => rule.id).join(', ')}`)
  }
  if ((report.exceptions ?? []).length > 0) {
    lines.push('Exceptions:')
    for (const ex of report.exceptions) {
      const scope = [ex.board ? `on ${ex.board}` : '', ex.match ? `matching "${ex.match}"` : '']
        .filter(Boolean)
        .join(' ')
      const reason = typeof ex.reason === 'string' && ex.reason.trim() ? ` — ${ex.reason.trim()}` : ' — (missing reason)'
      lines.push(`  ${ex.check}${scope ? ` ${scope}` : ''}${reason}`)
    }
  }
  if (report.summary) lines.push(report.summary)
  return lines.join('\n')
}

export async function runDoctor($: Engine): Promise<DoctorReport> {
  const root = await worktreeOf($)
  const result = await $.process.run(['irsim', 'doctor', '--json'], { cwd: root.root })
  if (result.exitCode !== 0 && !result.stdout.trim())
    throw new CanvasError(`irsim doctor failed: ${oneLine(result.stderr)}`)
  try {
    return JSON.parse(result.stdout) as DoctorReport
  } catch {
    throw new CanvasError(`irsim doctor printed no JSON: ${oneLine(result.stderr || result.stdout)}`)
  }
}

export async function openUrl($: Engine, url: string): Promise<void> {
  await $.process.run([
    'sh',
    '-c',
    'case "$(uname -s)" in Darwin) o=open;; *) o=xdg-open;; esac; nohup "$o" "$1" > /dev/null 2>&1 < /dev/null &',
    'sh',
    url,
  ])
}
