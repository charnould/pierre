import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname } from 'node:path'

import { formatMasterKeyFile, generateMasterKeyEntry } from '../../../shared/crypto.ts'
import { MODEL_NAMES, type ModelName } from '../../../shared/models.ts'
import {
  caddyGoVersion,
  isCaddyPqReady,
  reloadCaddy,
  writeCaddy,
  writeCaddyFile
} from '../lib/caddy.ts'
import {
  type ConfigureFlags,
  formatEnv,
  INSTALL_USAGE,
  isConfigured,
  mergeConfiguration,
  type ParsedEnv,
  parseHostArgs,
  readEnvMap,
  writeMasterKeyAtomic,
  writePrivate
} from '../lib/config.ts'
import { withPierreLock } from '../lib/file-lock.ts'
import { publishFile } from '../lib/fs.ts'
import { ensureLatestModel, modelLabel } from '../lib/models.ts'
import {
  activateServerRelease,
  findServerRelease,
  publishServerBundle,
  serverInstalled
} from '../lib/server-bundle.ts'
import { waitForBody, writeServerUnit } from '../lib/server-service.ts'
import { ensureSmolvm } from '../lib/smolvm-runtime.ts'
import { CommandFailed, type Context, must, requireMachine, runCommand } from '../lib/system.ts'
import { say, sayError, spin } from '../lib/text.ts'

const PACKAGES = [
  'imagemagick',
  'ghostscript',
  'libvirglrenderer1',
  'nftables',
  'iproute2',
  'jq',
  'less',
  'debian-keyring',
  'debian-archive-keyring',
  'apt-transport-https',
  'gnupg',
  'ca-certificates',
  'curl',
  'openssl'
]

const aptEnv = { DEBIAN_FRONTEND: 'noninteractive' }
const CADDY_KEY_URL = 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key'
const CADDY_SOURCE_URL = 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt'

function claimCaddy(ctx: Context): boolean {
  const { caddyFile, caddyKeyFile, caddyOwnerFile, caddySourceFile } = ctx.runtime.paths
  if (existsSync(caddyOwnerFile)) return true
  if (
    existsSync(caddyFile) ||
    existsSync(caddyKeyFile) ||
    existsSync(caddySourceFile) ||
    ctx.runtime.commandExists('caddy')
  ) {
    sayError(ctx, 'Caddy est déjà géré par une autre installation.')
    return false
  }
  mkdirSync(dirname(caddyOwnerFile), { recursive: true })
  writePrivate(caddyOwnerFile, 'PIERRE\n')
  return true
}

function rememberAssetSource(ctx: Context) {
  const directory = ctx.runtime.env['PIERRE_ASSET_DIR']
  if (!directory) return
  writePrivate(ctx.runtime.paths.assetSourceFile, `${directory}\n`)
}

async function packagesInstalled(ctx: Context): Promise<boolean> {
  const result = await runCommand(ctx.runtime, 'dpkg-query', [
    '-W',
    '-f',
    '${Package} ${db:Status-Status}\n',
    ...PACKAGES
  ])
  const installed = new Set(
    result.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.endsWith(' installed'))
      .map((line) => line.slice(0, line.lastIndexOf(' ')))
  )
  return PACKAGES.every((name) => installed.has(name))
}

async function runInstallStep(ctx: Context, label: string, action: () => Promise<void>) {
  const logFile = ctx.runtime.paths.installLog
  mkdirSync(dirname(logFile), { recursive: true })
  appendFileSync(logFile, `\n=== ${label} ===\n`)
  chmodSync(logFile, 0o600)
  try {
    await spin(ctx, label, action)
  } catch (error) {
    const output =
      error instanceof CommandFailed ? error.output : error instanceof Error ? error.message : ''
    if (output) appendFileSync(logFile, output.endsWith('\n') ? output : `${output}\n`)
    throw error
  }
}

async function ensurePackages(ctx: Context) {
  if (await packagesInstalled(ctx)) return
  await must(ctx.runtime, 'apt-get', ['update', '-qq'], { env: aptEnv })
  await must(ctx.runtime, 'apt-get', ['install', '-y', ...PACKAGES], {
    env: aptEnv
  })
}

function fileReady(path: string): boolean {
  try {
    return statSync(path).size > 0
  } catch {
    return false
  }
}

