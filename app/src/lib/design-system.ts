import { lookup } from 'node:dns/promises'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { request as httpsRequest, type RequestOptions } from 'node:https'
import { isIP } from 'node:net'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { listBoards } from './board-file.mjs'
import { readCanvasPages } from './canvas-pages'
import { designDir, projectRoot } from './design-dir'
import { layoutPage } from './layout-engine.mjs'
import { lintDesign } from './lint-design.mjs'

export type RuleCategory = 'Components' | 'Tokens' | 'Layout' | 'Visual identity'
export type RuleSeverity = 'error' | 'warning' | 'guidance'
export type RuleEnforcement = 'auto-lint' | 'agent-lint' | 'agent-only'

export const VALID_RULE_CATEGORIES = new Set<RuleCategory>([
  'Components',
  'Tokens',
  'Layout',
  'Visual identity',
])
export const VALID_RULE_SEVERITIES = new Set<RuleSeverity>(['error', 'warning', 'guidance'])
export const VALID_RULE_ENFORCEMENTS = new Set<RuleEnforcement>([
  'auto-lint',
  'agent-lint',
  'agent-only',
])

export interface DesignRule {
  id: string
  title: string
  category: RuleCategory
  severity: RuleSeverity
  enforcement: RuleEnforcement
  enabled: boolean
  description: string
  lintCode?: string
}

export interface DesignRuleStatus {
  ruleId: string
  status: 'passing' | 'warning' | 'error' | 'agent-only'
  count: number
}

export interface ComponentEntry {
  name: string
  title: string
  file: string
  pageId: string
  sectionId?: string
  category: string
  props: string[]
  usedBy: string[]
  width: number
  height: number
}

export interface ComponentsOverview {
  components: ComponentEntry[]
  totalImports: number
  unusedCount: number
  pageCount: number
}

export interface DuplicateCandidate {
  id: string
  tag: string
  snippet: string
  boards: string[]
  count: number
}

export interface DuplicateAuditResult {
  candidates: DuplicateCandidate[]
  scannedBoards: number
}

export interface InstalledSkill {
  name: string
  source: 'Built-in' | 'Curated' | 'Imported'
  description: string
  path: string
  removable: boolean
}

export interface CuratedSkill {
  id: string
  title: string
  repo: string
  description: string
  installed: boolean
}

export const DEFAULT_DESIGN_RULES: DesignRule[] = [
  {
    id: 'reuse-repeated-elements',
    title: 'Reuse repeated UI elements as components',
    category: 'Components',
    severity: 'warning',
    enforcement: 'agent-only',
    enabled: true,
    description:
      'Extract UI elements repeated across 2 or more boards into a component board in the design system and import it instead of duplicating markup.',
  },
  {
    id: 'use-design-tokens-only',
    title: 'Use design tokens only',
    category: 'Tokens',
    severity: 'error',
    enforcement: 'agent-only',
    enabled: true,
    description:
      'Boards must reference var(--token) from the project token sheet rather than hard-coded hex colors or arbitrary radii.',
  },
  {
    id: 'support-light-dark-themes',
    title: 'Support light and dark themes',
    category: 'Tokens',
    severity: 'error',
    enforcement: 'agent-only',
    enabled: true,
    description:
      'Every board exposes a theme prop (light or dark) and passes theme="{{theme}}" to imported components.',
  },
  {
    id: 'no-decorative-slop',
    title: 'No decorative slop or ungrounded gradients',
    category: 'Visual identity',
    severity: 'guidance',
    enforcement: 'agent-only',
    enabled: true,
    description:
      'Keep surfaces calm, use consistent 1px borders and restrained elevation, and avoid generic rainbow gradients.',
  },
  {
    id: 'keep-within-preview-bounds',
    title: 'Keep frame content within preview bounds',
    category: 'Layout',
    severity: 'warning',
    enforcement: 'agent-only',
    enabled: false,
    description:
      'Rendered board content should fit its $preview dimensions without horizontal or vertical clipping.',
  },
]

