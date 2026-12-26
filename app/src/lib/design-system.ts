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
import { boardFileName, boardNameOf, listBoards } from './board-file.mjs'
import { readCanvasPages } from './canvas-pages'
import { designDir, projectRoot } from './design-dir'
import { checkOf, RULE_CHECKS } from './design-rules.mjs'
import { readDesignSystemConfig, sectionKey, writeDesignSystemConfig } from './design-system-config'
import { DUPLICATES_RULE, parseSkillFrontmatter, slugifyId, titleFromSlug } from './design-system-text'
import { layoutPage } from './layout-engine.mjs'
import { lintDesign, type Problem } from './lint-design.mjs'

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

/** What irsim found for a rule it checks. A rule without a status is not checked. */
export interface DesignRuleStatus {
  ruleId: string
  /** Every problem, also one in canvas.json that no board file holds. */
  count: number
  boards: ComponentUse[]
}

export interface ComponentUse {
  name: string
  title: string
  pageId?: string
  pageTitle?: string
}

export interface ComponentEntry {
  name: string
  /** The canvas frame that shows the board, which can carry its own name. */
  frame: string
  width: number
  height: number
  /** Changes when the board, a board it imports or a shared file changes. */
  rev?: string
  title: string
  file: string
  pageId: string
  group: string
  groupKey: string
  props: { name: string; values: string }[]
  usedBy: ComponentUse[]
}

export interface LibrarySection {
  key: string
  title: string
  page: string
  boards: number
  chosen: boolean
}

export interface ComponentsOverview {
  components: ComponentEntry[]
  sections: LibrarySection[]
}

export interface InstalledSkill {
  name: string
  title: string
  source: 'Built-in' | 'Curated' | 'Imported'
  description: string
  removable: boolean
}

export interface CuratedSkill {
  id: string
  title: string
  description: string
  installed: boolean
}

export interface SkillPreview {
  name: string
  title: string
  description: string
  content: string
}

export interface RemovedSkill {
  name: string
  title: string
  content: string
}

export const DEFAULT_DESIGN_RULES: DesignRule[] = [
  {
    id: DUPLICATES_RULE,
    title: 'Reuse repeated elements',
    category: 'Components',
    severity: 'warning',
    enforcement: 'agent-only',
    enabled: true,
    description: 'Draw an element once as a component when two or more boards need it, then import it.',
  },
  {
    id: 'use-design-tokens-only',
    title: 'Use design tokens only',
    category: 'Tokens',
    severity: 'error',
    enforcement: 'auto-lint',
    enabled: true,
    description:
      'Take every color and radius from the project tokens. Do not write a hex color in a board.',
    lintCode: RULE_CHECKS['use-design-tokens-only'],
  },
  {
    id: 'support-light-dark-themes',
    title: 'Support light and dark',
    category: 'Tokens',
    severity: 'error',
    enforcement: 'auto-lint',
    enabled: true,
    description: 'Give every board a theme option and pass it to the components it imports.',
    lintCode: RULE_CHECKS['support-light-dark-themes'],
  },
  {
    id: 'keep-within-preview-bounds',
    title: 'Fit the frame',
    category: 'Layout',
    severity: 'warning',
    enforcement: 'agent-only',
    enabled: false,
    description: 'Keep the content inside the frame so nothing is cut off.',
  },
  {
    id: 'no-decorative-slop',
    title: 'Keep surfaces calm',
    category: 'Visual identity',
    severity: 'guidance',
    enforcement: 'agent-only',
    enabled: true,
    description: 'Use thin borders and light shadows. Do not add decorative gradients.',
  },
]