async function ensureCaddyRepository(ctx: Context) {
  const { caddyKeyFile, caddySourceFile } = ctx.runtime.paths
  if (!fileReady(caddyKeyFile)) {
    const downloaded = `${caddyKeyFile}.download`
    const temporary = `${caddyKeyFile}.new`
    mkdirSync(dirname(caddyKeyFile), { recursive: true })
    try {
      await ctx.runtime.download(CADDY_KEY_URL, downloaded)
      await must(ctx.runtime, 'gpg', [
        '--batch',
        '--yes',
        '--dearmor',
        '--output',
        temporary,
        downloaded
      ])
      if (!fileReady(temporary)) throw new CommandFailed(1, 'Clé Caddy invalide.')
      publishFile(temporary, caddyKeyFile)
    } finally {
      rmSync(downloaded, { force: true })
      rmSync(temporary, { force: true })
    }
  }
  const temporary = `${caddySourceFile}.new`
  mkdirSync(dirname(caddySourceFile), { recursive: true })
  try {
    await ctx.runtime.download(CADDY_SOURCE_URL, temporary)
    if (!fileReady(temporary)) throw new CommandFailed(1, 'Source Caddy invalide.')
    publishFile(temporary, caddySourceFile)
  } finally {
    rmSync(temporary, { force: true })
  }
}

async function ensureCaddy(ctx: Context) {
  if (ctx.runtime.commandExists('caddy')) return
  await ensureCaddyRepository(ctx)
  await must(ctx.runtime, 'apt-get', ['update', '-qq'], { env: aptEnv })
  await must(ctx.runtime, 'apt-get', ['install', '-y', 'caddy'], {
    env: aptEnv
  })
}

async function ensureServer(ctx: Context) {
  if (serverInstalled(ctx)) return
  const tag = await findServerRelease(ctx)
  if (!tag) throw new CommandFailed(1, 'Aucune version stable du serveur n’est disponible.')
  activateServerRelease(ctx, await publishServerBundle(ctx, tag))
}

async function ensureModelStep(ctx: Context, name: ModelName) {
  if ((await ensureLatestModel(ctx, name)).status === 'unavailable') {
    throw new CommandFailed(1, `Aucune version de ${name} n'est disponible.`)
  }
}

async function activateInstallation(ctx: Context, env: ParsedEnv) {
  await writeServerUnit(ctx)
  await must(ctx.runtime, 'systemctl', ['enable', 'pierre'])
  await must(ctx.runtime, 'systemctl', ['restart', 'pierre'])
  await writeCaddy(ctx, env.host)
}

function installFailed(ctx: Context, step: string) {
  const { dim, reset } = ctx.runtime.palette
  ctx.runtime.writeOut(`\n  L’étape « ${step} » n’a pas abouti.\n`)
  ctx.runtime.writeOut(`  Relancez la même commande.\n\n`)
  ctx.runtime.writeOut(`  ${dim}Journal : ${ctx.runtime.paths.installLog}${reset}\n`)
}

async function runInstallation(ctx: Context): Promise<number> {
  const logFile = ctx.runtime.paths.installLog
  mkdirSync(dirname(logFile), { recursive: true })
  writeFileSync(logFile, '', { mode: 0o600 })
  const steps: Array<[string, () => Promise<void>]> = [
    ['Paquets', () => ensurePackages(ctx)],
    ['Micro-VM', () => ensureSmolvm(ctx)],
    ['Caddy', () => ensureCaddy(ctx)],
    ['Server', () => ensureServer(ctx)],
    ...MODEL_NAMES.map((name): [string, () => Promise<void>] => [
      modelLabel(name),
      () => ensureModelStep(ctx, name)
    ])
  ]
  for (const [label, action] of steps) {
    try {
      await runInstallStep(ctx, label, action)
    } catch {
      installFailed(ctx, label)
      return 1
    }
  }
  return 0
}