const CURATED_SKILL_CATALOG: Array<Omit<CuratedSkill, 'installed'> & { content: string }> = [
  {
    id: 'anti-slop-ui',
    title: 'Anti-Slop UI Craft',
    repo: 'kafbit/irsim-skills/anti-slop-ui',
    description:
      'Eliminate generic AI-looking UI patterns with crisp hierarchy, typography, and surface discipline.',
    content: `---
name: anti-slop-ui
description: Visual identity craft, spacing discipline, and restraint guidelines for generated UI boards.
---

# Anti-Slop UI Craft

- Prefer calm, high-contrast surfaces using project design tokens (\`var(--surface)\`, \`var(--card)\`, \`var(--border)\`).
- Avoid ungrounded rainbow gradients, neon glows, and decorative glassmorphism.
- Use a strict spacing scale (4/8/12/16/24/32 px) and clear typographic hierarchy.
- Keep copy concise and functional; never add filler marketing paragraphs inside product screens.
`,
  },
  {
    id: 'a11y-wcag-aa',
    title: 'Accessibility (WCAG AA)',
    repo: 'kafbit/irsim-skills/a11y-wcag-aa',
    description:
      'Contrast ratios, focus rings, semantic landmarks, and keyboard-first interactive states.',
    content: `---
name: a11y-wcag-aa
description: Accessibility guidelines for irsim boards and UI components targeting WCAG 2.1 AA.
---

# Accessibility (WCAG AA)

- Maintain at least 4.5:1 contrast for normal text and 3:1 for large text and UI controls.
- Use semantic HTML landmarks (\`<main>\`, \`<nav>\`, \`<aside>\`, \`<button>\`, \`role="dialog"\`).
- Ensure every interactive element has a visible focus indicator (\`outline: 2px solid var(--ring)\`).
- Never rely on color alone to communicate status; pair color with text or an icon.
`,
  },
  {
    id: 'component-library',
    title: 'Component Library Patterns',
    repo: 'kafbit/irsim-skills/component-library',
    description:
      'Guidelines for designing composable, prop-driven component boards and avoiding duplication.',
    content: `---
name: component-library
description: Patterns for building reusable component boards in the design system and importing them across screens.
---

# Component Library Patterns

- Extract any UI element used on 2 or more screens (pills, badges, nav bars, dialogs, cards) into a dedicated component board in the \`design-system\` or \`components\` section/page.
- Import components with \`<import name="ComponentName" theme="{{theme}}" ...></import>\` instead of copy-pasting markup.
- Expose clean, minimal props via \`data-props\` and always forward \`theme="{{theme}}"\`.
`,
  },
  {
    id: 'responsive-layout',
    title: 'Responsive Breakpoints',
    repo: 'kafbit/irsim-skills/responsive-layout',
    description:
      'Desktop, tablet, and mobile layout rules with clean state boards for each viewport.',
    content: `---
name: responsive-layout
description: Responsive layout conventions and multi-viewport state boards for irsim designs.
---

# Responsive Breakpoints

- Design primary screens for desktop (1120–1440 px) and add dedicated state boards for tablet (768 px) and mobile (390 px) when layout changes.
- Avoid horizontal overflow; verify with \`design_canvas {action: "check"}\` that no content is clipped.
- Stack toolbars and filter rows cleanly on narrow viewports.
`,
  },
]

const IMPORT_TAG_RE = /<(?:dc-)?import\b[^>]*\bname=["']([A-Za-z][A-Za-z0-9]*)["']/g
const DATA_PROPS_RE = /data-props='([^']*)'/
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g

export const computeUsedByMap = (dir: string = designDir()): Map<string, string[]> => {
  const usedBy = new Map<string, string[]>()
  if (!existsSync(dir)) return usedBy
  for (const { name: boardName, file } of listBoards(dir)) {
    let text = ''
    try {
      text = readFileSync(join(dir, file), 'utf8').replace(HTML_COMMENT_RE, '')
    } catch {
      continue
    }
    const seen = new Set<string>()
    IMPORT_TAG_RE.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = IMPORT_TAG_RE.exec(text)) !== null) {
      const target = match[1]
      if (!target || target === boardName || seen.has(target)) continue
      seen.add(target)
      const list = usedBy.get(target) ?? []
      list.push(boardName)
      usedBy.set(target, list)
    }
  }
  return usedBy
}

const extractBoardProps = (filePath: string): string[] => {
  try {
    const text = readFileSync(filePath, 'utf8')
    const match = DATA_PROPS_RE.exec(text)
    if (!match?.[1]) return []
    const parsed = JSON.parse(match[1]) as Record<string, unknown>
    return Object.keys(parsed).filter((k) => !k.startsWith('$'))
  } catch {
    return []
  }
}

const isComponentContainer = (id?: string, title?: string): boolean => {
  const v = `${id ?? ''} ${title ?? ''}`.toLowerCase()
  return /\b(design[- ]?system|components?)\b/.test(v)
}

export const listDesignSystemComponents = async (
  dir: string = designDir(),
): Promise<ComponentsOverview> => {
  const pages = await readCanvasPages()
  const usedByMap = computeUsedByMap(dir)
  const components: ComponentEntry[] = []
  const listed = new Set<string>()

  for (const page of pages) {
    const pageIsComponentLib = isComponentContainer(page.id, page.title)
    const sectionById = new Map((page.sections ?? []).map((s) => [s.id, s]))

    const sectionIsComponentLib = (sectionId?: string): boolean => {
      let cur = sectionId
      const visited = new Set<string>()
      while (cur && !visited.has(cur)) {
        visited.add(cur)
        const sec = sectionById.get(cur)
        if (!sec) break
        if (isComponentContainer(sec.id, sec.title)) return true
        cur = sec.parent
      }
      return false
    }

    for (const board of page.boards) {
      if (!pageIsComponentLib && !sectionIsComponentLib(board.section)) continue
      const source = board.board || board.name
      if (listed.has(source)) continue
      listed.add(source)
      const htmlPath = join(dir, `${source}.html`)
      const legacyPath = join(dir, `${source}.dc.html`)
      const file = existsSync(htmlPath)
        ? `${source}.html`
        : existsSync(legacyPath)
          ? `${source}.dc.html`
          : `${source}.html`
      const sec = board.section ? sectionById.get(board.section) : undefined
      const usedBy = (usedByMap.get(source) ?? []).sort()
      components.push({
        name: source,
        title: board.title || source,
        file,
        pageId: page.id,
        ...(board.section ? { sectionId: board.section } : {}),
        category: sec?.title ?? (pageIsComponentLib ? page.title : 'Components'),
        props: extractBoardProps(join(dir, file)),
        usedBy,
        width: board.width,
        height: board.height,
      })
    }
  }

  const totalImports = components.reduce((sum, c) => sum + c.usedBy.length, 0)
  const unusedCount = components.filter((c) => c.usedBy.length === 0).length
  return {
    components,
    totalImports,
    unusedCount,
    pageCount: pages.length,
  }
}

