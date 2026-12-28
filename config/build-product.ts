import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

type BuildProduct = 'server' | 'cli' | 'otto'

const ROOT = resolve(import.meta.dir, '..')

function run(cmd: string[], cwd = ROOT): string {
  const result = Bun.spawnSync({
    cmd,
    cwd,
    env: Bun.env,
    stderr: 'pipe',
    stdout: 'pipe'
  })
  const stdout = new TextDecoder().decode(result.stdout)
  const stderr = new TextDecoder().decode(result.stderr)
  if (result.exitCode !== 0) {
    const details = [stderr.trim(), stdout.trim()].filter(Boolean).join('\n')
    throw new Error(`Command failed (${result.exitCode}): ${cmd.join(' ')}\n${details}`)
  }
  return stdout.trim()
}

async function readVersion(packagePath: string): Promise<string> {
  const pkg = (await Bun.file(join(ROOT, packagePath)).json()) as {
    version?: unknown
  }
  if (typeof pkg.version !== 'string' || !pkg.version) {
    throw new Error(`Missing version in ${packagePath}`)
  }
  return pkg.version
}

function assertVersion(binaryPath: string, expected: string) {
  const actual = run([binaryPath, '--version'])
  if (actual !== expected) {
    throw new Error(`Unexpected version for ${binaryPath}: got ${actual}, expected ${expected}`)
  }
}

async function collectDirectoryEntries(
  dir: string,
  prefix: string,
  entries: Record<string, Uint8Array>
) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    const archivePath = `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      await collectDirectoryEntries(full, archivePath, entries)
    } else if (entry.isFile()) {
      entries[archivePath] = await Bun.file(full).bytes()
    }
  }
}

async function packageLinuxServerLibs(serverDir: string, outDir: string) {
  const onnxDir = dirname(Bun.resolveSync('onnxruntime-node/package.json', serverDir))
  const onnxSource = join(onnxDir, 'bin', 'napi-v6', 'linux', 'x64', 'libonnxruntime.so.1')
  const onnxTarget = join(outDir, 'libonnxruntime.so.1')
  copyFileSync(onnxSource, onnxTarget)
  chmodSync(onnxTarget, 0o644)

  const transcribeDir = dirname(
    Bun.resolveSync('@transcribe-cpp/linux-x64-cpu-vulkan/package.json', serverDir)
  )
  const archiveEntries: Record<string, Uint8Array> = {}
  for (const entry of readdirSync(transcribeDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.so') && entry.name !== 'libggml-vulkan.so') {
      archiveEntries[`transcribe/${entry.name}`] = await Bun.file(
        join(transcribeDir, entry.name)
      ).bytes()
    }
  }
  const licensesDir = join(transcribeDir, 'licenses')
  if (existsSync(licensesDir)) {
    await collectDirectoryEntries(licensesDir, 'transcribe/licenses', archiveEntries)
  }
  if (Object.keys(archiveEntries).length === 0) {
    throw new Error(`No shared libraries found in ${transcribeDir}`)
  }
  const transcribeTarget = join(outDir, 'libtranscribe.tar.gz')
  const archiveBytes = await new Bun.Archive(archiveEntries, {
    compress: 'gzip'
  }).bytes()
  await Bun.write(transcribeTarget, archiveBytes)
  chmodSync(transcribeTarget, 0o644)
}

async function buildServer(outDir: string) {
  const serverDir = join(ROOT, 'server')
  const knowledgeSrc = join(ROOT, 'docs', 'public', 'core-intelligence-hlm', 'knowledge')
  const knowledgeDest = join(serverDir, 'knowledge')

  if (existsSync(knowledgeDest)) {
    throw new Error(`Unexpected existing ${knowledgeDest}`)
  }

  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  const binaryPath = join(outDir, 'pierre')

  cpSync(knowledgeSrc, knowledgeDest, { recursive: true })
  try {
    run(
      [
        process.execPath,
        'compile',
        '--trim',
        '--no-compile-autoload-dotenv',
        '--no-compile-autoload-bunfig',
        '--asset',
        './assets',
        '--asset',
        './knowledge',
        './serve.ts',
        '--outfile',
        binaryPath
      ],
      serverDir
    )
  } finally {
    rmSync(knowledgeDest, { recursive: true, force: true })
  }

  chmodSync(binaryPath, 0o755)
  if (process.platform === 'linux' && process.arch === 'x64') {
    await packageLinuxServerLibs(serverDir, outDir)
  } else {
    console.log(
      `Skipping Linux x64 native library bundling on ${process.platform}/${process.arch}.`
    )
  }

  const version = await readVersion('server/package.json')
  assertVersion(binaryPath, `server-${version}`)
}

async function buildCli(outDir: string) {
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    throw new Error(
      `Unsupported CLI target platform: ${process.platform}/${process.arch} (expected linux/x64)`
    )
  }
  mkdirSync(outDir, { recursive: true })
  const binaryPath = join(outDir, 'pierre-cli-linux-x64')
  run([
    process.execPath,
    'compile',
    '--trim',
    '--no-compile-autoload-dotenv',
    'cli/src/main.ts',
    '--outfile',
    binaryPath
  ])
  chmodSync(binaryPath, 0o755)

  const version = await readVersion('cli/package.json')
  assertVersion(binaryPath, `cli-${version}`)
}

function ottoAssetName(): string {
  if (process.platform === 'linux' && process.arch === 'x64') return 'otto-linux-x64'
  if (process.platform === 'linux' && process.arch === 'arm64') return 'otto-linux-arm64'
  if (process.platform === 'darwin' && process.arch === 'arm64') return 'otto-macos-arm64'
  if (process.platform === 'win32' && process.arch === 'x64') return 'otto-windows-x64.exe'
  throw new Error(`Unsupported OTTO host platform: ${process.platform}/${process.arch}`)
}

async function buildOtto(outDir: string) {
  mkdirSync(outDir, { recursive: true })
  const binaryPath = join(outDir, ottoAssetName())
  run([
    process.execPath,
    'compile',
    '--trim',
    '--no-compile-autoload-dotenv',
    'etl/cli.ts',
    '--outfile',
    binaryPath
  ])
  if (process.platform !== 'win32') chmodSync(binaryPath, 0o755)

  const version = await readVersion('etl/package.json')
  assertVersion(binaryPath, `otto-${version}`)

  const smokeDir = mkdtempSync(join(tmpdir(), 'pierre-otto-smoke-'))
  try {
    const zipPath = join(smokeDir, 'smoke.zip')
    const sqlitePath = join(smokeDir, 'smoke.sqlite')
    run([binaryPath, 'demo', zipPath])
    run([binaryPath, 'demo', sqlitePath])
    run([binaryPath, 'audit', zipPath, '--strict'])
    run([binaryPath, 'audit', sqlitePath, '--strict'])
  } finally {
    rmSync(smokeDir, { recursive: true, force: true })
  }
}

function productFor(value: string | undefined): BuildProduct {
  if (value === 'server' || value === 'cli' || value === 'otto') return value
  throw new Error('usage: bun config/build-product.ts <server|cli|otto> <outdir>')
}

async function main() {
  const [rawProduct, rawOutDir, ...rest] = Bun.argv.slice(2)
  if (!rawOutDir || rest.length > 0) {
    throw new Error('usage: bun config/build-product.ts <server|cli|otto> <outdir>')
  }
  const product = productFor(rawProduct)
  const outDir = resolve(rawOutDir)
  if (product === 'server') await buildServer(outDir)
  else if (product === 'cli') await buildCli(outDir)
  else await buildOtto(outDir)
}

if (import.meta.main) await main()
