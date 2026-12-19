import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'

import microvmVersions from '../../server/microvm/versions.json' with { type: 'json' }
import { MODEL_SPECS } from '../../shared/models.ts'
import { TRANSCRIBE_ARCHIVE } from '../src/lib/server-bundle.ts'
import {
  type CommandResult,
  type Context,
  createRuntime,
  type RuntimeOverrides,
  type SpawnOptions
} from '../src/lib/system.ts'
import { CLI_VERSION } from '../src/version.ts'

export const SMOLVM_VERSION = microvmVersions.smolvm.version

export const configuredText = (changes: Record<string, string> = {}) =>
  [
    `HOST=${changes['HOST'] ?? 'example.org'}`,
    `AUTH_PASSWORD=${changes['AUTH_PASSWORD'] ?? 'password-1234'}`,
    `AUTH_SECRET=${changes['AUTH_SECRET'] ?? 'ab'.repeat(32)}`,
    `OTTO_TOKEN=${changes['OTTO_TOKEN'] ?? 'cd'.repeat(32)}`,
    `PUBLIC_CHAT_PER_MINUTE=${changes['PUBLIC_CHAT_PER_MINUTE'] ?? '600'}`,
    `SMOLVM_MAX_ACTIVE=${changes['SMOLVM_MAX_ACTIVE'] ?? '96'}`,
    `SMOLVM_POOL_SIZE=${changes['SMOLVM_POOL_SIZE'] ?? '4'}`,
    `SMOLVM_CPUS=${changes['SMOLVM_CPUS'] ?? '2'}`,
    `SMOLVM_MEMORY_MIB=${changes['SMOLVM_MEMORY_MIB'] ?? '512'}`,
    ''
  ].join('\n')

export const writeExe = async (path: string, body: string) => {
  await writeFile(path, body)
  await chmod(path, 0o755)
}

export async function tempRoot(prefix: string) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  await mkdir(join(root, 'home'), { recursive: true })
  const smolvmRelease = join(root, 'smolvm-runtime', 'releases', SMOLVM_VERSION)
  await mkdir(smolvmRelease, { recursive: true })
  await writeExe(join(smolvmRelease, 'smolvm'), `#!/bin/sh\necho "smolvm ${SMOLVM_VERSION}"\n`)
  const smolvm = await Bun.file(join(smolvmRelease, 'smolvm')).arrayBuffer()
  const digest = new Bun.CryptoHasher('sha256').update(smolvm).digest('hex')
  await writeFile(join(smolvmRelease, 'checksums.txt'), `${digest}  smolvm\n`)
  await symlink(smolvmRelease, join(root, 'smolvm-runtime', 'current'))
  await symlink(join(root, 'smolvm-runtime', 'current', 'smolvm'), join(root, 'smolvm'))
  return root
}

export async function writeServerBundle(root: string, tag: string, version = tag): Promise<string> {
  const serverRoot = join(root, 'home', 'server')
  const release = join(serverRoot, 'releases', tag)
  await mkdir(release, { recursive: true })
  await writeExe(join(release, 'pierre'), `#!/bin/sh\necho ${version}\n`)
  await writeFile(join(release, 'libonnxruntime.so.1'), 'library')
  await writeFile(join(release, 'pierre-linux-amd64.smolmachine'), 'microvm')
  await writeTranscribeArchive(release)
  await symlink(release, join(serverRoot, 'current'))
  return release
}

export async function writeTranscribeArchive(directory: string) {
  const stage = await mkdtemp(join(tmpdir(), 'pierre-transcribe-'))
  await mkdir(join(stage, 'transcribe'), { recursive: true })
  await writeFile(join(stage, 'transcribe', 'libtranscribe.so'), 'library')
  const archive = join(directory, TRANSCRIBE_ARCHIVE)
  const tar = Bun.spawn(['tar', '-czf', archive, '-C', stage, 'transcribe'], {
    stdout: 'ignore',
    stderr: 'pipe'
  })
  if ((await tar.exited) !== 0) {
    throw new Error(await new Response(tar.stderr).text())
  }
}

export async function writeSpeechModel(directory: string) {
  const name = MODEL_SPECS.speech.asset
  await writeFile(join(directory, name), name)
  await recordChecksum(directory, name)
}

export async function recordChecksum(directory: string, name: string) {
  const digest = createHash('sha256')
    .update(await readFile(join(directory, name)))
    .digest('hex')
  const file = join(directory, 'checksums.txt')
  const kept = existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => {
          const label = line.trim().split(/\s+/)[1]?.replace(/^\*/, '')
          return label && label !== name
        })
    : []
  kept.push(`${digest}  ${name}`)
  await writeFile(file, `${kept.join('\n')}\n`)
}

function storedZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name)
    const checksum = crc32(file.data)
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(file.data.length, 18)
    local.writeUInt32LE(file.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    name.copy(local, 30)
    locals.push(local, file.data)
    const central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(checksum, 16)
    central.writeUInt32LE(file.data.length, 20)
    central.writeUInt32LE(file.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    name.copy(central, 46)
    centrals.push(central)
    offset += local.length + file.data.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

export async function writeCarlZip(directory: string) {
  const files = MODEL_SPECS.carl.files.map((name) => ({ name, data: Buffer.from(name) }))
  await writeFile(join(directory, 'model.zip'), storedZip(files))
  await recordChecksum(directory, 'model.zip')
}

export async function writeMarioZip(directory: string) {
  const files = MODEL_SPECS.mario.files.map((name) => ({ name, data: Buffer.from(name) }))
  await writeFile(join(directory, 'model.zip'), storedZip(files))
  await recordChecksum(directory, 'model.zip')
}

export function testContext(root: string, overrides: RuntimeOverrides = {}) {
  let out = ''
  let err = ''
  const calls: Array<{ command: string; args: string[]; options?: SpawnOptions }> = []
  const env = {
    NO_COLOR: '1',
    COLUMNS: '100',
    PIERRE_HOME_DIR: join(root, 'home'),
    PIERRE_LOCK_FILE: join(root, 'pierre.lock'),
    PIERRE_ENV_FILE: join(root, 'pierre.env'),
    PIERRE_INSTALL_LOG: join(root, 'install.log'),
    PIERRE_ASSET_SOURCE_FILE: join(root, 'asset-source'),
    PIERRE_CMD: join(root, 'pierre'),
    PIERRE_UNIT_DIR: root,
    PIERRE_CADDY_FILE: join(root, 'Caddyfile'),
    PIERRE_CADDY_KEY_FILE: join(root, 'caddy-key.gpg'),
    PIERRE_CADDY_OWNER_FILE: join(root, 'caddy-owned'),
    PIERRE_CADDY_SOURCE_FILE: join(root, 'caddy-source.list'),
    PIERRE_SMOLVM_BIN: join(root, 'smolvm'),
    PIERRE_SMOLVM_HOME: join(root, 'smolvm-home'),
    PIERRE_SMOLVM_ROOT: join(root, 'smolvm-runtime'),
    ...overrides.env
  }
  const runtime = createRuntime({
    tty: false,
    canPrompt: false,
    columns: 100,
    uid: () => 0,
    arch: () => 'x86_64',
    kvm: () => true,
    writeOut: (text) => {
      out += text
    },
    writeErr: (text) => {
      err += text
    },
    sleep: async () => undefined,
    readLine: async () => null,
    commandExists: () => false,
    download: async (url, dest) => {
      await writeFile(dest, url)
    },
    request: async (url) => {
      if (url.includes('/releases/download/channels/')) return { status: 404, body: '', url }
      return { status: 200, body: 'ok', url }
    },
    start: (command, args, options) => {
      calls.push({ command, args, options })
      const name = command.split('/').pop() ?? command
      if (name === 'dpkg-query') return child({ code: 1, stdout: '', stderr: '' })
      if (name === 'systemctl' && args[0] === 'is-active' && args[1] !== '--quiet') {
        return child({ code: 0, stdout: 'active\n', stderr: '' })
      }
      if (name === 'gpg') {
        const output = args[args.indexOf('--output') + 1]
        if (output) writeFileSync(output, 'key')
        return child({ code: 0, stdout: '', stderr: '' })
      }
      if (STUBBED.has(name)) return child({ code: 0, stdout: '', stderr: '' })
      const proc = Bun.spawn([command, ...args], { stdout: 'pipe', stderr: 'pipe' })
      return {
        finished: Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited
        ]).then(([stdout, stderr, code]) => ({ code, stdout, stderr })),
        kill: () => {
          proc.kill()
        }
      }
    },
    ...overrides,
    env
  })
  const ctx: Context = { runtime, version: CLI_VERSION }
  return {
    ctx,
    calls,
    out: () => out,
    err: () => err
  }
}

const STUBBED = new Set([
  'systemctl',
  'ldconfig',
  'journalctl',
  'less',
  'stty',
  'apt-get',
  'bash',
  'ln',
  'gpg',
  'tee',
  'curl'
])

const child = (result: CommandResult) => ({
  finished: Promise.resolve(result),
  kill: () => undefined
})