export const rulesFilePath = (dir: string = designDir()): string => join(dir, 'rules.json')

export const readDesignRules = (dir: string = designDir()): DesignRule[] => {
  const file = rulesFilePath(dir)
  if (!existsSync(file)) return DEFAULT_DESIGN_RULES.map((r) => ({ ...r }))
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error('Malformed design/rules.json: invalid JSON')
  }
  const list = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' &&
        parsed !== null &&
        Array.isArray((parsed as { rules?: unknown }).rules)
      ? (parsed as { rules: unknown[] }).rules
      : null
  if (!list) {
    throw new Error('Malformed design/rules.json: expected a rules array')
  }
  const seenIds = new Set<string>()
  const validated: DesignRule[] = []
  for (const item of list) {
    if (typeof item !== 'object' || item === null) {
      throw new Error('Malformed design/rules.json: invalid rule entry')
    }
    const r = item as Record<string, unknown>
    if (
      typeof r.id !== 'string' ||
      !r.id.trim() ||
      seenIds.has(r.id) ||
      typeof r.title !== 'string' ||
      !r.title.trim() ||
      typeof r.description !== 'string' ||
      typeof r.enabled !== 'boolean' ||
      !VALID_RULE_CATEGORIES.has(r.category as RuleCategory) ||
      !VALID_RULE_SEVERITIES.has(r.severity as RuleSeverity) ||
      !VALID_RULE_ENFORCEMENTS.has(r.enforcement as RuleEnforcement) ||
      (r.lintCode !== undefined && typeof r.lintCode !== 'string')
    ) {
      throw new Error('Malformed design/rules.json: invalid rule entry')
    }
    seenIds.add(r.id)
    validated.push(item as DesignRule)
  }
  return validated
}

export const writeDesignRules = (rules: DesignRule[], dir: string = designDir()): void => {
  mkdirSync(dir, { recursive: true })
  const target = rulesFilePath(dir)
  const tmp = join(dir, `.rules.json.${process.pid}.${Date.now()}.tmp`)
  writeFileSync(tmp, `${JSON.stringify({ version: 1, rules }, null, 2)}\n`, 'utf8')
  renameSync(tmp, target)
}

export const slugifyId = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || `rule-${Date.now()}`

export const checkDesignRules = (dir: string = designDir()): DesignRuleStatus[] => {
  const rules = readDesignRules(dir)
  const { problems } = lintDesign(dir)
  return rules.map((rule) => {
    if (!rule.lintCode || rule.enforcement === 'agent-only') {
      return { ruleId: rule.id, status: 'agent-only', count: 0 }
    }
    if (!rule.enabled) {
      return { ruleId: rule.id, status: 'passing', count: 0 }
    }
    const matching = problems.filter((f) => f.rule === rule.lintCode)
    if (matching.length === 0) {
      return { ruleId: rule.id, status: 'passing', count: 0 }
    }
    const hasError = matching.some((f) => f.severity === 'error')
    return {
      ruleId: rule.id,
      status: hasError ? 'error' : 'warning',
      count: matching.length,
    }
  })
}

const VALID_SKILL_NAME = /^[a-z0-9][a-z0-9-_]{0,63}$/
const MAX_SKILL_BYTES = 256 * 1024
const FETCH_TIMEOUT_MS = 10_000
const MAX_REDIRECTS = 3

export const skillsDir = (root: string = projectRoot()): string => join(root, '.agents', 'skills')

