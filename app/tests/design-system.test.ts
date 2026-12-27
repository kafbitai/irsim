import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { POST as postComponent } from '../src/app/api/design-system/components/route'
import { PATCH as patchRule, POST as postRule } from '../src/app/api/design-system/rules/route'
import { POST as postSkill } from '../src/app/api/design-system/skills/route'
import {
  checkDesignRules,
  computeUsedByMap,
  createComponentBoard,
  createPinnedLookup,
  DEFAULT_DESIGN_RULES,
  fetchSafeSkillText,
  importDesignSkill,
  installCuratedSkill,
  isPrivateIp,
  listDesignSkills,
  readBoundedJson,
  readDesignRules,
  removeDesignSkill,
  writeDesignRules,
} from '../src/lib/design-system'
import { lintDesign } from '../src/lib/lint-design.mjs'

const temps: string[] = []

const makeTemp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'irsim-ds-'))
  temps.push(dir)
  return dir
}

afterEach(() => {
  while (temps.length > 0) {
    const dir = temps.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe('design-system', () => {
  test('computeUsedByMap tracks reverse imports and ignores non-boards and HTML comments', () => {
    const dir = makeTemp()
    writeFileSync(join(dir, 'StatusPill.html'), '<board><span>Active</span></board>')
    writeFileSync(
      join(dir, 'ScreenA.html'),
      '<board><import name="StatusPill" theme="{{theme}}"></import><!-- <import name="GhostComp"></import> --></board>',
    )
    writeFileSync(
      join(dir, 'ScreenB.html'),
      '<board><import name="StatusPill"></import><import name="StatusPill"></import></board>',
    )
    writeFileSync(
      join(dir, 'NotABoard.html'),
      '<html><body><import name="StatusPill"></import></body></html>',
    )
    const map = computeUsedByMap(dir)
    expect(map.get('StatusPill')?.sort()).toEqual(['ScreenA', 'ScreenB'])
    expect(map.get('GhostComp')).toBeUndefined()
    expect(map.get('ScreenA')).toBeUndefined()
  })

  test('readDesignRules returns defaults when absent, refuses malformed JSON without overwriting, and persists atomically', () => {
    const dir = makeTemp()
    expect(readDesignRules(dir).length).toBe(DEFAULT_DESIGN_RULES.length)

    const malformed = '{not valid json'
    writeFileSync(join(dir, 'rules.json'), malformed, 'utf8')
    expect(() => readDesignRules(dir)).toThrow('Malformed design/rules.json')
    expect(existsSync(join(dir, 'rules.json'))).toBe(true)

    const custom = [
      {
        id: 'use-status-pill',
        title: 'Use StatusPill',
        category: 'Components' as const,
        severity: 'warning' as const,
        enforcement: 'agent-lint' as const,
        enabled: true,
        description: 'Always import StatusPill.',
      },
    ]
    writeDesignRules(custom, dir)
    expect(existsSync(join(dir, 'rules.json'))).toBe(true)
    expect(readDesignRules(dir)).toEqual(custom)
  })

  test('writeDesignRules preserves checks and exceptions in rules.json', () => {
    const dir = makeTemp()
    const checks = { 'tap-size': { level: 'error', min: 44 }, 'generic-look': 'off' }
    const exceptions = [{ check: 'tap-size', board: 'Map', match: 'pin', reason: 'Fixed by map' }]
    writeFileSync(join(dir, 'rules.json'), JSON.stringify({ version: 1, rules: [], checks, exceptions }))
    writeDesignRules(DEFAULT_DESIGN_RULES, dir)
    const saved = JSON.parse(readFileSync(join(dir, 'rules.json'), 'utf8'))
    expect(saved.rules).toEqual(DEFAULT_DESIGN_RULES)
    expect(saved.checks).toEqual(checks)
    expect(saved.exceptions).toEqual(exceptions)
  })

  test('checkDesignRules counts only rules that are on and name a lint code', async () => {
    const dir = makeTemp()
    writeFileSync(join(dir, 'canvas.json'), '{broken')
    const code = lintDesign(dir).problems[0]?.rule ?? ''
    const rule = { ...DEFAULT_DESIGN_RULES[0]!, enforcement: 'auto-lint' as const, lintCode: code }
    writeDesignRules([{ ...rule, id: 'on' }, { ...rule, id: 'off', enabled: false }], dir)
    const statuses = await checkDesignRules(dir)
    expect(statuses.map((one) => one.ruleId)).toEqual(['on'])
    expect(statuses[0]?.count).toBeGreaterThan(0)
  })

  test('checkDesignRules names the boards that break a starter rule, and sees a changed board', async () => {
    const dir = makeTemp()
    const write = (color: string) =>
      writeFileSync(join(dir, 'Pill.html'), `<title>Pill</title><board><style>.r{--ink:#14161a}</style><p style="color: ${color}"></p></board>`)
    const status = async () =>
      (await checkDesignRules(dir)).find((one) => one.ruleId === 'use-design-tokens-only')
    write('#14161a')
    // A rules.json from before the check has the starter rule as agent-only and without a lint code.
    writeDesignRules(DEFAULT_DESIGN_RULES.map(({ lintCode: _, ...rule }) => ({ ...rule, enforcement: 'agent-only' as const })), dir)
    expect(await status()).toEqual({ ruleId: 'use-design-tokens-only', count: 1, boards: [{ name: 'Pill', title: 'Pill' }] })
    write('var(--ink)')
    expect(await status()).toEqual({ ruleId: 'use-design-tokens-only', count: 0, boards: [] })
  })

  test('isPrivateIp blocks loopback, RFC1918, CGNAT, link-local, ULA, and IPv4-mapped IPv6', () => {
    for (const blocked of [
      '0.0.0.0',
      '127.0.0.1',
      '10.0.0.1',
      '100.64.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '192.168.1.1',
      '::',
      '::1',
      'fc00::1',
      'fd12::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:7f00:1',
      '::ffff:a00:1',
    ]) {
      expect(isPrivateIp(blocked)).toBe(true)
    }
    expect(isPrivateIp('93.184.216.34')).toBe(false)
    expect(isPrivateIp('2606:2800:220:1::')).toBe(false)
    expect(isPrivateIp('::ffff:5db8:d822')).toBe(false)
  })

  test('fetchSafeSkillText blocks non-https, private hosts, redirects, and oversized bodies', async () => {
    await expect(fetchSafeSkillText('http://example.com/SKILL.md')).rejects.toThrow('https://')
    await expect(fetchSafeSkillText('https://localhost/SKILL.md')).rejects.toThrow('Private')
    await expect(fetchSafeSkillText('https://127.0.0.1/SKILL.md')).rejects.toThrow('Private')

    const bigFetch = (async () =>
      new Response('x'.repeat(300 * 1024), {
        status: 200,
        headers: { 'content-length': String(300 * 1024) },
      })) as unknown as typeof fetch
    await expect(fetchSafeSkillText('https://93.184.216.34/SKILL.md', bigFetch)).rejects.toThrow(
      'maximum size',
    )

    const redirectFetch = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://127.0.0.1/secret' },
      })) as unknown as typeof fetch
    await expect(
      fetchSafeSkillText('https://93.184.216.34/SKILL.md', redirectFetch),
    ).rejects.toThrow('Private')
  })

  test('local skill import allows root directory, blocks traversal and symlink escapes', async () => {
    const root = makeTemp()
    const outside = makeTemp()
    writeFileSync(join(outside, 'SKILL.md'), '---\nname: outside\n---\n# Outside')
    writeFileSync(join(root, 'SKILL.md'), '---\nname: root-skill\n---\n# Root')

    const fromRoot = await importDesignSkill({ mode: 'local', value: '.' }, root)
    expect(fromRoot.name).toBe('root-skill')

    await expect(
      importDesignSkill({ mode: 'local', value: '../outside' }, root),
    ).rejects.toThrow()

    symlinkSync(join(outside, 'SKILL.md'), join(root, 'escape.md'))
    await expect(
      importDesignSkill({ mode: 'local', value: 'escape.md' }, root),
    ).rejects.toThrow('project root')
  })

  test('curated skill install, paste import, provenance, collision, symlink, and remove guards', async () => {
    const root = makeTemp()
    const outside = makeTemp()
    const sentinel = join(outside, 'sentinel.txt')
    writeFileSync(sentinel, 'keep me')

    const initial = listDesignSkills(root)
    expect(initial.curated.some((s) => s.id === 'component-library' && !s.installed)).toBe(true)

    // Importing a skill with a catalog ID keeps provenance as Imported, not Curated
    await importDesignSkill(
      {
        mode: 'paste',
        name: 'custom-review',
        value: '---\nname: custom-review\ndescription: Custom copy\n---\n# Custom',
      },
      root,
    )
    const afterImport = listDesignSkills(root).installed.find((s) => s.name === 'custom-review')
    expect(afterImport?.source).toBe('Imported')

    // Rejects collision on existing skill name
    await expect(
      importDesignSkill({ mode: 'paste', name: 'custom-review', value: '# Dup' }, root),
    ).rejects.toThrow('already exists')

    // Rejects built-in shadowing
    await expect(
      importDesignSkill({ mode: 'paste', name: 'irsim-design', value: '# Shadow' }, root),
    ).rejects.toThrow('built-in')

    // Rejects symlinked SKILL.md destination
    const linkedDir = join(root, '.agents', 'skills', 'linked-skill')
    mkdirSync(linkedDir, { recursive: true })
    symlinkSync(sentinel, join(linkedDir, 'SKILL.md'))
    await expect(
      importDesignSkill({ mode: 'paste', name: 'linked-skill', value: '# Overwrite' }, root),
    ).rejects.toThrow('Symlinks')

    // Rejects symlinked skill dir on remove and leaves sentinel intact
    symlinkSync(outside, join(root, '.agents', 'skills', 'linked-dir'))
    expect(() => removeDesignSkill('linked-dir', root)).toThrow('Symlinks')
    expect(existsSync(sentinel)).toBe(true)

    installCuratedSkill('component-library', root)
    expect(
      listDesignSkills(root).installed.find((s) => s.name === 'component-library')?.source,
    ).toBe('Curated')

    expect(() => removeDesignSkill('irsim-design', root)).toThrow('built-in')
    expect(() => removeDesignSkill('../evil', root)).toThrow('Invalid')

    removeDesignSkill('custom-review', root)
    expect(existsSync(join(root, '.agents', 'skills', 'custom-review'))).toBe(false)
  })

  test('previously installed anti-slop-ui and a11y-wcag-aa stay visible and removable', () => {
    const root = makeTemp()
    for (const id of ['anti-slop-ui', 'a11y-wcag-aa'] as const) {
      const dir = join(root, '.agents', 'skills', id)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${id}\ndescription: Earlier install\n---\n# ${id}\n`)
      writeFileSync(join(dir, '.meta.json'), JSON.stringify({ source: 'Curated' }))
    }

    const listed = listDesignSkills(root)
    expect(listed.curated.some((s) => s.id === 'anti-slop-ui' || s.id === 'a11y-wcag-aa')).toBe(false)
    for (const id of ['anti-slop-ui', 'a11y-wcag-aa'] as const) {
      const entry = listed.installed.find((s) => s.name === id)
      expect(entry?.source).toBe('Curated')
      expect(entry?.removable).toBe(true)
      removeDesignSkill(id, root)
      expect(existsSync(join(root, '.agents', 'skills', id))).toBe(false)
    }
  })

  test('skills API validates content-type, origin, and import mode', async () => {
    const badOrigin = new Request('http://localhost/api/design-system/skills', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ action: 'import', mode: 'paste', value: '# x' }),
    })
    expect((await postSkill(badOrigin)).status).toBe(403)

    const badCt = new Request('http://localhost/api/design-system/skills', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'hello',
    })
    expect((await postSkill(badCt)).status).toBe(415)

    const badMode = new Request('http://localhost/api/design-system/skills', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'import', mode: 'ftp', value: 'x' }),
    })
    expect((await postSkill(badMode)).status).toBe(400)
  })

  test('rules API rejects invalid category, severity, enforcement, and lintCode with 400', async () => {
    const makeReq = (body: unknown) =>
      new Request('http://localhost/api/design-system/rules', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })

    expect((await postRule(makeReq({ title: 'X', category: 'Bogus' }))).status).toBe(400)
    expect((await postRule(makeReq({ title: 'X', severity: 'critical' }))).status).toBe(400)
    expect((await postRule(makeReq({ title: 'X', enforcement: 'magic' }))).status).toBe(400)
    expect((await postRule(makeReq({ title: 'X', lintCode: '../bad' }))).status).toBe(400)

    const patchReq = new Request('http://localhost/api/design-system/rules', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'use-design-tokens-only', severity: 'invalid' }),
    })
    expect((await patchRule(patchReq)).status).toBe(400)
  })

  test('createComponentBoard validates name, scaffolds board, and registers in canvas.json', () => {
    const dir = makeTemp()
    writeFileSync(
      join(dir, 'canvas.json'),
      JSON.stringify({ version: 1, pages: [], overrides: { colors: {}, radius: {}, type: {} }, bindings: {} }),
    )
    const created = createComponentBoard({ name: 'StatusPill', title: 'Status pill' }, dir)
    expect(created.name).toBe('StatusPill')
    expect(created.pageId).toBe('design-system')
    expect(existsSync(join(dir, 'StatusPill.html'))).toBe(true)

    expect(() => createComponentBoard({ name: 'StatusPill' }, dir)).toThrow('already exists')
    expect(() => createComponentBoard({ name: '../Evil' }, dir)).toThrow('start with a letter')
  })

  test('dangling symlinks for SKILL.md and .meta.json are rejected without creating outside targets', async () => {
    const root = makeTemp()
    const outside = makeTemp()
    const missingA = join(outside, 'never-created-a.md')
    const missingB = join(outside, 'never-created-b.json')

    const dirA = join(root, '.agents', 'skills', 'dangle-skill')
    mkdirSync(dirA, { recursive: true })
    symlinkSync(missingA, join(dirA, 'SKILL.md'))
    await expect(
      importDesignSkill({ mode: 'paste', name: 'dangle-skill', value: '# x' }, root),
    ).rejects.toThrow('Symlinks')
    expect(existsSync(missingA)).toBe(false)

    const dirB = join(root, '.agents', 'skills', 'dangle-meta')
    mkdirSync(dirB, { recursive: true })
    symlinkSync(missingB, join(dirB, '.meta.json'))
    await expect(
      importDesignSkill({ mode: 'paste', name: 'dangle-meta', value: '# y' }, root),
    ).rejects.toThrow('Symlinks')
    expect(existsSync(missingB)).toBe(false)
  })

  test('createComponentBoard places valid x/y passing lintDesign and leaves no orphan HTML on malformed canvas.json', () => {
    const dir = makeTemp()
    const created = createComponentBoard({ name: 'MetricBadge', title: 'Metric badge' }, dir)
    const canvas = JSON.parse(readFileSync(join(dir, 'canvas.json'), 'utf8')) as {
      pages: Array<{ id: string; boards: Array<{ name: string; x: number; y: number }> }>
    }
    const page = canvas.pages.find((p) => p.id === created.pageId)
    const board = page?.boards.find((b) => b.name === 'MetricBadge')
    expect(typeof board?.x).toBe('number')
    expect(typeof board?.y).toBe('number')
    const lint = lintDesign(dir)
    expect(lint.problems.filter((p) => p.severity === 'error')).toEqual([])

    const badDir = makeTemp()
    writeFileSync(join(badDir, 'canvas.json'), '{broken', 'utf8')
    expect(() => createComponentBoard({ name: 'OrphanTest' }, badDir)).toThrow('Malformed')
    expect(existsSync(join(badDir, 'OrphanTest.html'))).toBe(false)
  })

  test('readDesignRules rejects invalid field types and duplicate IDs while preserving file', () => {
    const dir = makeTemp()
    const badDesc = JSON.stringify({
      version: 1,
      rules: [
        {
          id: 'r1',
          title: 'Rule 1',
          category: 'Tokens',
          severity: 'error',
          enforcement: 'agent-only',
          enabled: true,
          description: { not: 'a string' },
        },
      ],
    })
    writeFileSync(join(dir, 'rules.json'), badDesc, 'utf8')
    expect(() => readDesignRules(dir)).toThrow('Malformed')
    expect(readFileSync(join(dir, 'rules.json'), 'utf8')).toBe(badDesc)

    const dupIds = JSON.stringify({
      version: 1,
      rules: [
        { id: 'dup', title: 'A', category: 'Tokens', severity: 'error', enforcement: 'agent-only', enabled: true, description: 'a' },
        { id: 'dup', title: 'B', category: 'Tokens', severity: 'error', enforcement: 'agent-only', enabled: true, description: 'b' },
      ],
    })
    writeFileSync(join(dir, 'rules.json'), dupIds, 'utf8')
    expect(() => readDesignRules(dir)).toThrow('Malformed')
  })

  test('readBoundedJson and component POST return 413 on oversized payload before parsing', async () => {
    const bigBody = JSON.stringify({ name: 'A', pad: 'x'.repeat(300 * 1024) })
    const req = new Request('http://localhost/api/design-system/components', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: bigBody,
    })
    const res = await postComponent(req)
    expect(res.status).toBe(413)

    const bounded = await readBoundedJson(
      new Request('http://localhost/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'x'.repeat(1024),
      }),
      128,
    )
    expect(bounded.ok).toBe(false)
    if (!bounded.ok) expect(bounded.status).toBe(413)
  })

  test('createPinnedLookup handles both options.all array and scalar callback shapes', () => {
    const pinned = createPinnedLookup('93.184.216.34', 4)

    let allResult: unknown = null
    pinned('example.com', { all: true }, (_err, addr) => {
      allResult = addr
    })
    expect(allResult).toEqual([{ address: '93.184.216.34', family: 4 }])

    let scalarAddr: unknown = null
    let scalarFam: number | undefined
    pinned('example.com', {}, (_err, addr, fam) => {
      scalarAddr = addr
      scalarFam = fam
    })
    expect(scalarAddr).toBe('93.184.216.34')
    expect(scalarFam).toBe(4)
  })

  test('createComponentBoard rolls back written HTML if canvas.json persistence fails', () => {
    const dir = makeTemp()
    expect(() =>
      createComponentBoard({ name: 'RollbackCard', title: 'Rollback card' }, dir, () => {
        throw new Error('simulated disk full')
      }),
    ).toThrow('simulated disk full')
    expect(existsSync(join(dir, 'RollbackCard.html'))).toBe(false)
  })
})
