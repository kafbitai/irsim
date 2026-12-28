import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { lintLines } from '../../plugin/hooks/api'
import type { Engine } from '../../plugin/hooks/api'
import { TOOL_SCHEMA, runTool } from '../../plugin/hooks/tool'

const problems = [
  { severity: 'error', file: 'design/canvas.json', path: 'pages[0].boards[0]', rule: 'board-title', message: 'the board has no title', fix: 'irsim lint --fix' },
  { severity: 'warning', file: 'design/Leads.html', path: 'title', rule: 'title-empty', message: 'the title is empty' },
] as const

type Routes = Record<string, { status?: number; body: unknown }>

const engine = (routes: Routes): { $: Engine; paths: string[] } => {
  const paths: string[] = []
  const $ = {
    env: { get: async (name: string) => (name === 'IRSIM_PORT' ? '3999' : undefined) },
    session: { cwd: async () => '/work', id: async () => 's1' },
    process: { run: async () => ({ exitCode: 0, stdout: '/work', stderr: '' }) },
    http: {
      fetch: async (url: string) => {
        const path = new URL(url).pathname
        paths.push(path)
        const route = routes[path]
        if (!route) throw new Error('connection refused')
        const status = route.status ?? 200
        return { status, ok: status < 400, headers: {}, text: JSON.stringify(route.body) }
      },
    },
  } as unknown as Engine
  return { $, paths }
}

describe('design_canvas lint', () => {
  it('has lint in the action enum', () => {
    expect(TOOL_SCHEMA.properties.action.enum).toContain('lint')
  })

  it('formats one line per problem and a count', () => {
    expect(lintLines({ ok: false, problems: [...problems] })).toBe(
      [
        'error design/canvas.json pages[0].boards[0] board-title: the board has no title (fix: irsim lint --fix)',
        'warning design/Leads.html title title-empty: the title is empty',
        '1 error, 1 warning',
      ].join('\n'),
    )
  })

  it('says the folder passes when there are no problems', async () => {
    const { $ } = engine({ '/api/lint': { body: { ok: true, problems: [] } } })
    expect(await runTool($, { action: 'lint' })).toBe('The design folder passes the lint.')
  })

  it('calls GET /api/lint for the lint action', async () => {
    const { $, paths } = engine({ '/api/lint': { body: { ok: false, problems: [...problems] } } })
    expect(await runTool($, { action: 'lint' })).toContain('1 error, 1 warning')
    expect(paths).toEqual(['/api/lint'])
  })

  it('puts the problems before the check output', async () => {
    const { $ } = engine({
      '/api/lint': { body: { ok: false, problems: [...problems] } },
      '/api/boards/Leads/check': { body: [{ board: 'Leads', ok: true, ms: 5, errors: [], warnings: [] }] },
    })
    const text = await runTool($, { action: 'check', board: 'Leads' })
    expect(text.split('\n')[0]).toBe('Format problems:')
    expect(text.endsWith('Leads ok 5 ms · no screenshot')).toBe(true)
    expect(text).toContain('warning design/Leads.html title title-empty: the title is empty')
    expect(text).not.toContain('other warning')
  })

  it('counts the warnings of boards that were not checked', async () => {
    const other = { severity: 'warning', file: 'design/Other.html', path: '', rule: 'board-preview', message: 'no preview', fix: '' }
    const { $ } = engine({
      '/api/lint': { body: { ok: true, problems: [{ ...other }, { ...other, file: 'design/More.html' }] } },
      '/api/boards/Leads/check': { body: [{ board: 'Leads', ok: true, ms: 5, errors: [], warnings: [] }] },
    })
    expect(await runTool($, { action: 'check', board: 'Leads' })).toBe(
      ['Format problems:', '2 other warnings, run design_canvas lint to list them', 'Leads ok 5 ms · no screenshot'].join('\n'),
    )
  })

  it('leaves the check output alone when the lint is clean, missing or failing', async () => {
    const check = { '/api/boards/Leads/check': { body: [{ board: 'Leads', ok: true, ms: 5, errors: [], warnings: [] }] } }
    for (const lint of [
      { '/api/lint': { body: { ok: true, problems: [] } } },
      { '/api/lint': { status: 404, body: { error: 'not found' } } },
      {},
    ]) {
      const { $ } = engine({ ...check, ...lint })
      expect(await runTool($, { action: 'check', board: 'Leads' })).toBe('Leads ok 5 ms · no screenshot')
    }
  })

  it('has approve in the action enum and calls POST /api/approvals', async () => {
    expect(TOOL_SCHEMA.properties.action.enum).toContain('approve')
    const { $, paths } = engine({ '/api/approvals': { status: 201, body: [{ board: 'Leads' }] } })
    expect(await runTool($, { action: 'approve', board: 'Leads' })).toBe('Approved Leads.')
    expect(paths).toEqual(['/api/approvals'])
    await expect(runTool($, { action: 'approve' })).rejects.toThrow('approve needs board or page')
  })
})

describe('harness skill copies', () => {
  const skillRoot = (path: string) => new URL(`../../plugin/${path}`, import.meta.url)
  const listFiles = (dir: URL, prefix = ''): string[] => {
    const out: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) out.push(...listFiles(new URL(`${entry.name}/`, dir), rel))
      else out.push(rel)
    }
    return out.sort()
  }
  const read = (path: string) => readFileSync(skillRoot(path), 'utf8')
  for (const harness of ['codex', 'antigravity']) {
    for (const skill of ['irsim-design', 'irsim-workflow', 'irsim-review']) {
      it(`${harness} has the current ${skill}, run scripts/sync-skills.sh when this fails`, () => {
        const srcFiles = listFiles(skillRoot(`skills/${skill}/`))
        const dstFiles = listFiles(skillRoot(`harnesses/${harness}/skills/${skill}/`))
        expect(dstFiles).toEqual(srcFiles)
        for (const file of srcFiles) {
          expect(read(`harnesses/${harness}/skills/${skill}/${file}`)).toBe(read(`skills/${skill}/${file}`))
        }
      })
    }
  }
})

describe('shipped SKILL.md frontmatter', () => {
  const findSkillFiles = (dir: URL, prefix = ''): string[] => {
    const out: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) out.push(...findSkillFiles(new URL(`${entry.name}/`, dir), rel))
      else if (entry.name === 'SKILL.md') out.push(rel)
    }
    return out.sort()
  }

  it('parses valid YAML frontmatter with name and description in every shipped skill', () => {
    const pluginRoot = new URL('../../plugin/', import.meta.url)
    const files = findSkillFiles(pluginRoot)
    expect(files.length).toBeGreaterThan(0)
    const yaml = (globalThis as unknown as { Bun: { YAML: { parse: (s: string) => unknown } } }).Bun.YAML
    for (const rel of files) {
      const text = readFileSync(new URL(rel, pluginRoot), 'utf8')
      const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
      expect(match, `${rel} is missing YAML frontmatter`).not.toBeNull()
      const parsed = yaml.parse(match![1]!) as Record<string, unknown>
      expect(typeof parsed.name, `${rel} name`).toBe('string')
      expect(typeof parsed.description, `${rel} description`).toBe('string')
    }
  })
})