const parseSkillFrontmatter = (
  content: string,
): { name?: string | undefined; description?: string | undefined } => {
  const match = /^---\s*\n([\s\S]*?)\n---/.exec(content)
  if (!match?.[1]) return {}
  const nameMatch = /^name:\s*(.+)$/m.exec(match[1])
  const descMatch = /^description:\s*(.+)$/m.exec(match[1])
  return {
    name: nameMatch?.[1]?.trim().replace(/^["']|["']$/g, ''),
    description: descMatch?.[1]?.trim().replace(/^["']|["']$/g, ''),
  }
}

/** Resolve realpath of `target`, or its nearest existing ancestor joined with the remaining tail. */
const resolveRealPath = (target: string): string => {
  const abs = resolve(target)
  if (existsSync(abs)) return realpathSync(abs)
  const parts: string[] = []
  let cur = abs
  while (!existsSync(cur)) {
    const parent = dirname(cur)
    if (parent === cur) return abs
    parts.unshift(basename(cur))
    cur = parent
  }
  return join(realpathSync(cur), ...parts)
}

export const isInsideRoot = (candidate: string, root: string, allowSelf = false): boolean => {
  const realRoot = resolveRealPath(root)
  const realCandidate = resolveRealPath(candidate)
  const rel = relative(realRoot, realCandidate)
  if (rel === '') return allowSelf
  return !rel.startsWith('..') && !isAbsolute(rel)
}

export const isPrivateIp = (ip: string): boolean => {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, '')
  const v4Mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalized)
  if (v4Mapped?.[1]) return isPrivateIp(v4Mapped[1])

  const family = isIP(normalized)
  if (family === 4) {
    const parts = normalized.split('.').map(Number)
    const [a, b] = parts
    if (a === undefined || b === undefined) return true
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 100 && b >= 64 && b <= 127) return true // CGNAT 100.64.0.0/10
    if (a === 169 && b === 254) return true // Link-local
    if (a === 172 && b >= 16 && b <= 31) return true // RFC1918
    if (a === 192 && b === 168) return true // RFC1918
    if (a >= 224) return true // Multicast & reserved
    return false
  }
  if (family === 6) {
    if (normalized === '::' || normalized === '::1') return true
    if (/^(fc|fd)[0-9a-f]{2}:/.test(normalized) || /^(fc|fd)[0-9a-f]{2}$/.test(normalized)) {
      return true // ULA fc00::/7
    }
    if (/^fe[89ab][0-9a-f]:/.test(normalized)) return true // Link-local fe80::/10
    if (/^ff[0-9a-f]{2}:/.test(normalized)) return true // Multicast ff00::/8
    return false
  }
  return true
}

const isPrivateHost = (hostname: string): boolean => {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true
  if (isIP(h)) return isPrivateIp(h)
  return false
}

const BUILTIN_SKILLS = new Set(['irsim-design', 'irsim-workflow'])

type LookupFn = (host: string) => Promise<Array<{ address: string; family: number }>>

const defaultLookup: LookupFn = async (host) => lookup(host, { all: true })

const validatePublicUrl = async (
  rawUrl: string,
  lookupImpl: LookupFn = defaultLookup,
): Promise<{ parsed: URL; address: string; family: number }> => {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('Invalid URL')
  }
  if (parsed.protocol !== 'https:') throw new Error('URL must start with https://')
  if (isPrivateHost(parsed.hostname)) throw new Error('Private or local URLs are not allowed')
  const ipFamily = isIP(parsed.hostname.replace(/^\[|\]$/g, ''))
  if (ipFamily) {
    const clean = parsed.hostname.replace(/^\[|\]$/g, '')
    if (isPrivateIp(clean)) throw new Error('Private or local IP addresses are not allowed')
    return { parsed, address: clean, family: ipFamily }
  }
  const records = await lookupImpl(parsed.hostname).catch(() => [])
  if (records.length === 0) throw new Error('Could not resolve skill host')
  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error('Private or local IP addresses are not allowed')
    }
  }
  return { parsed, address: records[0]!.address, family: records[0]!.family }
}

export const createPinnedLookup =
  (address: string, family: number) =>
  (
    _host: string,
    opts: unknown,
    cb: (err: NodeJS.ErrnoException | null, addr: unknown, fam?: number) => void,
  ): void => {
    if (opts && typeof opts === 'object' && (opts as { all?: boolean }).all) {
      cb(null, [{ address, family }])
    } else {
      cb(null, address, family)
    }
  }

