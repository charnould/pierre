import { expect, test } from 'bun:test'
import { existsSync, lstatSync, readlinkSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import { Glob } from 'bun'

const root = resolve(import.meta.dir, '../..')

const repoCodeDirs = [
  'desktop/src',
  'desktop/electron',
  'desktop/preload',
  'desktop/forge',
  'desktop/scripts',
  'desktop/test',
  'server/routes',
  'server/utils',
  'server/views',
  'server/scripts',
  'server/microvm',
  'server/tests',
  'server/assets/host',
  'server/assets/embed',
  'shared',
  'cli/src',
  'cli/tests',
  'etl',
  'config',
  'docs/site',
  'marketing/scripts'
] as const

const topLevelCodeFiles = [
  'server/app.ts',
  'server/serve.ts',
  'desktop/build.ts',
  'desktop/build-plugin.ts',
  'desktop/dev.ts',
  'desktop/forge.config.ts'
] as const

const kebabFilename = /^_?[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*\.(?:ts|tsx|css)$/

// Third-party library adapters that genuinely require Node Buffer (documented in server/AGENTS.md).
const bufferAllowlist = new Set(['server/utils/knowledge/parse-upload.ts'])

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

async function listProductionTsFiles(): Promise<string[]> {
  const files: string[] = [...topLevelCodeFiles]
  const scan = new Glob('**/*.{ts,tsx}')
  for (const dir of repoCodeDirs) {
    if (dir.endsWith('/tests') || dir.endsWith('/test')) continue
    const absDir = resolve(root, dir)
    for await (const rel of scan.scan({ cwd: absDir })) {
      if (rel.includes('node_modules/') || rel.endsWith('.test.ts') || rel.endsWith('.test.tsx')) {
        continue
      }
      files.push(`${dir}/${rel}`)
    }
  }
  return files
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

test('git index has zero case-insensitive path collisions', () => {
  const proc = Bun.spawnSync(['git', 'ls-files'], { cwd: root, stdout: 'pipe', stderr: 'pipe' })
  expect(proc.exitCode).toBe(0)
  const tracked = new TextDecoder()
    .decode(proc.stdout)
    .split('\n')
    .filter((line) => line.length > 0)
  const seen = new Map<string, string>()
  const collisions: string[] = []
  for (const file of tracked) {
    const lower = file.toLowerCase()
    const previous = seen.get(lower)
    if (previous) collisions.push(`${previous} <-> ${file}`)
    else seen.set(lower, file)
  }
  expect(collisions).toEqual([])
})

test('production TypeScript uses camelCase declarations, Bun-first APIs, React 19, and strict typing', async () => {
  const violations: string[] = []
  const topLevelSnakePattern =
    /^(?:export\s+)?(?:async\s+)?(?:function|const)\s+([a-z][a-z0-9]*_[a-z0-9_]+)\b/gm
  const localSnakePattern = /\b(?:const|let)\s+([a-z][a-z0-9]*_[a-z0-9_]+)\s*=/g
  const interfacePattern = /^\s*(?:export\s+)?interface\s+([A-Za-z0-9_]+)\b/gm
  const anonymousPropsPattern = /^\s*(?:export\s+)?type\s+Props\s*=/m
  const passthroughReexportPattern = /^\s*export\s+(?:\*|\{[^}]+\})\s+from\s+['"]/m

  for (const full of await listProductionTsFiles()) {
    const raw = await Bun.file(resolve(root, full)).text()
    const source = stripComments(raw)

    for (const match of source.matchAll(topLevelSnakePattern)) {
      violations.push(`${full}: identifier "${match[1]}" must use camelCase (see AGENTS.md).`)
    }

    for (const match of source.matchAll(localSnakePattern)) {
      violations.push(`${full}: local variable "${match[1]}" must use camelCase (see AGENTS.md).`)
    }

    if (!full.endsWith('.d.ts')) {
      for (const match of source.matchAll(interfacePattern)) {
        if (match[1] !== 'Window') {
          violations.push(`${full}: prefer "type ${match[1]}" over "interface ${match[1]}".`)
        }
      }
    }

    if (anonymousPropsPattern.test(source)) {
      violations.push(`${full}: use a named "<ComponentName>Props" type instead of "type Props".`)
    }

    if (
      full.startsWith('desktop/src/') &&
      full !== 'desktop/src/shared/lib/utils.ts' &&
      passthroughReexportPattern.test(source)
    ) {
      violations.push(`${full}: avoid pass-through re-exports; import canonical modules directly.`)
    }

    if (full.startsWith('server/routes/') && /\bc\.req\.json\s*\(/.test(source)) {
      violations.push(
        `${full}: use readJsonBody() or parseJsonBody() from server/utils/http-body.ts instead of c.req.json().`
      )
    }

    const isBunOnlyProd =
      full === 'server/app.ts' ||
      full === 'server/serve.ts' ||
      full.startsWith('server/routes/') ||
      full.startsWith('server/utils/') ||
      full.startsWith('shared/') ||
      full.startsWith('cli/src/') ||
      full.startsWith('etl/') ||
      full.startsWith('config/')
    if (isBunOnlyProd && /\bprocess\.(?:env|argv)\b/.test(source)) {
      violations.push(`${full}: prefer Bun.env / Bun.argv over process.env / process.argv.`)
    }

    if (/from\s+['"]node:crypto['"]/.test(source)) {
      violations.push(`${full}: do not import node:crypto; use Bun.CryptoHasher or Web Crypto.`)
    }

    if (
      !bufferAllowlist.has(full) &&
      (/from\s+['"]node:buffer['"]/.test(source) ||
        /\bnew\s+Buffer\b/.test(source) ||
        /\bBuffer\.(from|alloc|concat|isBuffer|byteLength)\b/.test(source))
    ) {
      violations.push(`${full}: avoid Node Buffer; prefer Uint8Array and Bun encodings.`)
    }

    if (/from\s+['"]zod\/v4['"]/.test(source)) {
      violations.push(`${full}: import from 'zod' directly instead of 'zod/v4'.`)
    }

    if (/\bas\s+any\b/.test(source)) {
      violations.push(`${full}: avoid "as any"; use strict types or unknown narrowing.`)
    }

    if (/@ts-(?:ignore|expect-error)\b/.test(raw)) {
      violations.push(`${full}: avoid @ts-ignore / @ts-expect-error suppressions.`)
    }

    if (full.startsWith('desktop/src/') && !full.startsWith('desktop/src/shared/components/ui/')) {
      if (/\bforwardRef\s*\(/.test(source)) {
        violations.push(`${full}: use React 19 ref props instead of forwardRef().`)
      }
      if (/\buseContext\s*\(/.test(source)) {
        violations.push(`${full}: use React 19 use(Context) instead of useContext().`)
      }
      if (/<[A-Z][A-Za-z0-9_]*\.Provider\b/.test(source)) {
        violations.push(`${full}: use <Context value={...}> instead of <Context.Provider>.`)
      }
      if (/\bReact\.(?:FC|FunctionComponent)\b/.test(source)) {
        violations.push(`${full}: type component props directly instead of React.FC.`)
      }
    }
  }

  expect(violations).toEqual([])
})

test('production TypeScript has zero runtime circular dependencies', async () => {
  const files = await listProductionTsFiles()
  const fileSet = new Set(files)
  const graph = new Map<string, string[]>()

  const resolveImport = (fromFile: string, specifier: string): string | null => {
    let base: string | null = null
    if (specifier.startsWith('@/')) {
      base = `desktop/src/${specifier.slice(2)}`
    } else if (specifier.startsWith('@pierre/shared/')) {
      base = `shared/${specifier.slice('@pierre/shared/'.length)}`
    } else if (specifier.startsWith('.')) {
      base = resolve(dirname(resolve(root, fromFile)), specifier).slice(root.length + 1)
    }
    if (!base) return null
    const stripped = base.replace(/\.(?:ts|tsx)$/, '')
    for (const candidate of [
      base,
      `${stripped}.ts`,
      `${stripped}.tsx`,
      `${stripped}/index.ts`,
      `${stripped}/index.tsx`
    ]) {
      if (fileSet.has(candidate)) return candidate
    }
    return null
  }

  // Matches static non-type value imports (`import ... from '...'` and `export ... from '...'`).
  const importPattern =
    /^\s*(?:import|export)\s+(?!type\b)(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/gm

  for (const file of files) {
    const source = stripComments(await Bun.file(resolve(root, file)).text())
    const edges: string[] = []
    for (const match of source.matchAll(importPattern)) {
      const specifier = match[1]
      if (!specifier) continue
      const target = resolveImport(file, specifier)
      if (target && target !== file) edges.push(target)
    }
    graph.set(file, edges)
  }

  // Tarjan strongly connected components
  let index = 0
  const indices = new Map<string, number>()
  const lowlink = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()
  const cycles: string[] = []

  const strongConnect = (node: string) => {
    indices.set(node, index)
    lowlink.set(node, index)
    index += 1
    stack.push(node)
    onStack.add(node)

    for (const next of graph.get(node) ?? []) {
      if (!indices.has(next)) {
        strongConnect(next)
        lowlink.set(node, Math.min(lowlink.get(node)!, lowlink.get(next)!))
      } else if (onStack.has(next)) {
        lowlink.set(node, Math.min(lowlink.get(node)!, indices.get(next)!))
      }
    }

    if (lowlink.get(node) === indices.get(node)) {
      const component: string[] = []
      while (true) {
        const member = stack.pop()!
        onStack.delete(member)
        component.push(member)
        if (member === node) break
      }
      if (component.length > 1) {
        cycles.push(component.toReversed().join(' -> '))
      }
    }
  }

  for (const node of files) {
    if (!indices.has(node)) strongConnect(node)
  }

  expect(cycles).toEqual([])
})

test('zero stale Better Auth or obsolete SQLite table tokens remain', async () => {
  const violations: string[] = []
  const obsoleteTables = [
    'activity_mentions',
    'activity_user_states',
    'communication_deliveries',
    'suivi_dossiers'
  ]
  const scan = new Glob('**/*.{ts,tsx}')

  for (const dir of repoCodeDirs) {
    const absDir = resolve(root, dir)
    for await (const rel of scan.scan({ cwd: absDir })) {
      if (rel.includes('node_modules/')) continue
      const full = `${dir}/${rel}`
      if (full === 'config/checks/repo-conventions.test.ts') continue
      const raw = await Bun.file(resolve(absDir, rel)).text()

      if (/better[- ]auth/i.test(raw)) {
        violations.push(`${full}: stale Better Auth reference.`)
      }
      if (!full.startsWith('server/utils/migrations/') && !full.includes('migrations.test.ts')) {
        for (const table of obsoleteTables) {
          if (new RegExp(`\\b${table}\\b`).test(raw)) {
            violations.push(`${full}: obsolete SQLite table token "${table}".`)
          }
        }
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

test('governance contracts: package scripts, CLAUDE.md symlinks, and relative doc links', async () => {
  const rootPkg = (await Bun.file(resolve(root, 'package.json')).json()) as {
    scripts?: Record<string, string>
  }
  for (const forbidden of ['fmt', 'lint', 'check']) {
    expect(rootPkg.scripts?.[forbidden]).toBeUndefined()
  }

  const desktopClaude = resolve(root, 'desktop/CLAUDE.md')
  expect(lstatSync(desktopClaude).isSymbolicLink()).toBe(true)
  expect(readlinkSync(desktopClaude)).toBe('./AGENTS.md')

  const docsToCheck = [
    'AGENTS.md',
    'server/AGENTS.md',
    'desktop/AGENTS.md',
    'README.md',
    'etl/README.md',
    'marketing/README.md',
    'marketing/campaigns/001-carl-launch/README.md',
    'marketing/campaigns/002-core-data-hlm/README.md'
  ]
  const broken: string[] = []
  for (const relDoc of docsToCheck) {
    const absDoc = resolve(root, relDoc)
    const content = await Bun.file(absDoc).text()
    for (const match of content.matchAll(/\]\(([^)]+)\)/g)) {
      const target = match[1]?.split('#')[0]?.trim() ?? ''
      if (
        !target ||
        target.startsWith('http://') ||
        target.startsWith('https://') ||
        target.startsWith('mailto:')
      ) {
        continue
      }
      if (!existsSync(resolve(dirname(absDoc), target))) {
        broken.push(`${relDoc} -> ${target}`)
      }
    }
  }
  expect(broken).toEqual([])
})

test('production server code never imports from server/scripts/', async () => {
  const prodServerFiles = (await listProductionTsFiles()).filter(
    (file) =>
      file === 'server/app.ts' ||
      file === 'server/serve.ts' ||
      file.startsWith('server/routes/') ||
      file.startsWith('server/utils/') ||
      file.startsWith('server/views/')
  )
  const importPattern = /(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g
  const violations: string[] = []

  for (const rel of prodServerFiles) {
    const abs = resolve(root, rel)
    const stripped = stripComments(await Bun.file(abs).text())
    for (const match of stripped.matchAll(importPattern)) {
      const specifier = match[1] ?? ''
      if (!specifier.startsWith('.')) continue
      const target = resolve(dirname(abs), specifier)
      if (
        target.startsWith(`${resolve(root, 'server/scripts')}/`) ||
        target === resolve(root, 'server/scripts')
      ) {
        violations.push(`${rel} imports ${specifier}`)
      }
    }
  }

  expect(violations).toEqual([])
})
