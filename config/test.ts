import { appendFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dir, '..')
const EMPTY_CONFIG = join(ROOT, 'config/root-tests/child.bunfig.toml')
const COVERAGE_RULE_RE = /^-+\|-+\|-+\|-+$/

type Suite = {
  cwd: string
  config?: string
  args: readonly string[]
}

const SUITES = {
  config: {
    cwd: join(ROOT, 'config'),
    config: EMPTY_CONFIG,
    args: ['test', '--randomize', 'release.test.ts']
  },
  shared: { cwd: join(ROOT, 'shared'), config: EMPTY_CONFIG, args: ['test', '--randomize'] },
  cli: {
    cwd: join(ROOT, 'cli'),
    config: EMPTY_CONFIG,
    args: ['test', '--randomize', 'tests']
  },
  etl: { cwd: join(ROOT, 'etl'), config: EMPTY_CONFIG, args: ['test', '--randomize'] },
  server: {
    cwd: join(ROOT, 'server'),
    config: EMPTY_CONFIG,
    args: ['test', '--randomize', '--max-concurrency', '1', 'tests/unit']
  },
  desktop: {
    cwd: join(ROOT, 'desktop'),
    config: join(ROOT, 'desktop/bunfig.toml'),
    args: ['test', '--randomize']
  },
  e2e: { cwd: ROOT, args: ['server/tests/e2e/run.ts'] }
} as const satisfies Record<string, Suite>

type SuiteName = keyof typeof SUITES

const GROUPS = {
  core: ['config', 'shared', 'cli', 'etl'],
  server: ['server'],
  desktop: ['desktop'],
  e2e: ['e2e'],
  unit: ['config', 'shared', 'cli', 'etl', 'server', 'desktop'],
  all: ['config', 'shared', 'cli', 'etl', 'server', 'desktop', 'e2e']
} as const satisfies Record<string, readonly SuiteName[]>

/** Suites executed by root `bun test` (excludes `config` itself and browser `e2e`). */
export const ROOT_SUITES: readonly SuiteName[] = GROUPS.all.filter(
  (name) => name !== 'config' && name !== 'e2e'
)

type RunSuitesOptions = {
  coverage?: boolean
}

function extractCoverageTable(output: string): string | null {
  const lines = Bun.stripANSI(output).split('\n')
  const start = lines.findIndex((line) => COVERAGE_RULE_RE.test(line.trim()))
  if (start === -1) return null
  const end = lines.findLastIndex((line) => COVERAGE_RULE_RE.test(line.trim()))
  if (end <= start) return null
  return lines.slice(start, end + 1).join('\n')
}

async function readAndForward(
  stream: ReadableStream<Uint8Array<ArrayBuffer>>,
  target: NodeJS.WriteStream
): Promise<string> {
  const decoder = new TextDecoder()
  let text = ''
  for await (const chunk of stream) {
    target.write(chunk)
    text += decoder.decode(chunk, { stream: true })
  }
  text += decoder.decode()
  return text
}

async function appendCoverageSummary(name: SuiteName, stderr: string): Promise<void> {
  const summaryPath = Bun.env['GITHUB_STEP_SUMMARY']
  if (!summaryPath) return
  const table = extractCoverageTable(stderr)
  if (!table) return
  await appendFile(summaryPath, `### Coverage · ${name}\n\n\`\`\`text\n${table}\n\`\`\`\n\n`)
}

async function runOneSuite(
  name: SuiteName,
  inheritOutput: boolean,
  coverage: boolean
): Promise<void> {
  const suite: Suite = SUITES[name]
  const suiteCoverage = coverage && name !== 'e2e'
  const args = suiteCoverage ? [...suite.args, '--coverage'] : suite.args
  const cmd = suite.config
    ? [process.execPath, `--config=${suite.config}`, ...args]
    : [process.execPath, ...args]
  const recordSummary = suiteCoverage && Boolean(Bun.env['GITHUB_STEP_SUMMARY'])
  const child = Bun.spawn({
    cmd,
    cwd: suite.cwd,
    env: { ...Bun.env, TZ: 'Europe/Paris' },
    stdout: inheritOutput ? 'inherit' : 'pipe',
    stderr: inheritOutput && !recordSummary ? 'inherit' : 'pipe'
  })

  let stderr: string
  let exitCode: number
  if (inheritOutput) {
    const [code, capturedStderr] = await Promise.all([
      child.exited,
      recordSummary && child.stderr
        ? readAndForward(child.stderr, process.stderr)
        : Promise.resolve('')
    ])
    exitCode = code
    stderr = capturedStderr
  } else {
    const [code, stdout, capturedStderr] = await Promise.all([
      child.exited,
      child.stdout ? new Response(child.stdout).text() : Promise.resolve(''),
      child.stderr ? new Response(child.stderr).text() : Promise.resolve('')
    ])
    exitCode = code
    stderr = capturedStderr
    console.log(`\n=== ${name} ===`)
    if (stdout) process.stdout.write(stdout)
    if (stderr) process.stderr.write(stderr)
  }

  if (recordSummary) await appendCoverageSummary(name, stderr)
  if (exitCode !== 0) throw new Error(`${name} suite failed with exit code ${exitCode}`)
}

export async function runSuites(
  names: readonly SuiteName[],
  options: RunSuitesOptions = {}
): Promise<void> {
  const coverage = options.coverage ?? false
  if (names.length <= 1) {
    for (const name of names) {
      console.log(`\n=== ${name} ===`)
      await runOneSuite(name, true, coverage)
    }
    return
  }
  const parallel = names.filter((name) => name !== 'e2e')
  const serial = names.filter((name) => name === 'e2e')
  if (parallel.length > 0) {
    const results = await Promise.allSettled(
      parallel.map((name) => runOneSuite(name, false, coverage))
    )
    const failures = results
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      .map((result) =>
        result.reason instanceof Error ? result.reason.message : String(result.reason)
      )
    if (failures.length > 0) throw new Error(failures.join('\n'))
  }
  for (const name of serial) {
    console.log(`\n=== ${name} ===`)
    await runOneSuite(name, true, coverage)
  }
}

if (import.meta.main) {
  const cliArgs = Bun.argv.slice(2)
  const coverage = cliArgs.includes('--coverage')
  const positional = cliArgs.filter((arg) => arg !== '--coverage')
  const group = positional[0]
  if (positional.length !== 1 || !group || !(group in GROUPS)) {
    console.error(`Usage: bun config/test.ts <${Object.keys(GROUPS).join('|')}> [--coverage]`)
    process.exit(1)
  }
  try {
    await runSuites(GROUPS[group as keyof typeof GROUPS], { coverage })
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