const fetchPinnedHttps = (
  parsed: URL,
  address: string,
  family: number,
  maxBytes: number,
  timeoutMs: number,
): Promise<{ status: number; location: string | null; body: string }> =>
  new Promise((resolvePromise, rejectPromise) => {
    const req = httpsRequest(
      {
        hostname: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        servername: parsed.hostname,
        lookup: createPinnedLookup(address, family) as RequestOptions['lookup'],
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0
        const locHeader = res.headers.location
        const location = Array.isArray(locHeader) ? (locHeader[0] ?? null) : (locHeader ?? null)
        if (status >= 300 && status < 400) {
          res.resume()
          resolvePromise({ status, location, body: '' })
          return
        }
        const contentLength = Number(res.headers['content-length'] || '0')
        if (contentLength > maxBytes) {
          res.destroy()
          rejectPromise(
            new Error(`Skill file exceeds maximum size (${Math.round(maxBytes / 1024)} KB)`),
          )
          return
        }
        const chunks: Buffer[] = []
        let total = 0
        res.on('data', (chunk: Buffer) => {
          total += chunk.byteLength
          if (total > maxBytes) {
            res.destroy()
            rejectPromise(
              new Error(`Skill file exceeds maximum size (${Math.round(maxBytes / 1024)} KB)`),
            )
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => {
          resolvePromise({ status, location, body: Buffer.concat(chunks).toString('utf8') })
        })
        res.on('error', rejectPromise)
      },
    )
    req.on('timeout', () => {
      req.destroy(new Error('Timed out while fetching skill'))
    })
    req.on('error', rejectPromise)
    req.end()
  })

export const fetchSafeSkillText = async (
  rawUrl: string,
  fetchImpl?: typeof fetch,
  lookupImpl: LookupFn = defaultLookup,
): Promise<string> => {
  let currentUrl = rawUrl
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const { parsed, address, family } = await validatePublicUrl(currentUrl, lookupImpl)
    if (fetchImpl) {
      const res = await fetchImpl(parsed.toString(), {
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        if (!location || hop === MAX_REDIRECTS) {
          throw new Error('Too many redirects while fetching skill')
        }
        currentUrl = new URL(location, parsed).toString()
        continue
      }
      if (!res.ok) throw new Error(`Failed to fetch skill (${res.status})`)
      return readBoundedText(res, MAX_SKILL_BYTES)
    }

    const res = await fetchPinnedHttps(parsed, address, family, MAX_SKILL_BYTES, FETCH_TIMEOUT_MS)
    if (res.status >= 300 && res.status < 400) {
      if (!res.location || hop === MAX_REDIRECTS) {
        throw new Error('Too many redirects while fetching skill')
      }
      currentUrl = new URL(res.location, parsed).toString()
      continue
    }
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Failed to fetch skill (${res.status})`)
    }
    return res.body
  }
  throw new Error('Too many redirects while fetching skill')
}

const readBoundedText = async (res: Response, maxBytes: number): Promise<string> => {
  const contentLength = Number(res.headers.get('content-length') || '0')
  if (contentLength > maxBytes) {
    throw new Error(`Skill file exceeds maximum size (${Math.round(maxBytes / 1024)} KB)`)
  }
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new Error(`Skill file exceeds maximum size (${Math.round(maxBytes / 1024)} KB)`)
    }
    chunks.push(value)
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}

export const listDesignSkills = (
  root: string = projectRoot(),
): { installed: InstalledSkill[]; curated: CuratedSkill[] } => {
  const installed: InstalledSkill[] = [
    {
      name: 'irsim-design',
      source: 'Built-in',
      description: 'Board file format, component imports, tokens, and canvas.json layout rules.',
      path: 'plugin/skills/irsim-design/SKILL.md',
      removable: false,
    },
    {
      name: 'irsim-workflow',
      source: 'Built-in',
      description: 'Design-first workflow: update boards, check screenshots, confirm, then implement.',
      path: 'plugin/skills/irsim-workflow/SKILL.md',
      removable: false,
    },
  ]

  const installedNames = new Set<string>(installed.map((s) => s.name))
  const dir = skillsDir(root)
  if (existsSync(dir)) {
    for (const entry of readdirSync(dir)) {
      if (!VALID_SKILL_NAME.test(entry) || installedNames.has(entry)) continue
      const skillFile = join(dir, entry, 'SKILL.md')
      if (!existsSync(skillFile)) continue
      let description = 'Project design skill'
      let source: 'Curated' | 'Imported' = 'Imported'
      try {
        const meta = parseSkillFrontmatter(readFileSync(skillFile, 'utf8'))
        if (meta.description) description = meta.description
      } catch {
        // ignore
      }
      try {
        const metaFile = join(dir, entry, '.meta.json')
        if (existsSync(metaFile)) {
          const parsedMeta = JSON.parse(readFileSync(metaFile, 'utf8')) as { source?: unknown }
          if (parsedMeta.source === 'Curated') source = 'Curated'
        }
      } catch {
        // ignore
      }
      installedNames.add(entry)
      installed.push({
        name: entry,
        source,
        description,
        path: `.agents/skills/${entry}/SKILL.md`,
        removable: true,
      })
    }
  }

  const curated: CuratedSkill[] = CURATED_SKILL_CATALOG.map((s) => ({
    id: s.id,
    title: s.title,
    repo: s.repo,
    description: s.description,
    installed: installedNames.has(s.id),
  }))

  return { installed, curated }
}

const lstatIfPresent = (target: string) => {
  try {
    return lstatSync(target)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
    throw err
  }
}

const assertNoSymlink = (target: string, stopAt: string): void => {
  const stop = resolve(stopAt)
  let cur = resolve(target)
  for (;;) {
    const st = lstatIfPresent(cur)
    if (st?.isSymbolicLink()) {
      throw new Error('Symlinks are not allowed in skill paths')
    }
    if (cur === stop) break
    const parent = dirname(cur)
    if (parent === cur) break
    cur = parent
  }
}

const ensureSafeSkillDir = (name: string, root: string): string => {
  if (!VALID_SKILL_NAME.test(name)) throw new Error('Invalid skill name')
  if (BUILTIN_SKILLS.has(name)) throw new Error('Cannot modify built-in skill')
  const base = skillsDir(root)
  assertNoSymlink(base, root)
  if (!isInsideRoot(base, root, false)) {
    throw new Error('Skills directory escapes project root')
  }
  const targetDir = join(base, name)
  assertNoSymlink(targetDir, base)
  if (!isInsideRoot(targetDir, base, false)) {
    throw new Error('Skill target escapes skills directory')
  }
  return targetDir
}

const writeSkillFiles = (targetDir: string, content: string, source: 'Curated' | 'Imported'): void => {
  const skillFile = join(targetDir, 'SKILL.md')
  const metaFile = join(targetDir, '.meta.json')
  const skillStat = lstatIfPresent(skillFile)
  if (skillStat) {
    if (skillStat.isSymbolicLink()) throw new Error('Symlinks are not allowed in skill paths')
    throw new Error(`Skill "${basename(targetDir)}" already exists`)
  }
  const metaStat = lstatIfPresent(metaFile)
  if (metaStat) {
    if (metaStat.isSymbolicLink()) throw new Error('Symlinks are not allowed in skill paths')
    throw new Error(`Skill "${basename(targetDir)}" metadata already exists`)
  }
  const dirExisted = lstatIfPresent(targetDir) !== null
  mkdirSync(targetDir, { recursive: true })
  assertNoSymlink(skillFile, targetDir)
  assertNoSymlink(metaFile, targetDir)
  let wroteSkill = false
  let wroteMeta = false
  try {
    writeFileSync(skillFile, `${content.trim()}\n`, { encoding: 'utf8', flag: 'wx' })
    wroteSkill = true
    writeFileSync(metaFile, `${JSON.stringify({ source }, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
    })
    wroteMeta = true
  } catch (err) {
    if (wroteMeta) {
      try {
        unlinkSync(metaFile)
      } catch {
        // ignore
      }
    }
    if (wroteSkill) {
      try {
        unlinkSync(skillFile)
      } catch {
        // ignore
      }
    }
    if (!dirExisted) {
      try {
        rmdirSync(targetDir)
      } catch {
        // ignore
      }
    }
    throw err
  }
}

export const installCuratedSkill = (id: string, root: string = projectRoot()): InstalledSkill => {
  const item = CURATED_SKILL_CATALOG.find((s) => s.id === id)
  if (!item) throw new Error(`Unknown curated skill: ${id}`)
  const targetDir = ensureSafeSkillDir(item.id, root)
  writeSkillFiles(targetDir, item.content, 'Curated')
  return {
    name: item.id,
    source: 'Curated',
    description: item.description,
    path: `.agents/skills/${item.id}/SKILL.md`,
    removable: true,
  }
}

const toRawSkillUrl = (input: string): string => {
  const trimmed = input.trim()
  const ghTree = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/tree\/([^/]+)\/(.+?)\/?$/.exec(trimmed)
  if (ghTree) {
    return `https://raw.githubusercontent.com/${ghTree[1]}/${ghTree[2]}/${ghTree[3]}/${ghTree[4]}/SKILL.md`
  }
  const ghBlob = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/.exec(trimmed)
  if (ghBlob) {
    return `https://raw.githubusercontent.com/${ghBlob[1]}/${ghBlob[2]}/${ghBlob[3]}/${ghBlob[4]}`
  }
  return trimmed
}

export const importDesignSkill = async (
  input: { mode: 'url' | 'local' | 'paste'; value: string; name?: string | undefined },
  root: string = projectRoot(),
): Promise<InstalledSkill> => {
  let content = ''
  let inferredName = input.name?.trim() || ''

  if (input.mode === 'paste') {
    content = input.value.trim()
    if (!content) throw new Error('SKILL.md content is required')
  } else if (input.mode === 'local') {
    const resolved = resolve(root, input.value.trim())
    if (!existsSync(resolved)) throw new Error('Local path not found')
    const stat = statSync(resolved)
    if (!isInsideRoot(resolved, root, stat.isDirectory())) {
      throw new Error('Local path must stay inside project root')
    }
    const file = stat.isDirectory() ? join(resolved, 'SKILL.md') : resolved
    if (!existsSync(file)) throw new Error('SKILL.md not found at local path')
    if (!isInsideRoot(file, root, false)) {
      throw new Error('Skill file must stay inside project root')
    }
    content = readFileSync(file, 'utf8')
    if (!inferredName) {
      inferredName = stat.isDirectory() ? basename(resolved) : basename(resolved, '.md')
    }
  } else if (input.mode === 'url') {
    const rawUrl = toRawSkillUrl(input.value)
    content = await fetchSafeSkillText(rawUrl)
    if (!inferredName) {
      const parts = rawUrl.replace(/\/SKILL\.md$/i, '').split('/').filter(Boolean)
      inferredName = parts[parts.length - 1] ?? ''
    }
  }

  const meta = parseSkillFrontmatter(content)
  const slug = slugifyId(meta.name || inferredName || 'custom-skill')
  const targetDir = ensureSafeSkillDir(slug, root)
  writeSkillFiles(targetDir, content, 'Imported')

  return {
    name: slug,
    source: 'Imported',
    description: meta.description || 'Imported design skill',
    path: `.agents/skills/${slug}/SKILL.md`,
    removable: true,
  }
}

export const removeDesignSkill = (name: string, root: string = projectRoot()): void => {
  if (!VALID_SKILL_NAME.test(name)) throw new Error('Invalid skill name')
  if (BUILTIN_SKILLS.has(name)) {
    throw new Error('Cannot remove built-in skill')
  }
  const targetDir = ensureSafeSkillDir(name, root)
  if (!existsSync(targetDir)) return
  const st = lstatSync(targetDir)
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error('Refusing to remove non-directory skill target')
  }
  for (const managed of ['SKILL.md', '.meta.json']) {
    const file = join(targetDir, managed)
    if (existsSync(file) && !lstatSync(file).isSymbolicLink()) {
      unlinkSync(file)
    }
  }
  if (readdirSync(targetDir).length === 0) {
    rmdirSync(targetDir)
  }
}

const VALID_BOARD_NAME = /^[A-Za-z][A-Za-z0-9]{1,63}$/

const componentTemplate = (name: string, title: string): string => `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<title>${title.replace(/[<>&]/g, '')}</title>
<script src="./support.js"></script>
</head>
<body>
<board>
<helmet>
<style>
body{margin:0}
.cv-root{--background:#ffffff;--foreground:#14161a;--card:#ffffff;--muted:#efefeb;--muted-foreground:#5a606b;--border:#e4e4e0;--surface:#fafaf8}
.cv-root.dark{--background:#111214;--foreground:#ecece8;--card:#1a1b1e;--muted:#26272b;--muted-foreground:#a3a7ae;--border:#2d2e33;--surface:#121315}
</style>
</helmet>
<div dir="ltr" lang="en" class="cv-root {{themeClass}}" style="display:flex;align-items:center;justify-content:center;width:100%;min-height:100vh;background:var(--surface);font-family:system-ui,sans-serif;color:var(--foreground);font-size:14px;">
  <div style="padding:10px 14px;border:1px solid var(--border);border-radius:10px;background:var(--card);font-weight:500;">${title.replace(/[<>&]/g, '')}</div>
</div>
</board>
<script type="text/x-board" data-props='{"theme":{"editor":"enum","default":"light","options":["light","dark"]},"$preview":{"width":320,"height":180}}'>
class Component extends BoardLogic {
  renderVals() {
    return {
      theme: this.props.theme || 'light',
      themeClass: this.props.theme === 'dark' ? 'dark' : '',
    }
  }
}
</script>
</body>
</html>
`

export const readBoundedJson = async (
  request: Request,
  maxBytes: number = MAX_SKILL_BYTES,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> => {
  const contentType = request.headers.get('content-type') || ''
  if (!contentType.toLowerCase().includes('application/json')) {
    return { ok: false, status: 415, error: 'Content-Type must be application/json' }
  }
  const contentLength = Number(request.headers.get('content-length') || '0')
  if (contentLength > maxBytes) {
    return { ok: false, status: 413, error: 'Request payload too large' }
  }
  let raw = ''
  if (request.body) {
    const reader = request.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel()
        return { ok: false, status: 413, error: 'Request payload too large' }
      }
      chunks.push(value)
    }
    const merged = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    raw = new TextDecoder().decode(merged)
  } else {
    raw = await request.text().catch(() => '')
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
      return { ok: false, status: 413, error: 'Request payload too large' }
    }
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'Invalid JSON body' }
    }
    return { ok: true, data: parsed as Record<string, unknown> }
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON body' }
  }
}

