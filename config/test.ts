import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dir, '..')
const EMPTY_CONFIG = join(ROOT, 'config/root-tests/child.bunfig.toml')

type Suite = {
  cwd: string
  config?: string
  args: readonly string[]
}

const SUITES = {
  config: {
    cwd: join(ROOT, 'config'),
    config: EMPTY_CONFIG,
    args: ['test', 'release.test.ts']
  },
  shared: { cwd: join(ROOT, 'shared'), config: EMPTY_CONFIG, args: ['test'] },
  cli: {
    cwd: join(ROOT, 'cli'),
    config: EMPTY_CONFIG,
    args: ['test', 'tests']
  },
  etl: { cwd: join(ROOT, 'etl'), config: EMPTY_CONFIG, args: ['test'] },
  server: {
    cwd: join(ROOT, 'server'),
    config: EMPTY_CONFIG,
    args: ['test', '--max-concurrency', '1', 'unit']
  },
  desktop: {
    cwd: join(ROOT, 'desktop'),
    config: join(ROOT, 'desktop/bunfig.toml'),
    args: ['test']
  },
  e2e: { cwd: ROOT, args: ['server/tests/e2e/run.ts'] }
} as const satisfies Record<string, Suite>

type SuiteName = keyof typeof SUITES

const GROUPS = {
  core: ['config', 'shared', 'cli', 'etl'],
  server: ['server'],
  desktop: ['desktop'],
  e2e: ['e2e'],
  all: ['config', 'shared', 'cli', 'etl', 'server', 'desktop', 'e2e']
} as const satisfies Record<string, readonly SuiteName[]>

/** Suites executed by root `bun test` (excludes `config` itself and browser `e2e`). */
export const ROOT_SUITES: readonly SuiteName[] = GROUPS.all.filter(
  (name) => name !== 'config' && name !== 'e2e'
)

async function runOneSuite(name: SuiteName, inheritOutput: boolean): Promise<void> {
  const suite: Suite = SUITES[name]
  const cmd = suite.config
    ? [process.execPath, `--config=${suite.config}`, ...suite.args]
    : [process.execPath, ...suite.args]
  const child = Bun.spawn({
    cmd,
    cwd: suite.cwd,
    env: { ...Bun.env, TZ: 'Europe/Paris' },
    stdout: inheritOutput ? 'inherit' : 'pipe',
    stderr: inheritOutput ? 'inherit' : 'pipe'
  })
  const [exitCode, stdout, stderr] = inheritOutput
    ? [await child.exited, '', '']
    : await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text()
      ])
  if (!inheritOutput) {
    console.log(`\n=== ${name} ===`)
    if (stdout) process.stdout.write(stdout)
    if (stderr) process.stderr.write(stderr)
  }
  if (exitCode !== 0) throw new Error(`${name} suite failed with exit code ${exitCode}`)
}

export async function runSuites(names: readonly SuiteName[]): Promise<void> {
  if (names.length <= 1) {
    for (const name of names) {
      console.log(`\n=== ${name} ===`)
      await runOneSuite(name, true)
    }
    return
  }
  const parallel = names.filter((name) => name !== 'e2e')
  const serial = names.filter((name) => name === 'e2e')
  if (parallel.length > 0) {
    await Promise.all(parallel.map((name) => runOneSuite(name, false)))
  }
  for (const name of serial) {
    console.log(`\n=== ${name} ===`)
    await runOneSuite(name, true)
  }
}

if (import.meta.main) {
  const group = Bun.argv[2]
  if (!group || !(group in GROUPS)) {
    console.error(`Usage: bun config/test.ts <${Object.keys(GROUPS).join('|')}>`)
    process.exit(1)
  }
  try {
    await runSuites(GROUPS[group as keyof typeof GROUPS])
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