const CURATED_SKILL_CATALOG: Array<Omit<CuratedSkill, 'installed'> & { content: string }> = [
  {
    id: 'anti-slop-ui',
    title: 'Clean interface basics',
    description: 'Clear hierarchy, spacing and type without decoration.',
    content: `---
name: anti-slop-ui
description: Clear hierarchy, spacing and type without decoration.
---

# Clean interface basics

- Prefer calm, high-contrast surfaces using project design tokens (\`var(--surface)\`, \`var(--card)\`, \`var(--border)\`).
- Avoid ungrounded rainbow gradients, neon glows, and decorative glassmorphism.
- Use a strict spacing scale (4/8/12/16/24/32 px) and clear typographic hierarchy.
- Keep copy concise and functional; never add filler marketing paragraphs inside product screens.
`,
  },
  {
    id: 'a11y-wcag-aa',
    title: 'Accessible contrast and focus',
    description: 'Contrast, focus rings and keyboard use for every control.',
    content: `---
name: a11y-wcag-aa
description: Contrast, focus rings and keyboard use for every control.
---

# Accessibility

- Keep at least 4.5:1 contrast for text and 3:1 for controls.
- Use real buttons, links and landmarks.
- Show a focus ring on every control.
- Never use color alone to show a status.
`,
  },
  {
    id: 'component-library',
    title: 'Component patterns',
    description: 'When to make a component and which options to give it.',
    content: `---
name: component-library
description: When to make a component and which options to give it.
---

# Component patterns

- Extract any UI element used on 2 or more screens (pills, badges, nav bars, dialogs, cards) into a dedicated component board in the \`design-system\` or \`components\` section/page.
- Import components with \`<import name="ComponentName" theme="{{theme}}" ...></import>\` instead of copy-pasting markup.
- Expose clean, minimal props via \`data-props\` and always forward \`theme="{{theme}}"\`.
`,
  },
  {
    id: 'responsive-layout',
    title: 'Responsive layouts',
    description: 'How screens change between desktop, tablet and phone.',
    content: `---
name: responsive-layout
description: How screens change between desktop, tablet and phone.
---

# Responsive layouts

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

const extractBoardProps = (filePath: string): ComponentEntry['props'] => {
  try {
    const text = readFileSync(filePath, 'utf8')
    const match = DATA_PROPS_RE.exec(text)
    if (!match?.[1]) return []
    const parsed = JSON.parse(match[1]) as Record<
      string,
      { editor?: unknown; options?: unknown } | null
    >
    return Object.entries(parsed)
      .filter(([name]) => !name.startsWith('$'))
      .map(([name, prop]) => ({
        name,
        values:
          Array.isArray(prop?.options) && prop.options.length > 0
            ? prop.options.map(String).join(', ')
            : typeof prop?.editor === 'string' && prop.editor !== 'enum'
              ? prop.editor
              : 'text',
      }))
  } catch {
    return []
  }
}

/** Until a person chooses the sections, a page or section with one of these names is the library. */
const isLibraryName = (id: unknown, title: unknown): boolean => {
  const name = typeof title === 'string' && title.trim() !== '' ? title : id
  return (
    typeof name === 'string' &&
    /^(?:design[- ]?system|components?|component library)$/i.test(name.trim())
  )
}

export class CanvasFileError extends Error {}

type Pages = Awaited<ReturnType<typeof readCanvasPages>>

/** The first frame that draws each board. A board on no page is missing. */
const placedBoards = (pages: Pages): Map<string, ComponentUse> => {
  const placed = new Map<string, ComponentUse>()
  for (const page of pages) {
    for (const board of page.boards) {
      const source = board.board || board.name
      if (placed.has(source)) continue
      placed.set(source, {
        name: board.name,
        title: board.title || board.name,
        pageId: page.id,
        pageTitle: page.title ?? page.id,
      })
    }
  }
  return placed
}

const readPages = async (): Promise<Pages> => {
  try {
    return await readCanvasPages()
  } catch (err) {
    if (err instanceof SyntaxError) {
      throw new CanvasFileError(
        'design/canvas.json is not valid JSON. Fix the file, then try again. Nothing was changed.',
      )
    }
    throw err
  }
}

export const listDesignSystemComponents = async (
  dir: string = designDir(),
): Promise<ComponentsOverview> => {
  const pages = await readPages()
  const { sections: stored } = readDesignSystemConfig(dir)
  const chosen = stored ? new Set(stored) : null
  const usedByMap = computeUsedByMap(dir)
  const placed = placedBoards(pages)

  const components: ComponentEntry[] = []
  const sections: LibrarySection[] = []
  const listed = new Set<string>()

  for (const page of pages) {
    const pageTitle = page.title ?? page.id
    const byId = new Map((page.sections ?? []).map((section) => [section.id, section]))
    const parents = new Set((page.sections ?? []).map((section) => section.parent))
    const named = (id?: string): boolean => {
      const seen = new Set<string>()
      for (let at = id; at && !seen.has(at); at = byId.get(at)?.parent) {
        seen.add(at)
        const section = byId.get(at)
        if (section && isLibraryName(section.id, section.title)) return true
      }
      return isLibraryName(page.id, page.title)
    }
    const isChosen = (id?: string): boolean => (chosen ? chosen.has(sectionKey(page.id, id)) : named(id))
    const groups = new Map<string | undefined, typeof page.boards>()
    for (const board of page.boards) {
      const id = board.section && byId.has(board.section) ? board.section : undefined
      groups.set(id, [...(groups.get(id) ?? []), board])
    }

    const entries: { id: string | undefined; title: string; label: string }[] = [
      ...(groups.has(undefined) || byId.size === 0
        ? [{ id: undefined, title: pageTitle, label: byId.size === 0 ? pageTitle : `${pageTitle}, no section` }]
        : []),
      ...[...byId.values()]
        .filter((section) => groups.has(section.id) || !parents.has(section.id))
        .map((section) => {
          const parent = section.parent ? byId.get(section.parent) : undefined
          return {
            id: section.id,
            title: section.title,
            label: parent ? `${parent.title} / ${section.title}` : section.title,
          }
        }),
    ]
    for (const { id, title, label } of entries) {
      const boards = groups.get(id) ?? []
      const key = sectionKey(page.id, id)
      sections.push({ key, title: label, page: pageTitle, boards: boards.length, chosen: isChosen(id) })
      if (!isChosen(id)) continue
      for (const board of boards) {
        const source = board.board || board.name
        if (listed.has(source)) continue
        listed.add(source)
        const file = boardFileName(dir, source) ?? `${source}.html`
        components.push({
          name: source,
          frame: board.name,
          width: board.width ?? 320,
          height: board.height ?? 180,
          title: board.title || source,
          file,
          pageId: page.id,
          group: title,
          groupKey: key,
          props: extractBoardProps(join(dir, file)),
          usedBy: [...(usedByMap.get(source) ?? [])]
            .sort()
            .map((name) => placed.get(name) ?? { name, title: name }),
        })
      }
    }
  }
  return { components, sections }
}

export const chooseLibrarySections = async (
  keys: string[],
  dir: string = designDir(),
): Promise<ComponentsOverview> => {
  const known = new Set((await listDesignSystemComponents(dir)).sections.map((section) => section.key))
  const unknown = keys.find((key) => !known.has(key))
  if (unknown !== undefined) throw new Error(`Unknown section: ${unknown}`)
  writeDesignSystemConfig({ ...readDesignSystemConfig(dir), sections: [...new Set(keys)] }, dir)
  return listDesignSystemComponents(dir)
}

export const rulesFilePath = (dir: string = designDir()): string => join(dir, 'rules.json')

export const isDesignRule = (item: unknown): item is DesignRule => {
  if (typeof item !== 'object' || item === null) return false
  const r = item as Record<string, unknown>
  return (
    typeof r.id === 'string' &&
    r.id.trim() !== '' &&
    typeof r.title === 'string' &&
    r.title.trim() !== '' &&
    typeof r.description === 'string' &&
    typeof r.enabled === 'boolean' &&
    VALID_RULE_CATEGORIES.has(r.category as RuleCategory) &&
    VALID_RULE_SEVERITIES.has(r.severity as RuleSeverity) &&
    VALID_RULE_ENFORCEMENTS.has(r.enforcement as RuleEnforcement) &&
    (r.lintCode === undefined || typeof r.lintCode === 'string')
  )
}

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
  const validated: DesignRule[] = []
  for (const item of list) {
    if (!isDesignRule(item) || validated.some((rule) => rule.id === item.id)) {
      throw new Error('Malformed design/rules.json: invalid rule entry')
    }
    validated.push(item)
  }
  return validated
}

export const writeDesignRules = (rules: DesignRule[], dir: string = designDir()): void => {
  mkdirSync(dir, { recursive: true })
  const target = rulesFilePath(dir)
  let extra: Record<string, unknown> = {}
  if (existsSync(target)) {
    try {
      const existing = JSON.parse(readFileSync(target, 'utf8')) as unknown
      if (typeof existing === 'object' && existing !== null && !Array.isArray(existing)) {
        const { version: _v, rules: _r, ...rest } = existing as Record<string, unknown>
        extra = rest
      }
    } catch {
      // Malformed files are refused before writeDesignRules is called from the API.
    }
  }
  const tmp = join(dir, `.rules.json.${process.pid}.${Date.now()}.tmp`)
  writeFileSync(tmp, `${JSON.stringify({ version: 1, rules, ...extra }, null, 2)}\n`, 'utf8')
  renameSync(tmp, target)
}

type Checked = { stamp: string; problems: Problem[] }
const lastCheck = new Map<string, Checked>()

const fileStamps = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'shared' ? fileStamps(path) : []
    if (!/\.(?:html|css|json)$/.test(entry.name)) return []
    const info = statSync(path, { throwIfNoEntry: false })
    return info ? [`${path}:${info.mtimeMs}:${info.ctimeMs}:${info.size}`] : []
  })

/** The problems of the design folder. Reads the boards again only after a file in it changed. */
const lintProblems = (dir: string): Problem[] => {
  const stamp = existsSync(dir) ? fileStamps(dir).join('\n') : ''
  const last = lastCheck.get(dir)
  if (last?.stamp === stamp) return last.problems
  const { problems } = lintDesign(dir)
  lastCheck.set(dir, { stamp, problems })
  return problems
}

/** A status for each rule that is on and that lint checks. The duplicates list covers `DUPLICATES_RULE`. */
export const checkDesignRules = async (dir: string = designDir()): Promise<DesignRuleStatus[]> => {
  const checked = readDesignRules(dir).flatMap((rule) => {
    const code = rule.enabled ? checkOf(rule) : undefined
    return code ? [{ ruleId: rule.id, code }] : []
  })
  if (checked.length === 0) return []
  const problems = lintProblems(dir)
  // A canvas.json that does not read leaves the boards without a page to open.
  const placed = placedBoards(await readCanvasPages().catch(() => []))
  return checked.map(({ ruleId, code }) => {
    const found = problems.filter((one) => one.rule === code)
    const files = found.map((one) => one.file).filter((file) => file.endsWith('.html'))
    const names = [...new Set(files.map(boardNameOf))]
    return {
      ruleId,
      count: found.length,
      boards: names.map((name) => placed.get(name) ?? { name, title: name }),
    }
  })
}

const VALID_SKILL_NAME = /^[a-z0-9][a-z0-9-_]{0,63}$/
const MAX_SKILL_BYTES = 256 * 1024
export const MAX_BODY_BYTES = MAX_SKILL_BYTES
/** JSON escapes can double the text of a skill that is under its own limit. */
export const MAX_SKILL_BODY_BYTES = 2 * MAX_SKILL_BYTES + 4096
const TOO_LARGE = `Skill file exceeds maximum size (${MAX_SKILL_BYTES / 1024} KB)`
const FETCH_TIMEOUT_MS = 10_000
const MAX_REDIRECTS = 3

export const skillsDir = (root: string = projectRoot()): string => join(root, '.agents', 'skills')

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
  // A URL parser writes a mapped address in hex: ::ffff:7f00:1 is 127.0.0.1.
  const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(normalized)
  if (hexMapped?.[1] && hexMapped[2]) {
    const high = Number.parseInt(hexMapped[1], 16)
    const low = Number.parseInt(hexMapped[2], 16)
    return isPrivateIp(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`)
  }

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