export const createComponentBoard = (
  input: { name: string; title?: string | undefined },
  dir: string = designDir(),
  persistCanvas?: (canvasPath: string, serialized: string) => void,
): { name: string; title: string; file: string; pageId: string } => {
  const name = input.name.trim()
  if (!VALID_BOARD_NAME.test(name)) {
    throw new Error('Component name must start with a letter and use letters and digits only')
  }
  const title = (input.title?.trim() || name).slice(0, 120)
  mkdirSync(dir, { recursive: true })
  const file = `${name}.html`
  const filePath = join(dir, file)
  if (!isInsideRoot(filePath, dir, false)) {
    throw new Error('Component path escapes design directory')
  }
  if (existsSync(filePath) || existsSync(join(dir, `${name}.dc.html`))) {
    throw new Error(`Board ${name} already exists`)
  }

  // Validate and prepare canvas.json BEFORE writing the board HTML
  const canvasPath = join(dir, 'canvas.json')
  type CanvasShape = {
    version: number
    pages: Array<{
      id: string
      title: string
      icon?: string
      sections?: Array<{ id: string; title: string; color?: string }>
      boards: Array<{
        name: string
        title?: string
        x?: number
        y?: number
        width?: number
        height?: number
        section?: string
      }>
    }>
    overrides: { colors: Record<string, unknown>; radius: Record<string, unknown>; type: Record<string, unknown> }
    bindings: Record<string, unknown>
  }

  let raw: CanvasShape
  if (existsSync(canvasPath)) {
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(canvasPath, 'utf8'))
    } catch {
      throw new Error('Malformed design/canvas.json: invalid JSON')
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as CanvasShape).pages)) {
      throw new Error('Malformed design/canvas.json: expected pages array')
    }
    raw = parsed as CanvasShape
  } else {
    raw = {
      version: 1,
      pages: [],
      overrides: { colors: {}, radius: {}, type: {} },
      bindings: {},
    }
  }

  let targetPage = raw.pages.find((p) => isComponentContainer(p.id, p.title))
  let targetSection: string | undefined

  if (!targetPage) {
    for (const p of raw.pages) {
      const sec = (p.sections ?? []).find((s) => isComponentContainer(s.id, s.title))
      if (sec) {
        targetPage = p
        targetSection = sec.id
        break
      }
    }
  }

  if (!targetPage) {
    targetPage = {
      id: 'design-system',
      title: 'Design system',
      icon: 'component',
      sections: [{ id: 'components', title: 'Components', color: 'purple' }],
      boards: [],
    }
    raw.pages.push(targetPage)
    targetSection = 'components'
  }

  const pageId = targetPage.id
  if (!targetPage.boards.some((b) => b.name === name)) {
    const before = { sections: targetPage.sections ?? [], boards: [...targetPage.boards] }
    targetPage.boards.push({
      name,
      title,
      width: 320,
      height: 180,
      ...(targetSection ? { section: targetSection } : {}),
    })
    raw.pages[raw.pages.indexOf(targetPage)] = layoutPage(before, targetPage)
  }

  const tmpBoard = join(dir, `.${file}.${process.pid}.${Date.now()}.tmp`)
  writeFileSync(tmpBoard, componentTemplate(name, title), 'utf8')
  renameSync(tmpBoard, filePath)

  try {
    const serialized = `${JSON.stringify(raw, null, 2)}\n`
    if (persistCanvas) {
      persistCanvas(canvasPath, serialized)
    } else {
      const tmpCanvas = join(dir, `.canvas.json.${process.pid}.${Date.now()}.tmp`)
      writeFileSync(tmpCanvas, serialized, 'utf8')
      renameSync(tmpCanvas, canvasPath)
    }
  } catch (err) {
    try {
      unlinkSync(filePath)
    } catch {
      // ignore rollback failure
    }
    throw err
  }

  return { name, title, file, pageId }
}

