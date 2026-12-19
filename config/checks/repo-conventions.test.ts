import { expect, test } from 'bun:test'
import { resolve } from 'node:path'

import { Glob } from 'bun'

const root = resolve(import.meta.dir, '../..')

const repoCodeDirs = [
  'desktop/src',
  'desktop/electron',
  'desktop/preload',
  'desktop/test',
  'server/routes',
  'server/utils',
  'server/tests',
  'server/assets/host',
  'server/assets/embed',
  'shared',
  'cli/src',
  'cli/tests',
  'etl',
  'config',
  'marketing/scripts'
] as const

const kebabFilename = /^_?[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*\.(?:ts|tsx|css)$/

// Third-party library adapters that genuinely require Node Buffer (documented in server/AGENTS.md).
const bufferAllowlist = new Set(['server/utils/knowledge/parse-upload.ts'])

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

test('monorepo uses strict kebab-case filenames and canonical desktop layout', async () => {
  const violations: string[] = []
  const scan = new Glob('**/*.{ts,tsx,css}')

  for (const dir of repoCodeDirs) {
    const absDir = resolve(root, dir)
    for await (const rel of scan.scan({ cwd: absDir })) {
      if (rel.includes('node_modules/')) continue
      const full = `${dir}/${rel}`
      const base = rel.split('/').pop() ?? ''

      if (!kebabFilename.test(base)) {
        violations.push(`${full}: filename must be strictly kebab-case.`)
      }

      if (
        dir === 'desktop/src' &&
        base.startsWith('use-') &&
        !rel.includes('/hooks/') &&
        !rel.startsWith('hooks/')
      ) {
        violations.push(
          `${full}: hook files (use-*) must live in shared/hooks/ or features/<name>/hooks/.`
        )
      }

      if (dir === 'desktop/src' && /^features\/[^/]+\/index\.ts$/.test(rel)) {
        violations.push(
          `${full}: do not add pass-through index.ts barrels in desktop/src/features/.`
        )
      }
    }
  }

  expect(violations).toEqual([])
})

test('production TypeScript uses camelCase exports, Bun-first APIs, and strict typing', async () => {
  const violations: string[] = []
  const scan = new Glob('**/*.{ts,tsx}')
  const snakeExportPattern =
    /^export\s+(?:async\s+)?(?:function|const)\s+([a-z][a-z0-9]*_[a-z0-9_]+)\b/gm

  for (const dir of repoCodeDirs) {
    if (dir.endsWith('/tests') || dir.endsWith('/test')) continue
    const absDir = resolve(root, dir)
    for await (const rel of scan.scan({ cwd: absDir })) {
      if (rel.includes('node_modules/') || rel.endsWith('.test.ts') || rel.endsWith('.test.tsx')) {
        continue
      }
      const full = `${dir}/${rel}`
      const raw = await Bun.file(resolve(absDir, rel)).text()
      const source = stripComments(raw)

      for (const match of source.matchAll(snakeExportPattern)) {
        violations.push(
          `${full}: exported identifier "${match[1]}" must use camelCase (see AGENTS.md).`
        )
      }

      if (/from\s+['"]node:crypto['"]/.test(source)) {
        violations.push(`${full}: do not import node:crypto; use Bun.CryptoHasher or Web Crypto.`)
      }

      if (
        !bufferAllowlist.has(full) &&
        /\bBuffer\.(from|alloc|concat|isBuffer|byteLength)\b/.test(source)
      ) {
        violations.push(`${full}: avoid Node Buffer; prefer Uint8Array and Bun encodings.`)
      }

      if (/\bas\s+any\b/.test(source)) {
        violations.push(`${full}: avoid "as any"; use strict types or unknown narrowing.`)
      }

      if (/@ts-(?:ignore|expect-error)\b/.test(raw)) {
        violations.push(`${full}: avoid @ts-ignore / @ts-expect-error suppressions.`)
      }
    }
  }

  expect(violations).toEqual([])
})

test('bunfig.toml desktop lint overrides match real files', async () => {
  const toml = await Bun.file(resolve(root, 'bunfig.toml')).text()
  const desktopSrc = resolve(root, 'desktop/src')
  const patterns = [...toml.matchAll(/"(\*\*\/src\/[^"]+)"/g)]
    .map((match) => match[1])
    .filter((pattern): pattern is string => Boolean(pattern))
  const stale: string[] = []

  for (const pattern of patterns) {
    const rel = pattern.replace(/^\*\*\/src\//, '')
    let matched = false
    for await (const _ of new Glob(rel).scan({ cwd: desktopSrc })) {
      matched = true
      break
    }
    if (!matched) stale.push(pattern)
  }

  expect(stale).toEqual([])
})
