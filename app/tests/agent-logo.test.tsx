import { describe, expect, it } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { AgentLogo } from '../src/ui/agent-logo'

describe('AgentLogo', () => {
  it('renders SVG logo marks instead of letter monograms for Claude Code and Codex', () => {
    const claude = renderToStaticMarkup(<AgentLogo agent="claude-code" />)
    expect(claude).toContain('<svg')
    expect(claude).toContain('fill="#D97757"')
    expect(claude).not.toContain('>CC<')

    const codex = renderToStaticMarkup(<AgentLogo agent="codex" />)
    expect(codex).toContain('<svg')
    expect(codex).toContain('linearGradient')
    expect(codex).not.toContain('>Cx<')
  })

  it('uses the terminal SVG fallback for Antigravity and other agents without a logo asset', () => {
    const ag = renderToStaticMarkup(<AgentLogo agent="antigravity" />)
    expect(ag).toContain('<svg')
    expect(ag).not.toContain('>Ag<')

    const other = renderToStaticMarkup(<AgentLogo agent="other" />)
    expect(other).toContain('<svg')
    expect(other).toContain('m4 17 6-6-6-6')
  })

  it('keeps published SVG logos for OpenCode, Pi, and Command Code', () => {
    for (const agent of ['opencode', 'pi', 'command-code'] as const) {
      const html = renderToStaticMarkup(<AgentLogo agent={agent} />)
      expect(html).toContain('<svg')
    }
  })

  it('respects custom size props', () => {
    const html = renderToStaticMarkup(<AgentLogo agent="claude-code" size={14} />)
    expect(html).toContain('width="14"')
    expect(html).toContain('height="14"')
  })
})