const ELEMENT_BLOCK_RE = /<(div|span|button|a|section|header|nav)\b([^>]*\b(?:style|class)=["'][^"']{24,}["'][^>]*)>([\s\S]{0,160}?)<\/\1>/gi

export const auditDuplicateElements = (dir: string = designDir()): DuplicateAuditResult => {
  if (!existsSync(dir)) return { candidates: [], scannedBoards: 0 }
  const occurrences = new Map<string, { tag: string; snippet: string; boards: Set<string> }>()
  let scannedBoards = 0

  for (const { name: boardName, file } of listBoards(dir)) {
    let text = ''
    try {
      text = readFileSync(join(dir, file), 'utf8').replace(HTML_COMMENT_RE, '')
    } catch {
      continue
    }
    const boardMatch = /<board>([\s\S]*?)<\/board>/i.exec(text)
    if (!boardMatch?.[1]) continue
    scannedBoards++
    const body = boardMatch[1]
    ELEMENT_BLOCK_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = ELEMENT_BLOCK_RE.exec(body)) !== null) {
      const tag = (m[1] ?? 'div').toLowerCase()
      const attrs = (m[2] ?? '').replace(/\s+/g, ' ').trim()
      const inner = (m[3] ?? '').replace(/\s+/g, ' ').trim()
      if (!attrs || inner.includes('<import') || inner.includes('<dc-import')) continue
      const key = `${tag}|${attrs}`
      const existing = occurrences.get(key)
      if (existing) {
        existing.boards.add(boardName)
      } else {
        const snippet = `<${tag} ${attrs.slice(0, 90)}${attrs.length > 90 ? '…' : ''}>${inner.slice(0, 40)}${inner.length > 40 ? '…' : ''}</${tag}>`
        occurrences.set(key, { tag, snippet, boards: new Set([boardName]) })
      }
    }
  }

  const candidates: DuplicateCandidate[] = Array.from(occurrences.entries())
    .filter(([, entry]) => entry.boards.size >= 2)
    .map(([key, entry], idx) => ({
      id: `dup-${idx + 1}-${slugifyId(entry.tag)}-${key.length}`,
      tag: entry.tag,
      snippet: entry.snippet,
      boards: Array.from(entry.boards).sort(),
      count: entry.boards.size,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20)

  return { candidates, scannedBoards }
}