async function activateHost(ctx: Context, flags: ConfigureFlags): Promise<number> {
  const { bin, caddyFile, envFile, home, keyFile } = ctx.runtime.paths
  const current = readEnvMap(envFile)
  const hadKeyFile = existsSync(keyFile)
  const snapshot = {
    configured: isConfigured(ctx.runtime),
    env: readOptional(envFile),
    caddy: readOptional(caddyFile),
    hadKeyFile
  }
  const merged = mergeConfiguration(current, flags)
  if (!merged.ok) {
    sayError(ctx, merged.error)
    ctx.runtime.writeOut(`${INSTALL_USAGE}\n`)
    return 2
  }
  if (!hadKeyFile) {
    const entry = generateMasterKeyEntry('k1')
    try {
      writeMasterKeyAtomic(keyFile, formatMasterKeyFile([entry]), 0o400)
    } finally {
      entry.raw.fill(0)
    }
  }
  writePrivate(envFile, formatEnv(merged.env))
  try {
    await activateInstallation(ctx, merged.env)
    const local = await waitForBody(ctx.runtime, 'http://127.0.0.1:3000/up', 120)
    const remote = local && (await waitForBody(ctx.runtime, `https://${merged.env.host}/up`, 120))
    if (!local || !remote) throw new Error('unhealthy')
  } catch {
    const restored = await restoreConfiguration(ctx, snapshot)
    sayError(
      ctx,
      restored
        ? 'La configuration n’a pas pu être activée.'
        : 'La configuration n’a pas pu être activée ni restaurée.'
    )
    return 1
  }
  const bootstrap = await runCommand(ctx.runtime, bin, ['bootstrap-admin'], {
    env: { ...ctx.runtime.env, PIERRE_HOME: home }
  })
  const initialPassword = bootstrap.code === 0 ? bootstrap.stdout.trim() : ''
  const caddyGo = await caddyGoVersion(ctx)
  say(ctx, '')
  say(ctx, `  https://${merged.env.host}`)
  if (initialPassword) {
    const { bold, reset } = ctx.runtime.palette
    say(ctx, '')
    say(ctx, '  admin@pierre-ia.org')
    say(ctx, `  ${bold}${initialPassword}${reset}`)
  }
  if (caddyGo && !isCaddyPqReady(caddyGo)) {
    const { yellow, reset } = ctx.runtime.palette
    say(
      ctx,
      `\n  ${yellow}Caddy compilé avec ${caddyGo.raw} (< go1.24) : mettez à jour Caddy pour activer TLS 1.3 X25519MLKEM768.${reset}`
    )
  }
  return 0
}

function readOptional(path: string): string | null {
  return existsSync(path) ? readFileSync(path, 'utf8') : null
}

async function restoreConfiguration(
  ctx: Context,
  snapshot: {
    configured: boolean
    env: string | null
    caddy: string | null
    hadKeyFile: boolean
  }
): Promise<boolean> {
  let envRestored = false
  try {
    if (snapshot.env === null) rmSync(ctx.runtime.paths.envFile, { force: true })
    else writePrivate(ctx.runtime.paths.envFile, snapshot.env)
    if (!snapshot.hadKeyFile) rmSync(ctx.runtime.paths.keyFile, { force: true })
    envRestored = true
  } catch {
    // Rollback continues so Caddy and services still attempt restoration.
  }

  let caddyFileRestored = false
  try {
    if (snapshot.caddy === null) rmSync(ctx.runtime.paths.caddyFile, { force: true })
    else writeCaddyFile(ctx, snapshot.caddy)
    caddyFileRestored = true
  } catch {
    // Tracked via caddyFileRestored so caller reports partial rollback.
  }

  let pierreRestored = false
  if (envRestored) {
    try {
      await must(ctx.runtime, 'systemctl', [
        snapshot.configured ? 'restart' : 'disable',
        ...(snapshot.configured ? [] : ['--now']),
        'pierre'
      ])
      pierreRestored = true
    } catch {
      // Tracked via pierreRestored so caller reports partial rollback.
    }
  }

  let caddyRestored = false
  if (caddyFileRestored) {
    try {
      if (snapshot.caddy === null) {
        await must(ctx.runtime, 'systemctl', ['disable', '--now', 'caddy'])
      } else {
        await reloadCaddy(ctx)
      }
      caddyRestored = true
    } catch {
      // Tracked via caddyRestored so caller reports partial rollback.
    }
  }

  return envRestored && caddyFileRestored && pierreRestored && caddyRestored
}

export async function installCommand(ctx: Context, argv: string[]): Promise<number> {
  const parsed = parseHostArgs(argv)
  if (!parsed.ok) {
    if (parsed.error) sayError(ctx, parsed.error)
    else if (argv.length === 0) sayError(ctx, 'Indiquez le domaine avec --host.')
    ctx.runtime.writeOut(`${INSTALL_USAGE}\n`)
    return 2
  }
  requireMachine(ctx.runtime)
  return (
    (await withPierreLock(ctx, async () => {
      if (!claimCaddy(ctx)) return 1
      rememberAssetSource(ctx)
      const code = await runInstallation(ctx)
      if (code !== 0) return code
      return activateHost(ctx, parsed.flags)
    })) ?? 1
  )
}