const skillTitle = (name: string, source: InstalledSkill['source']): string =>
  (source === 'Curated' && CURATED_SKILL_CATALOG.find((one) => one.id === name)?.title) ||
  titleFromSlug(name)

/** A skill folder reached through a link belongs to another tool, so irsim does not remove it. */
const isPlainSkill = (folder: string, root: string): boolean => {
  try {
    assertNoSymlink(join(folder, 'SKILL.md'), root)
    return true
  } catch {
    return false
  }
}

export const listDesignSkills = (
  root: string = projectRoot(),
): { installed: InstalledSkill[]; curated: CuratedSkill[] } => {
  const installed: InstalledSkill[] = [
    {
      name: 'irsim-design',
      title: 'irsim design',
      source: 'Built-in',
      description: 'The board file format, imports, tokens and layout.',
      removable: false,
    },
    {
      name: 'irsim-workflow',
      title: 'irsim workflow',
      source: 'Built-in',
      description: 'Change the board first, check it, then write the code.',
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
      let description = 'A skill of this project.'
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
        title: skillTitle(entry, source),
        source,
        description,
        removable: isPlainSkill(join(dir, entry), root),
      })
    }
  }

  const curated: CuratedSkill[] = CURATED_SKILL_CATALOG.map((s) => ({
    id: s.id,
    title: s.title,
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
  if (Buffer.byteLength(content, 'utf8') > MAX_SKILL_BYTES) throw new Error(TOO_LARGE)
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
    writeFileSync(skillFile, content, { encoding: 'utf8', flag: 'wx' })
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
    title: item.title,
    source: 'Curated',
    description: item.description,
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
  const ghRoot = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(trimmed)
  if (ghRoot) {
    return `https://raw.githubusercontent.com/${ghRoot[1]}/${ghRoot[2]}/HEAD/SKILL.md`
  }
  return trimmed
}

const NOT_AT_LINK = 'No SKILL.md at this link. Link to the folder that holds the file.'

/** Reads a skill without saving it, so a person can read the text before the import. */
export const findDesignSkill = async (
  input: { mode: 'url' | 'local' | 'paste'; value: string; name?: string | undefined },
  root: string = projectRoot(),
): Promise<SkillPreview> => {
  let content = ''
  let inferredName = input.name?.trim() || ''

  if (input.mode === 'paste') {
    content = input.value.trim()
    if (!content) throw new Error('SKILL.md content is required')
  } else if (input.mode === 'local') {
    const resolved = resolve(root, input.value.trim())
    if (!existsSync(resolved)) throw new Error('No folder at this path. Paths start at the project root.')
    const stat = statSync(resolved)
    if (!isInsideRoot(resolved, root, stat.isDirectory())) {
      throw new Error('Local path must stay inside project root')
    }
    const file = stat.isDirectory() ? join(resolved, 'SKILL.md') : resolved
    if (!existsSync(file)) throw new Error('No SKILL.md in this folder.')
    if (!isInsideRoot(file, root, false)) {
      throw new Error('Skill file must stay inside project root')
    }
    if (statSync(file).size > MAX_SKILL_BYTES) throw new Error(TOO_LARGE)
    content = readFileSync(file, 'utf8')
    if (!inferredName) {
      inferredName = stat.isDirectory() ? basename(resolved) : basename(resolved, '.md')
    }
  } else if (input.mode === 'url') {
    const rawUrl = toRawSkillUrl(input.value)
    try {
      content = await fetchSafeSkillText(rawUrl)
    } catch (err) {
      if (err instanceof Error && err.message.endsWith('(404)')) throw new Error(NOT_AT_LINK)
      throw err
    }
    if (/^\s*<(?:!doctype|html)\b/i.test(content)) throw new Error(NOT_AT_LINK)
    if (!inferredName) {
      const parts = rawUrl.replace(/\/SKILL\.md$/i, '').split('/').filter(Boolean)
      inferredName = parts[parts.length - 1] ?? ''
    }
  }

  if (!content.trim()) throw new Error('This SKILL.md is empty.')
  if (Buffer.byteLength(content, 'utf8') > MAX_SKILL_BYTES) throw new Error(TOO_LARGE)
  const meta = parseSkillFrontmatter(content)
  const name = slugifyId(meta.name || inferredName || 'custom-skill')
  if (lstatIfPresent(join(ensureSafeSkillDir(name, root), 'SKILL.md'))?.isFile()) {
    throw new Error(`Skill "${name}" already exists. Remove it first.`)
  }
  return {
    name,
    title: titleFromSlug(name),
    description: meta.description || 'A skill of this project.',
    content: `${content.trim()}\n`,
  }
}

export const importDesignSkill = async (
  input: Parameters<typeof findDesignSkill>[0],
  root: string = projectRoot(),
): Promise<InstalledSkill> => {
  const { name, title, description, content } = await findDesignSkill(input, root)
  writeSkillFiles(ensureSafeSkillDir(name, root), content, 'Imported')
  return { name, title, source: 'Imported', description, removable: true }
}

/** The folder of the skills that ship with irsim: beside the launcher, or in a source checkout. */
const builtInSkillFile = (name: string): string | null => {
  const launcher = process.env.IRSIM_LAUNCHER
  const roots = [
    ...(launcher ? [join(dirname(launcher), '..')] : []),
    process.cwd(),
    join(process.cwd(), '..'),
  ]
  return (
    roots.map((root) => join(root, 'plugin', 'skills', name, 'SKILL.md')).find((file) => existsSync(file)) ??
    null
  )
}

export const readDesignSkill = (
  input: { name: string; suggested: boolean },
  root: string = projectRoot(),
): SkillPreview => {
  const { name, suggested } = input
  if (suggested) {
    const item = CURATED_SKILL_CATALOG.find((one) => one.id === name)
    if (!item) throw new Error('No skill with this name')
    return { name, title: item.title, description: item.description, content: item.content }
  }
  const skill = listDesignSkills(root).installed.find((one) => one.name === name)
  if (!skill) throw new Error('No skill with this name')
  const file =
    skill.source === 'Built-in' ? builtInSkillFile(name) : join(skillsDir(root), name, 'SKILL.md')
  if (!file) throw new Error('This irsim install has no copy of the skill to show.')
  if (statSync(file).size > MAX_SKILL_BYTES) throw new Error(TOO_LARGE)
  return {
    name,
    title: skill.title,
    description: skill.description,
    content: readFileSync(file, 'utf8'),
  }
}

/** Removes the files irsim manages and returns the text, so the removal can be undone. */
export const removeDesignSkill = (
  name: string,
  root: string = projectRoot(),
): RemovedSkill | null => {
  if (!VALID_SKILL_NAME.test(name)) throw new Error('Invalid skill name')
  if (BUILTIN_SKILLS.has(name)) {
    throw new Error('Cannot remove built-in skill')
  }
  const targetDir = ensureSafeSkillDir(name, root)
  if (!existsSync(targetDir)) return null
  const st = lstatSync(targetDir)
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error('Refusing to remove non-directory skill target')
  }
  const skillFile = join(targetDir, 'SKILL.md')
  const removed =
    lstatIfPresent(skillFile)?.isFile()
      ? {
          name,
          title: listDesignSkills(root).installed.find((one) => one.name === name)?.title ?? name,
          content: readFileSync(skillFile, 'utf8'),
        }
      : null
  for (const managed of ['SKILL.md', '.meta.json']) {
    const file = join(targetDir, managed)
    if (existsSync(file) && !lstatSync(file).isSymbolicLink()) {
      unlinkSync(file)
    }
  }
  if (readdirSync(targetDir).length === 0) {
    rmdirSync(targetDir)
  }
  return removed
}

/** Writes a removed skill back as it was. It counts as suggested only with the catalog's own text. */
export const restoreDesignSkill = (
  { name, content }: { name: string; content: string },
  root: string = projectRoot(),
): void => {
  if (!content.trim()) throw new Error('SKILL.md content is required')
  const curated = CURATED_SKILL_CATALOG.some((one) => one.id === name && one.content === content)
  writeSkillFiles(ensureSafeSkillDir(name, root), content, curated ? 'Curated' : 'Imported')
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
  maxBytes: number = MAX_BODY_BYTES,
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
  input: { name: string; title?: string | undefined; section?: string | undefined },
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
    throw new Error(`A board named ${name} already exists. Pick another name.`)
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

  let targetPage: CanvasShape['pages'][number] | undefined
  let targetSection: string | undefined
  if (input.section !== undefined) {
    const wanted = input.section
    targetPage = raw.pages.find((page) => {
      if (sectionKey(page.id) === wanted) return true
      targetSection = (page.sections ?? []).find((one) => sectionKey(page.id, one.id) === wanted)?.id
      return targetSection !== undefined
    })
    if (!targetPage) throw new Error('This section is not on the canvas anymore. Pick another section.')
  }

  targetPage ??= raw.pages.find((p) => isLibraryName(p.id, p.title))

  if (!targetPage) {
    for (const p of raw.pages) {
      const sec = (p.sections ?? []).find((s) => isLibraryName(s.id, s.title))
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
    const config = readDesignSystemConfig(dir)
    const key = sectionKey(pageId, targetSection)
    if (config.sections && !config.sections.includes(key)) {
      writeDesignSystemConfig({ ...config, sections: [...config.sections, key] }, dir)
    }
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
