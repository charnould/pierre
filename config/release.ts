import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { type ChannelProduct, parseGitHubRelease, type Release } from '../shared/github-releases.ts'
import { isModelName, latestModelTag } from '../shared/models.ts'
import { releaseParts, versionGreater } from '../shared/release-tag.ts'

export type Product = 'cli' | 'otto' | 'desktop' | 'server'

type ReleaseAsset = { name: string; digest?: string }
type ReleaseInfo = {
  assets: ReleaseAsset[]
  body: string
  isDraft: boolean
  isPrerelease: boolean
  name: string
}
type ChannelInstaller = { asset: string; channelName: string }
type InstallerSpec = {
  asset: string
  executable?: boolean
  placeholder: string
  templatePath: string
  verify: (rendered: string, tag: string) => boolean
}
type ReleasePolicy = {
  assets: (version: string) => string[]
  checksums?: boolean
  installers?: readonly InstallerSpec[]
  latest: boolean
  notes: string
  packagePath: string
  prefix: string
  sourcePaths: string[]
  title: (tag: string) => string
}
type CommandResult = {
  exitCode: number
  stderr: string
  stdout: string
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const SHA256_HEX = /^[a-f0-9]{64}$/
const CHANNELS_TAG = 'channels'
const CHANNELS_NOTES =
  'Canaux techniques de découverte des dernières versions stables (otto, cli, server, carl, mario, speech). Ne pas télécharger manuellement.'
const ALL_CHANNEL_PRODUCTS: readonly ChannelProduct[] = [
  'cli',
  'otto',
  'server',
  'carl',
  'mario',
  'speech'
]
const CHANNEL_INSTALLERS: Partial<Record<ChannelProduct, readonly ChannelInstaller[]>> = {
  cli: [{ asset: 'install.sh', channelName: 'cli-install.sh' }],
  otto: [
    { asset: 'install.sh', channelName: 'otto-install.sh' },
    { asset: 'install.ps1', channelName: 'otto-install.ps1' }
  ]
}

const POLICIES: Record<Product, ReleasePolicy> = {
  cli: {
    assets: () => ['checksums.txt', 'install.sh', 'pierre-cli-linux-x64'],
    checksums: true,
    installers: [
      {
        asset: 'install.sh',
        executable: true,
        placeholder: '__CLI_TAG__',
        templatePath: 'cli/scripts/install.sh',
        verify: (rendered, tag) => rendered.includes(`TAG=${tag}\n`)
      }
    ],
    latest: false,
    notes:
      'Binaire de l’interface en ligne de commande (CLI) nécessaire à l’installation, la configuration et la mise à jour de PIERRE (serveur) et des modèles de langage issus de « Core Models HLM ».',
    packagePath: 'cli/package.json',
    prefix: 'cli-',
    sourcePaths: ['cli/package.json', 'server/microvm/versions.json'],
    title: (tag) => tag
  },
  otto: {
    assets: () => [
      'checksums.txt',
      'otto-linux-arm64',
      'otto-linux-x64',
      'otto-macos-arm64',
      'otto-windows-x64.exe',
      'install.ps1',
      'install.sh'
    ],
    checksums: true,
    installers: [
      {
        asset: 'install.sh',
        executable: true,
        placeholder: '__TAG__',
        templatePath: 'etl/install.sh',
        verify: (rendered, tag) => rendered.includes(`TAG=${tag}\n`)
      },
      {
        asset: 'install.ps1',
        placeholder: '__TAG__',
        templatePath: 'etl/install.ps1',
        verify: (rendered, tag) => rendered.includes(`$PinnedTag = '${tag}'`)
      }
    ],
    latest: false,
    notes:
      'Exécutable autonome OTTO — outil ETL, audit, livraison HTTPS, jeu de démonstration Habitat Côte-d’Or et schémas SQL / Frictionless v2 pour Core Data HLM.',
    packagePath: 'etl/package.json',
    prefix: 'otto-',
    sourcePaths: [
      'etl',
      'docs/public/core-data-hlm/otto-bench.json',
      'docs/public/core-data-hlm/core-data-hlm.json'
    ],
    title: (tag) => tag
  },
  desktop: {
    assets: (version) => [
      'RELEASES',
      `pierre-${version}-full.nupkg`,
      'pierre-macos-arm64.zip',
      'pierre-macos.dmg',
      'pierre-win32-setup.exe'
    ],
    latest: true,
    notes: '',
    packagePath: 'desktop/package.json',
    // update.electronjs.org ignores prefixed tags.
    prefix: '',
    sourcePaths: ['desktop/package.json'],
    title: (tag) => `desktop-${tag}`
  },
  server: {
    assets: () => [
      'libonnxruntime.so.1',
      'libtranscribe.tar.gz',
      'pierre',
      'pierre-linux-amd64.smolmachine'
    ],
    latest: false,
    notes: 'Serveur PIERRE, ONNX Runtime et bibliothèque de dictée vocale',
    packagePath: 'server/package.json',
    prefix: 'server-',
    sourcePaths: ['server/package.json', 'server/microvm'],
    title: (tag) => tag
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function packageVersion(value: unknown): string {
  return isRecord(value) && typeof value['version'] === 'string' ? value['version'] : ''
}

function parseReleaseInfo(value: unknown): ReleaseInfo {
  if (
    !isRecord(value) ||
    !Array.isArray(value['assets']) ||
    typeof value['body'] !== 'string' ||
    typeof value['name'] !== 'string'
  ) {
    throw new Error('Invalid GitHub release response')
  }
  const assets = value['assets'].map((asset): ReleaseAsset => {
    if (!isRecord(asset) || typeof asset['name'] !== 'string') {
      throw new Error('Invalid GitHub release asset')
    }
    return {
      name: asset['name'],
      ...(typeof asset['digest'] === 'string' && { digest: asset['digest'] })
    }
  })
  if (typeof value['isDraft'] !== 'boolean' || typeof value['isPrerelease'] !== 'boolean') {
    throw new Error('Invalid GitHub release state')
  }
  return {
    assets,
    body: value['body'],
    isDraft: value['isDraft'],
    isPrerelease: value['isPrerelease'],
    name: value['name']
  }
}

function versionParts(value: string): [number, number, number] {
  const match = SEMVER.exec(value)
  if (!match) throw new Error(`Invalid semantic version: ${value}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function command(args: string[]): CommandResult {
  const result = Bun.spawnSync({
    cmd: args,
    env: process.env,
    stderr: 'pipe',
    stdout: 'pipe'
  })
  return {
    exitCode: result.exitCode ?? 1,
    stderr: new TextDecoder().decode(result.stderr),
    stdout: new TextDecoder().decode(result.stdout)
  }
}

function must(args: string[]): string {
  const result = command(args)
  if (result.exitCode !== 0) {
    throw new Error(`${args.join(' ')}\n${result.stderr.trim()}`)
  }
  return result.stdout.trim()
}

export function isExactSemver(value: string): boolean {
  return SEMVER.test(value)
}

export function compareVersions(left: string, right: string): number {
  const a = versionParts(left)
  const b = versionParts(right)
  for (const index of [0, 1, 2] as const) {
    if (a[index] > b[index]) return 1
    if (a[index] < b[index]) return -1
  }
  return 0
}

function productFor(value: string): Product {
  if (value === 'cli' || value === 'otto' || value === 'desktop' || value === 'server') {
    return value
  }
  throw new Error(`Unknown release product: ${value}`)
}

function versionAt(ref: string, packagePath: string): string {
  const result = command(['git', 'show', `${ref}:${packagePath}`])
  if (result.exitCode !== 0) return ''
  return packageVersion(JSON.parse(result.stdout) as unknown)
}

function tagVersion(tag: string, policy: ReleasePolicy): string {
  if (!tag.startsWith(policy.prefix)) return ''
  const version = tag.slice(policy.prefix.length)
  return isExactSemver(version) ? version : ''
}

function productVersions(policy: ReleasePolicy): string[] {
  return must(['git', 'tag', '--list'])
    .split('\n')
    .map((tag) => tagVersion(tag, policy))
    .filter(Boolean)
    .sort(compareVersions)
}

function releaseInfo(tag: string): ReleaseInfo | null {
  const result = command([
    'gh',
    'release',
    'view',
    tag,
    '--json',
    'assets,body,isDraft,isPrerelease,name'
  ])
  if (result.exitCode !== 0) {
    if (result.stderr.trim() === 'release not found') return null
    throw new Error(`Unable to read release ${tag}\n${result.stderr.trim()}`)
  }
  return parseReleaseInfo(JSON.parse(result.stdout) as unknown)
}

function assertAssets(release: ReleaseInfo, expectedAssets: string[]) {
  const actual = release.assets.map((asset) => asset.name).sort()
  if (actual.join('\n') !== expectedAssets.join('\n')) {
    throw new Error(`Unexpected release assets:\n${actual.join('\n')}`)
  }
}

function assertRelease(release: ReleaseInfo, expectedAssets: string[], expectedTitle: string) {
  assertAssets(release, expectedAssets)
  if (release.name !== expectedTitle) {
    throw new Error(`Unexpected release title: ${release.name}`)
  }
}

const ATTESTATION_START = '<!-- pierre-release-digests\n'
const ATTESTATION_END = '\n-->'

function attestationNotes(notes: string, digests: Record<string, string>): string {
  const prefix = notes ? `${notes}\n\n` : ''
  return `${prefix}${ATTESTATION_START}${JSON.stringify(digests)}${ATTESTATION_END}`
}

function assertAttestation(release: ReleaseInfo, assetNames: string[]) {
  const start = release.body.indexOf(ATTESTATION_START)
  const end = release.body.indexOf(ATTESTATION_END, start)
  if (start < 0 || end < 0) throw new Error('Release digest attestation is missing')
  const encoded = release.body.slice(start + ATTESTATION_START.length, end)
  const expected = JSON.parse(encoded) as Record<string, unknown>
  for (const name of assetNames) {
    const actual = release.assets.find((asset) => asset.name === name)?.digest
    if (typeof expected[name] !== 'string' || actual !== expected[name]) {
      throw new Error(`Release digest attestation mismatch for ${name}`)
    }
  }
}

function output(name: string, value: string) {
  const path = process.env['GITHUB_OUTPUT']
  if (!path) throw new Error('GITHUB_OUTPUT is missing')
  appendFileSync(path, `${name}=${value}\n`)
}

async function currentVersion(policy: ReleasePolicy): Promise<string> {
  const version = packageVersion((await Bun.file(policy.packagePath).json()) as unknown)
  if (!isExactSemver(version)) {
    throw new Error(`${policy.packagePath} must contain an exact semver`)
  }
  return version
}

function reusableMicrovm(previous: string, ref: string): { digest: string; tag: string } | null {
  if (previous === '0.0.0') return null
  const tag = `server-${previous}`
  if (command(['git', 'diff', '--quiet', tag, ref, '--', 'server/microvm']).exitCode !== 0) {
    return null
  }
  const release = releaseInfo(tag)
  if (!release || release.isDraft || release.isPrerelease) return null
  const digest = release.assets.find(
    (asset) => asset.name === 'pierre-linux-amd64.smolmachine'
  )?.digest
  return digest?.startsWith('sha256:') ? { digest, tag } : null
}

async function prepare(product: Product) {
  const policy = POLICIES[product]
  const version = await currentVersion(policy)
  const tag = `${policy.prefix}${version}`
  const tagResult = command(['git', 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}`])
  const tagRef = tagResult.exitCode === 0 ? must(['git', 'rev-list', '-n', '1', tag]) : ''
  if (tagRef && versionAt(tagRef, policy.packagePath) !== version) {
    throw new Error(`${tag} does not contain ${policy.packagePath} version ${version}`)
  }
  if (
    tagRef &&
    command(['git', 'diff', '--quiet', tagRef, 'HEAD', '--', ...policy.sourcePaths]).exitCode !== 0
  ) {
    throw new Error(`${product} release inputs changed without a version bump`)
  }

  const versions = productVersions(policy)
  const latest = versions.at(-1) ?? ''
  if (latest && compareVersions(version, latest) < 0) {
    throw new Error(`${version} is older than the latest ${product} tag ${latest}`)
  }
  const previous =
    versions.filter((candidate) => compareVersions(candidate, version) < 0).at(-1) ?? '0.0.0'

  let ref = tagRef
  if (!ref) {
    const head = process.env['GITHUB_SHA'] ?? must(['git', 'rev-parse', 'HEAD'])
    if (versionAt(head, policy.packagePath) !== version) {
      throw new Error(`${head} does not contain ${policy.packagePath} version ${version}`)
    }
    const parentResult = command(['git', 'rev-parse', `${head}^`])
    const previousAtHead =
      parentResult.exitCode === 0
        ? versionAt(parentResult.stdout.trim(), policy.packagePath) || '0.0.0'
        : '0.0.0'
    if (compareVersions(version, previousAtHead) <= 0) {
      throw new Error(`${version} must be greater than ${previousAtHead} in the release commit`)
    }
    if (latest && compareVersions(version, latest) <= 0) {
      throw new Error(`${version} must be greater than the latest ${product} tag ${latest}`)
    }
    ref = head
  }

  const release = releaseInfo(tag)
  const expectedAssets = policy.assets(version).sort()
  const expectedTitle = policy.title(tag)
  const publish = !(release && !release.isDraft)
  if (!publish) {
    if (!tagRef) throw new Error(`${tag} has a public release but no git tag`)
    if (release.isPrerelease) throw new Error(`${tag} is unexpectedly a prerelease`)
    assertRelease(release, expectedAssets, expectedTitle)
  }
  output('publish', publish ? 'true' : 'false')
  if (product === 'server') {
    const reuse = publish ? reusableMicrovm(previous, ref) : null
    output('microvm_reuse_tag', reuse?.tag ?? '')
    output('microvm_reuse_digest', reuse?.digest ?? '')
  }
  output('previous', previous)
  output('ref', ref)
  output('tag', tag)
  output('version', version)
}

function tagRelease(tag: string, ref: string) {
  const existing = command(['git', 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}`])
  if (existing.exitCode === 0) {
    const sha = must(['git', 'rev-list', '-n', '1', tag])
    if (sha !== ref) throw new Error(`${tag} points to ${sha}, not ${ref}`)
    return
  }
  must(['git', 'tag', tag, ref])
  must(['git', 'push', 'origin', tag])
}

async function sha256(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher('sha256')
  for await (const chunk of Bun.file(path).stream()) {
    hasher.update(chunk)
  }
  return hasher.digest('hex')
}

function fileAt(ref: string, path: string): string {
  const result = command(['git', 'show', `${ref}:${path}`])
  if (result.exitCode !== 0) {
    throw new Error(`Unable to read ${path} at ${ref}\n${result.stderr.trim()}`)
  }
  return result.stdout
}

async function generateInstallersAndChecksums(
  policy: ReleasePolicy,
  ref: string,
  tag: string,
  assetDirectory: string,
  assetNames: readonly string[]
) {
  for (const installer of policy.installers ?? []) {
    const template = fileAt(ref, installer.templatePath)
    const rendered = template.replaceAll(installer.placeholder, tag)
    if (rendered.includes(installer.placeholder) || !installer.verify(rendered, tag)) {
      throw new Error(`Invalid installer template rendering for ${installer.asset}`)
    }
    const target = join(assetDirectory, installer.asset)
    writeFileSync(target, rendered)
    if (installer.executable && process.platform !== 'win32') chmodSync(target, 0o755)
  }

  if (!policy.checksums) return
  const hashedNames = assetNames.filter((name) => name !== 'checksums.txt')
  const lines: string[] = []
  for (const name of hashedNames) {
    const path = join(assetDirectory, name)
    if (!(await Bun.file(path).exists()) || Bun.file(path).size === 0) {
      throw new Error(`Release asset is missing or empty: ${path}`)
    }
    lines.push(`${await sha256(path)}  ${name}`)
  }
  writeFileSync(join(assetDirectory, 'checksums.txt'), `${lines.join('\n')}\n`)
}

async function stage(product: Product, ref: string, assetDirectory: string) {
  const policy = POLICIES[product]
  const version = versionAt(ref, policy.packagePath)
  if (!isExactSemver(version)) throw new Error(`${ref} has no valid ${product} version`)
  const tag = `${policy.prefix}${version}`
  const title = policy.title(tag)
  const assetNames = policy.assets(version).sort()

  await generateInstallersAndChecksums(policy, ref, tag, assetDirectory, assetNames)

  const assets = assetNames.map((name) => join(assetDirectory, name))

  for (const asset of assets) {
    if (!(await Bun.file(asset).exists()) || Bun.file(asset).size === 0) {
      throw new Error(`Release asset is missing or empty: ${asset}`)
    }
  }

  tagRelease(tag, ref)
  let release = releaseInfo(tag)
  if (!release) {
    must([
      'gh',
      'release',
      'create',
      tag,
      '--draft',
      '--verify-tag',
      '--title',
      title,
      '--notes',
      policy.notes
    ])
    release = releaseInfo(tag)
  }
  if (!release) throw new Error(`Unable to create release ${tag}`)
  if (!release.isDraft) {
    if (release.isPrerelease) throw new Error(`${tag} is unexpectedly a prerelease`)
    assertRelease(release, assetNames, title)
    return
  }

  for (const stale of release.assets.filter((asset) => !assetNames.includes(asset.name))) {
    must(['gh', 'release', 'delete-asset', tag, stale.name, '--yes'])
  }
  must(['gh', 'release', 'upload', tag, ...assets, '--clobber'])
  release = releaseInfo(tag)
  if (!release) throw new Error(`Unable to read draft release ${tag}`)
  assertAssets(release, assetNames)

  const digests: Record<string, string> = {}
  for (const path of assets) {
    const name = basename(path)
    const remote = release.assets.find((asset) => asset.name === name)?.digest
    const local = `sha256:${await sha256(path)}`
    if (remote !== local) throw new Error(`Digest mismatch for ${name}`)
    digests[name] = remote
  }
  must(['gh', 'release', 'edit', tag, '--notes', attestationNotes(policy.notes, digests)])
}

function channelProductFor(value: string): ChannelProduct {
  if (
    value === 'carl' ||
    value === 'cli' ||
    value === 'mario' ||
    value === 'otto' ||
    value === 'server' ||
    value === 'speech'
  ) {
    return value
  }
  throw new Error(`Unknown channel product: ${value}`)
}

function ensureChannelsRelease() {
  if (releaseInfo(CHANNELS_TAG)) return
  const created = command([
    'gh',
    'release',
    'create',
    CHANNELS_TAG,
    '--prerelease',
    '--latest=false',
    '--target',
    'master',
    '--title',
    CHANNELS_TAG,
    '--notes',
    CHANNELS_NOTES
  ])
  if (created.exitCode !== 0 && !releaseInfo(CHANNELS_TAG)) {
    throw new Error(`Unable to create ${CHANNELS_TAG} release\n${created.stderr.trim()}`)
  }
}

function publishChannel(
  product: ChannelProduct,
  tag: string,
  releaseAssets: readonly ReleaseAsset[]
) {
  const assets: Record<string, string> = {}
  const sorted = [...releaseAssets].sort((left, right) => left.name.localeCompare(right.name))
  for (const asset of sorted) {
    if (!asset.digest?.startsWith('sha256:')) continue
    const hex = asset.digest.slice('sha256:'.length)
    if (SHA256_HEX.test(hex)) assets[asset.name] = hex
  }
  ensureChannelsRelease()
  const dir = mkdtempSync(join(tmpdir(), 'pierre-channel-'))
  try {
    const manifestPath = join(dir, `${product}.json`)
    writeFileSync(manifestPath, `${JSON.stringify({ tag, assets }, null, 2)}\n`)
    const files = [manifestPath]
    for (const installer of CHANNEL_INSTALLERS[product] ?? []) {
      const target = join(dir, installer.channelName)
      must(['gh', 'release', 'download', tag, '--pattern', installer.asset, '--output', target])
      if (!existsSync(target) || statSync(target).size === 0) {
        throw new Error(`Downloaded installer is missing or empty: ${installer.asset}`)
      }
      files.push(target)
    }
    must(['gh', 'release', 'upload', CHANNELS_TAG, ...files, '--clobber'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function selectChannelRelease(
  product: ChannelProduct,
  releases: readonly Release[]
): Release | null {
  if (isModelName(product)) {
    const tag = latestModelTag(
      product,
      releases.filter((r) => !r.draft).map((r) => r.tag)
    )
    return tag ? (releases.find((r) => !r.draft && r.tag === tag) ?? null) : null
  }
  const prefix = `${product}-`
  let best: Release | null = null
  for (const release of releases) {
    if (release.draft || release.prerelease || !release.tag.startsWith(prefix)) continue
    if (!releaseParts(release.tag)) continue
    if (!best || versionGreater(release.tag, best.tag)) best = release
  }
  return best
}

function syncChannels(products: readonly ChannelProduct[]) {
  const raw = must(['gh', 'api', '--paginate', '--slurp', 'repos/:owner/:repo/releases'])
  const parsed = JSON.parse(raw) as unknown
  if (!Array.isArray(parsed)) throw new Error('Invalid GitHub releases catalog')
  const releases = (parsed as unknown[])
    .flat()
    .map(parseGitHubRelease)
    .filter((release): release is Release => release !== null)
  for (const product of products) {
    const best = selectChannelRelease(product, releases)
    if (!best) continue
    publishChannel(
      product,
      best.tag,
      best.assets.map((asset) => ({
        name: asset.name,
        ...(asset.sha256 ? { digest: `sha256:${asset.sha256}` } : {})
      }))
    )
  }
}

async function promote(product: Product) {
  const policy = POLICIES[product]
  const version = await currentVersion(policy)
  const tag = `${policy.prefix}${version}`
  const title = policy.title(tag)
  const assetNames = policy.assets(version).sort()
  let release = releaseInfo(tag)
  if (!release) throw new Error(`Draft release ${tag} does not exist`)
  if (!release.isDraft) {
    if (release.isPrerelease) throw new Error(`${tag} is unexpectedly a prerelease`)
    assertRelease(release, assetNames, title)
    if (product !== 'desktop') publishChannel(product, tag, release.assets)
    return
  }
  assertAssets(release, assetNames)
  assertAttestation(release, assetNames)
  must([
    'gh',
    'release',
    'edit',
    tag,
    '--title',
    title,
    '--notes',
    policy.notes,
    '--draft=false',
    '--prerelease=false',
    `--latest=${policy.latest ? 'true' : 'false'}`
  ])
  release = releaseInfo(tag)
  if (!release || release.isDraft || release.isPrerelease) {
    throw new Error(`${tag} was not published as a stable release`)
  }
  assertRelease(release, assetNames, title)
  if (product !== 'desktop') publishChannel(product, tag, release.assets)
}

async function publish(product: Product, ref: string, assetDirectory: string) {
  await stage(product, ref, assetDirectory)
  await promote(product)
}

async function checkBump(product: Product, baseSha: string) {
  const policy = POLICIES[product]
  const after = await currentVersion(policy)
  if (command(['git', 'rev-parse', '--verify', '--quiet', `${baseSha}^{commit}`]).exitCode !== 0) {
    throw new Error(`Invalid base commit: ${baseSha}`)
  }
  const before = versionAt(baseSha, policy.packagePath)
  if (!before) return
  if (!isExactSemver(before)) {
    throw new Error(`${baseSha}:${policy.packagePath} must contain an exact semver`)
  }
  if (compareVersions(after, before) <= 0) {
    throw new Error(
      `${policy.packagePath} version (${after}) must be greater than ${before} at ${baseSha}`
    )
  }
}

async function main() {
  const [action, productName, ...args] = Bun.argv.slice(2)
  if (action === 'sync-channels') {
    const requested = [productName, ...args].filter((value): value is string => Boolean(value))
    const products =
      requested.length > 0 ? requested.map(channelProductFor) : [...ALL_CHANNEL_PRODUCTS]
    syncChannels(products)
    return
  }
  const product = productFor(productName ?? '')
  if (action === 'check-bump') {
    const [baseSha] = args
    if (!baseSha || args.length !== 1) {
      throw new Error('usage: release.ts check-bump <product> <base-sha>')
    }
    await checkBump(product, baseSha)
    return
  }
  if (action === 'prepare') {
    if (args.length !== 0) throw new Error('usage: release.ts prepare <product>')
    await prepare(product)
    return
  }
  if (action === 'publish') {
    const [ref, assetDirectory] = args
    if (!ref || !assetDirectory || args.length !== 2) {
      throw new Error('usage: release.ts publish <product> <ref> <asset-directory>')
    }
    await publish(product, ref, assetDirectory)
    return
  }
  if (action === 'stage') {
    const [ref, assetDirectory] = args
    if (!ref || !assetDirectory || args.length !== 2) {
      throw new Error('usage: release.ts stage <product> <ref> <asset-directory>')
    }
    await stage(product, ref, assetDirectory)
    return
  }
  if (action === 'promote') {
    if (args.length !== 0) throw new Error('usage: release.ts promote <product>')
    await promote(product)
    return
  }
  throw new Error('usage: release.ts <prepare|stage|promote|publish|check-bump|sync-channels> ...')
}

if (import.meta.main) await main()
