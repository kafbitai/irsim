import type { NextConfig } from 'next'

export const devOriginHost = (value: string | undefined): string | null => {
  const host = value?.trim()
  if (!host) return null
  try {
    return new URL(host.includes('://') ? host : `http://${host}`).hostname
  } catch {
    return null
  }
}

const publicHost = devOriginHost(process.env.IRSIM_PUBLIC_HOST)

const config: NextConfig = {
  allowedDevOrigins: publicHost ? [publicHost] : [],
  output: 'standalone',
  // The board check sends the source of axe-core to the browser, so the file must stay as it was published.
  serverExternalPackages: ['axe-core'],
  outputFileTracingExcludes: {
    '*': [
      './src/**',
      './tests/**',
      './test-setup/**',
      './scripts/**',
      './*.json',
      './*.toml',
      './bun.lock',
      './*.ts',
      './*.mjs',
      './tsconfig.tsbuildinfo',
    ],
  },
  // The board check loads playwright-core with a dynamic import, which the tracer does not follow.
  outputFileTracingIncludes: {
    '/api/**/check': [
      './node_modules/playwright-core/**',
      './node_modules/axe-core/LICENSE',
      './node_modules/axe-core/LICENSE-3RD-PARTY.txt',
    ],
    '/api/browser': ['./node_modules/playwright-core/**'],
    '/api/changes/heat': ['./node_modules/playwright-core/**'],
    '/api/thumbs/**': ['./node_modules/playwright-core/**'],
    '/api/thumbs': ['./node_modules/playwright-core/**'],
  },
  // A board has an origin of its own, and the browser loads a module for it only with this header.
  headers: async () => [
    { source: '/runtime/:path*', headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }] },
  ],
  reactStrictMode: true,
  // Next writes AGENTS.md and CLAUDE.md next to the config; this package is a dev tool with no
  // agent instructions of its own, and the files are noise in every diff.
  agentRules: false,
}

export default config
