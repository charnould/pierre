import { afterEach, describe, expect, it } from 'bun:test'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { compareVersions, isExactSemver } from './release'

const RELEASE_SCRIPT = join(import.meta.dir, 'release.ts')
const tempDirs: string[] = []

const FAKE_GH = `#!/usr/bin/env bun
import { appendFileSync } from 'node:fs'
import { basename } from 'node:path'

const statePath = Bun.env['GH_FAKE_STATE']
const logPath = Bun.env['GH_FAKE_LOG']
if (!statePath || !logPath) process.exit(2)
const state = JSON.parse(await Bun.file(statePath).text())
const args = Bun.argv.slice(2)
appendFileSync(logPath, args.join(' ') + '\\n')

const getRelease = (tag) => {
  if (tag === 'channels') return state.channels ?? null
  if (state.releases && Object.prototype.hasOwnProperty.call(state.releases, tag)) {
    return state.releases[tag]
  }
  return state.release ?? null
}

const setRelease = (tag, value) => {
  if (tag === 'channels') {
    state.channels = value
    return
  }
  if (state.releases && Object.prototype.hasOwnProperty.call(state.releases, tag)) {
    state.releases[tag] = value
    return
  }
  state.release = value
}

if (args[0] === 'api') {
  console.log(JSON.stringify(state.apiReleases ?? []))
  process.exit(0)
}

if (args[0] !== 'release') process.exit(2)
const tag = args[2]

if (args[1] === 'view') {
  const release = getRelease(tag)
  if (!release) {
    console.error('release not found')
    process.exit(1)
  }
  console.log(JSON.stringify(release))
  process.exit(0)
}
if (args[1] === 'create') {
  const title = args[args.indexOf('--title') + 1]
  const body = args[args.indexOf('--notes') + 1]
  setRelease(tag, {
    assets: [],
    body,
    isDraft: args.includes('--draft'),
    isLatest: args.includes('--latest=true'),
    isPrerelease: args.includes('--prerelease'),
    name: title
  })
}
if (args[1] === 'delete-asset') {
  const release = getRelease(tag)
  const name = args[3]
  release.assets = release.assets.filter((asset) => asset.name !== name)
  setRelease(tag, release)
}
if (args[1] === 'upload') {
  const release = getRelease(tag)
  const paths = args.slice(3, args.indexOf('--clobber'))
  for (const path of paths) {
    const name = basename(path)
    const content = await Bun.file(path).text()
    const hasher = new Bun.CryptoHasher('sha256')
    hasher.update(await Bun.file(path).arrayBuffer())
    const digest = 'sha256:' + hasher.digest('hex')
    release.assets = release.assets.filter((asset) => asset.name !== name)
    release.assets.push({ name, digest, content })
  }
  setRelease(tag, release)
}
if (args[1] === 'download') {
  const release = getRelease(tag)
  const pattern = args[args.indexOf('--pattern') + 1]
  const output = args[args.indexOf('--output') + 1]
  const asset = release?.assets.find((entry) => entry.name === pattern)
  if (!asset) {
    console.error('asset not found')
    process.exit(1)
  }
  await Bun.write(output, asset.content ?? ('downloaded:' + pattern))
}
if (args[1] === 'edit') {
  const release = getRelease(tag)
  if (args.includes('--draft=false')) release.isDraft = false
  if (args.includes('--prerelease=false')) release.isPrerelease = false
  if (args.includes('--latest=true')) release.isLatest = true
  if (args.includes('--latest=false')) release.isLatest = false
  if (args.includes('--title')) release.name = args[args.indexOf('--title') + 1]
  if (args.includes('--notes')) release.body = args[args.indexOf('--notes') + 1]
  setRelease(tag, release)
}
await Bun.write(statePath, JSON.stringify(state))
`

type Repository = {
  bin: string
  head: string
  log: string
  output: string
  root: string
  state: string
}

async function run(args: string[], cwd: string, env: Record<string, string> = {}) {
  const childEnv: Record<string, string | undefined> = { ...Bun.env }
  delete childEnv['GITHUB_SHA']
  delete childEnv['GITHUB_OUTPUT']
  const process = Bun.spawn(args, {
    cwd,
    env: { ...childEnv, ...env },
    stderr: 'pipe',
    stdout: 'pipe'
  })
  const [exitCode, stderr, stdout] = await Promise.all([
    process.exited,
    new Response(process.stderr).text(),
    new Response(process.stdout).text()
  ])
  return { exitCode, stderr, stdout }
}

async function must(args: string[], cwd: string) {
  const result = await run(args, cwd)
  if (result.exitCode !== 0) throw new Error(result.stderr)
  return result.stdout.trim()
}

async function writeServerVersion(root: string, version: string) {
  await mkdir(join(root, 'server'), { recursive: true })
  await writeFile(
    join(root, 'server/package.json'),
    `${JSON.stringify({ name: '@pierre/server', version }, null, 2)}\n`
  )
}

async function repository(previous = '1.0.0', current = '1.1.0'): Promise<Repository> {
  const root = await mkdtemp(join(tmpdir(), 'pierre-release-'))
  tempDirs.push(root)
  await must(['git', 'init'], root)
  await must(['git', 'config', 'user.name', 'Release Test'], root)
  await must(['git', 'config', 'user.email', 'release@example.test'], root)
  await writeServerVersion(root, previous)
  await must(['git', 'add', '.'], root)
  await must(['git', 'commit', '-m', `server ${previous}`], root)
  await writeServerVersion(root, current)
  await must(['git', 'add', '.'], root)
  await must(['git', 'commit', '-m', `server ${current}`], root)

  const bin = join(root, 'bin')
  const state = join(root, 'gh-state.json')
  const log = join(root, 'gh.log')
  const output = join(root, 'output')
  await mkdir(bin)
  await writeFile(join(bin, 'gh'), FAKE_GH)
  await chmod(join(bin, 'gh'), 0o755)
  await writeFile(state, JSON.stringify({ release: null }))
  await writeFile(log, '')
  return {
    bin,
    head: await must(['git', 'rev-parse', 'HEAD'], root),
    log,
    output,
    root,
    state
  }
}

function releaseEnv(repo: Repository) {
  return {
    GH_FAKE_LOG: repo.log,
    GH_FAKE_STATE: repo.state,
    GITHUB_OUTPUT: repo.output,
    PATH: `${repo.bin}:${Bun.env['PATH']}`
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('release version policy', () => {
  it('accepts exact stable semantic versions only', () => {
    expect(isExactSemver('0.40.7')).toBe(true)
    expect(isExactSemver('desktop-0.40.7')).toBe(false)
    expect(isExactSemver('0.40')).toBe(false)
    expect(isExactSemver('0.40.07')).toBe(false)
    expect(isExactSemver('0.40.7-beta.1')).toBe(false)
  })

  it('orders semantic versions numerically', () => {
    expect(compareVersions('0.40.7', '0.40.6')).toBe(1)
    expect(compareVersions('0.41.0', '0.40.99')).toBe(1)
    expect(compareVersions('0.40.6', '0.40.6')).toBe(0)
    expect(compareVersions('0.40.5', '0.40.6')).toBe(-1)
  })
})

describe('release reconciliation', () => {
  it('anchors an absent release to the version-bump commit', async () => {
    const repo = await repository()
    const result = await run(
      ['bun', RELEASE_SCRIPT, 'prepare', 'server'],
      repo.root,
      releaseEnv(repo)
    )
    expect(result.exitCode).toBe(0)
    expect(await readFile(repo.output, 'utf8')).toContain('publish=true\n')
    expect(await readFile(repo.output, 'utf8')).toContain(`ref=${repo.head}\n`)
    expect(await readFile(repo.output, 'utf8')).toContain('previous=0.0.0\n')
  })

  it('treats an exact stable release as complete', async () => {
    const repo = await repository()
    await must(['git', 'tag', 'server-1.1.0'], repo.root)
    await writeFile(
      repo.state,
      JSON.stringify({
        release: {
          assets: [
            { name: 'libonnxruntime.so.1' },
            { name: 'libtranscribe.tar.gz' },
            { name: 'pierre' },
            { name: 'pierre-linux-amd64.smolmachine' }
          ],
          body: '',
          isDraft: false,
          isPrerelease: false,
          name: 'server-1.1.0'
        }
      })
    )
    const result = await run(
      ['bun', RELEASE_SCRIPT, 'prepare', 'server'],
      repo.root,
      releaseEnv(repo)
    )
    expect(result.exitCode).toBe(0)
    expect(await readFile(repo.output, 'utf8')).toContain('publish=false\n')
  })

  it('rejects a tag whose source has another version', async () => {
    const repo = await repository()
    const first = await must(['git', 'rev-list', '--max-parents=0', 'HEAD'], repo.root)
    await must(['git', 'tag', 'server-1.1.0', first], repo.root)
    const result = await run(
      ['bun', RELEASE_SCRIPT, 'prepare', 'server'],
      repo.root,
      releaseEnv(repo)
    )
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('does not contain server/package.json version 1.1.0')
  })

  it('rejects an untagged downgrade', async () => {
    const repo = await repository('1.0.0', '0.9.0')
    const result = await run(
      ['bun', RELEASE_SCRIPT, 'prepare', 'server'],
      repo.root,
      releaseEnv(repo)
    )
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('0.9.0 must be greater than 1.0.0')
  })

  it('rejects release inputs changed without a version bump', async () => {
    const repo = await repository()
    await must(['git', 'tag', 'server-1.1.0'], repo.root)
    await mkdir(join(repo.root, 'server/microvm'), { recursive: true })
    await writeFile(join(repo.root, 'server/microvm/versions.json'), '{}\n')
    await must(['git', 'add', '.'], repo.root)
    await must(['git', 'commit', '-m', 'change microvm'], repo.root)
    await writeFile(
      repo.state,
      JSON.stringify({
        release: {
          assets: [
            { name: 'libonnxruntime.so.1' },
            { name: 'libtranscribe.tar.gz' },
            { name: 'pierre' },
            { name: 'pierre-linux-amd64.smolmachine' }
          ],
          body: '',
          isDraft: false,
          isPrerelease: false,
          name: 'server-1.1.0'
        }
      })
    )
    const result = await run(
      ['bun', RELEASE_SCRIPT, 'prepare', 'server'],
      repo.root,
      releaseEnv(repo)
    )
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('release inputs changed without a version bump')
  })

  it('requires the version bump to be the final release commit', async () => {
    const repo = await repository()
    await writeFile(join(repo.root, 'README.md'), 'later fix\n')
    await must(['git', 'add', '.'], repo.root)
    await must(['git', 'commit', '-m', 'later fix'], repo.root)
    const result = await run(
      ['bun', RELEASE_SCRIPT, 'prepare', 'server'],
      repo.root,
      releaseEnv(repo)
    )
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('in the release commit')
  })

  it('removes stale draft assets before publishing the complete contract', async () => {
    const repo = await repository()
    await must(['git', 'tag', 'server-1.1.0'], repo.root)
    await writeFile(
      repo.state,
      JSON.stringify({
        release: {
          assets: [{ name: 'stale.txt' }],
          body: '',
          isDraft: true,
          isPrerelease: false,
          name: 'wrong title'
        }
      })
    )
    const assets = join(repo.root, 'assets')
    await mkdir(assets)
    await writeFile(join(assets, 'libonnxruntime.so.1'), 'library')
    await writeFile(join(assets, 'libtranscribe.tar.gz'), 'transcribe')
    await writeFile(join(assets, 'pierre'), 'binary')
    await writeFile(join(assets, 'pierre-linux-amd64.smolmachine'), 'microvm')

    const result = await run(
      ['bun', RELEASE_SCRIPT, 'publish', 'server', repo.head, assets],
      repo.root,
      releaseEnv(repo)
    )
    expect(result.exitCode).toBe(0)
    const state = JSON.parse(await readFile(repo.state, 'utf8'))
    expect(state.release.isDraft).toBe(false)
    expect(state.release.name).toBe('server-1.1.0')
    expect(state.release.assets.map((asset: { name: string }) => asset.name).toSorted()).toEqual([
      'libonnxruntime.so.1',
      'libtranscribe.tar.gz',
      'pierre',
      'pierre-linux-amd64.smolmachine'
    ])
    expect(await readFile(repo.log, 'utf8')).toContain(
      'release delete-asset server-1.1.0 stale.txt --yes'
    )
  })

  it('refuses to promote draft assets changed after staging', async () => {
    const repo = await repository()
    await must(['git', 'tag', 'server-1.1.0'], repo.root)
    const assets = join(repo.root, 'assets')
    await mkdir(assets)
    await writeFile(join(assets, 'libonnxruntime.so.1'), 'library')
    await writeFile(join(assets, 'libtranscribe.tar.gz'), 'transcribe')
    await writeFile(join(assets, 'pierre'), 'binary')
    await writeFile(join(assets, 'pierre-linux-amd64.smolmachine'), 'microvm')

    const staged = await run(
      ['bun', RELEASE_SCRIPT, 'stage', 'server', repo.head, assets],
      repo.root,
      releaseEnv(repo)
    )
    expect(staged.exitCode).toBe(0)
    const state = JSON.parse(await readFile(repo.state, 'utf8'))
    state.release.assets[0].digest = 'sha256:tampered'
    await writeFile(repo.state, JSON.stringify(state))

    const promoted = await run(
      ['bun', RELEASE_SCRIPT, 'promote', 'server'],
      repo.root,
      releaseEnv(repo)
    )
    expect(promoted.exitCode).toBe(1)
    expect(promoted.stderr).toContain('attestation mismatch')
  })

  it('reuses the previous stable microVM when server/microvm is unchanged', async () => {
    const repo = await repository()
    const first = await must(['git', 'rev-list', '--max-parents=0', 'HEAD'], repo.root)
    await must(['git', 'tag', 'server-1.0.0', first], repo.root)
    await writeFile(
      repo.state,
      JSON.stringify({
        releases: {
          'server-1.0.0': {
            assets: [
              {
                digest: 'sha256:abc123',
                name: 'pierre-linux-amd64.smolmachine'
              }
            ],
            body: '',
            isDraft: false,
            isPrerelease: false,
            name: 'server-1.0.0'
          }
        }
      })
    )
    const result = await run(
      ['bun', RELEASE_SCRIPT, 'prepare', 'server'],
      repo.root,
      releaseEnv(repo)
    )
    expect(result.exitCode).toBe(0)
    const out = await readFile(repo.output, 'utf8')
    expect(out).toContain('microvm_reuse_tag=server-1.0.0\n')
    expect(out).toContain('microvm_reuse_digest=sha256:abc123\n')
  })

  it('rebuilds the microVM when server/microvm changed since the previous tag', async () => {
    const repo = await repository()
    const first = await must(['git', 'rev-list', '--max-parents=0', 'HEAD'], repo.root)
    await must(['git', 'tag', 'server-1.0.0', first], repo.root)
    await mkdir(join(repo.root, 'server/microvm'), { recursive: true })
    await writeFile(join(repo.root, 'server/microvm/versions.json'), '{}\n')
    await writeServerVersion(repo.root, '1.2.0')
    await must(['git', 'add', '.'], repo.root)
    await must(['git', 'commit', '-m', 'update microvm and bump'], repo.root)
    await writeFile(
      repo.state,
      JSON.stringify({
        releases: {
          'server-1.0.0': {
            assets: [
              {
                digest: 'sha256:abc123',
                name: 'pierre-linux-amd64.smolmachine'
              }
            ],
            body: '',
            isDraft: false,
            isPrerelease: false,
            name: 'server-1.0.0'
          }
        }
      })
    )
    const result = await run(
      ['bun', RELEASE_SCRIPT, 'prepare', 'server'],
      repo.root,
      releaseEnv(repo)
    )
    expect(result.exitCode).toBe(0)
    const out = await readFile(repo.output, 'utf8')
    expect(out).toContain('microvm_reuse_tag=\n')
    expect(out).toContain('microvm_reuse_digest=\n')
    expect(await readFile(repo.log, 'utf8')).not.toContain('release view server-1.0.0')
  })

  it('does not reuse a microVM from a previous draft release', async () => {
    const repo = await repository()
    const first = await must(['git', 'rev-list', '--max-parents=0', 'HEAD'], repo.root)
    await must(['git', 'tag', 'server-1.0.0', first], repo.root)
    await writeFile(
      repo.state,
      JSON.stringify({
        releases: {
          'server-1.0.0': {
            assets: [
              {
                digest: 'sha256:abc123',
                name: 'pierre-linux-amd64.smolmachine'
              }
            ],
            body: '',
            isDraft: true,
            isPrerelease: false,
            name: 'server-1.0.0'
          }
        }
      })
    )
    const result = await run(
      ['bun', RELEASE_SCRIPT, 'prepare', 'server'],
      repo.root,
      releaseEnv(repo)
    )
    expect(result.exitCode).toBe(0)
    const out = await readFile(repo.output, 'utf8')
    expect(out).toContain('microvm_reuse_tag=\n')
    expect(out).toContain('microvm_reuse_digest=\n')
  })

  it('reconciles and publishes otto from package.json with generated installers and checksums', async () => {
    const repo = await repository()
    await mkdir(join(repo.root, 'etl'), { recursive: true })
    await writeFile(
      join(repo.root, 'etl/package.json'),
      `${JSON.stringify({ name: '@pierre/etl', version: '0.1.0' }, null, 2)}\n`
    )
    await writeFile(join(repo.root, 'etl/install.sh'), '#!/bin/sh\nTAG=__TAG__\n')
    await writeFile(join(repo.root, 'etl/install.ps1'), "$PinnedTag = '__TAG__'\n")
    await must(['git', 'add', '.'], repo.root)
    await must(['git', 'commit', '-m', 'otto 0.1.0'], repo.root)
    const head = await must(['git', 'rev-parse', 'HEAD'], repo.root)

    const prepared = await run(
      ['bun', RELEASE_SCRIPT, 'prepare', 'otto'],
      repo.root,
      releaseEnv(repo)
    )
    expect(prepared.exitCode).toBe(0)
    const out = await readFile(repo.output, 'utf8')
    expect(out).toContain('publish=true\n')
    expect(out).toContain('tag=otto-0.1.0\n')
    expect(out).toContain(`ref=${head}\n`)

    await must(['git', 'tag', 'otto-0.1.0', head], repo.root)
    const assets = join(repo.root, 'otto-assets')
    await mkdir(assets)
    for (const name of [
      'otto-linux-arm64',
      'otto-linux-x64',
      'otto-macos-arm64',
      'otto-windows-x64.exe'
    ]) {
      await writeFile(join(assets, name), `content:${name}`)
    }

    const published = await run(
      ['bun', RELEASE_SCRIPT, 'publish', 'otto', head, assets],
      repo.root,
      releaseEnv(repo)
    )
    expect(published.exitCode).toBe(0)
    expect(await readFile(join(assets, 'install.sh'), 'utf8')).toBe('#!/bin/sh\nTAG=otto-0.1.0\n')
    expect(await readFile(join(assets, 'install.ps1'), 'utf8')).toBe("$PinnedTag = 'otto-0.1.0'\n")
    const checksums = await readFile(join(assets, 'checksums.txt'), 'utf8')
    const expectedHash = new Bun.CryptoHasher('sha256')
      .update('content:otto-linux-x64')
      .digest('hex')
    expect(checksums).toContain(`${expectedHash}  otto-linux-x64\n`)
    expect(checksums).toContain('  install.sh\n')
    expect(checksums).toContain('  install.ps1\n')

    const state = JSON.parse(await readFile(repo.state, 'utf8'))
    expect(state.release.isDraft).toBe(false)
    expect(state.release.isLatest).toBe(false)
    expect(state.release.name).toBe('otto-0.1.0')
    expect(state.release.assets.map((a: { name: string }) => a.name).toSorted()).toEqual([
      'checksums.txt',
      'install.ps1',
      'install.sh',
      'otto-linux-arm64',
      'otto-linux-x64',
      'otto-macos-arm64',
      'otto-windows-x64.exe'
    ])
    const channels = state.channels
    expect(channels.isPrerelease).toBe(true)
    expect(channels.isLatest).toBe(false)
    expect(channels.assets.map((a: { name: string }) => a.name).toSorted()).toEqual([
      'otto-install.ps1',
      'otto-install.sh',
      'otto.json'
    ])
    const ottoChannel = JSON.parse(
      channels.assets.find((a: { name: string }) => a.name === 'otto.json').content
    )
    expect(ottoChannel.tag).toBe('otto-0.1.0')
    expect(Object.keys(ottoChannel.assets).toSorted()).toEqual([
      'checksums.txt',
      'install.ps1',
      'install.sh',
      'otto-linux-arm64',
      'otto-linux-x64',
      'otto-macos-arm64',
      'otto-windows-x64.exe'
    ])
  })

  it('generates cli install.sh and checksums.txt during publish', async () => {
    const repo = await repository()
    await mkdir(join(repo.root, 'cli/scripts'), { recursive: true })
    await writeFile(
      join(repo.root, 'cli/package.json'),
      `${JSON.stringify({ name: '@pierre/cli', version: '0.9.26' }, null, 2)}\n`
    )
    await writeFile(
      join(repo.root, 'cli/scripts/install.sh'),
      '#!/bin/sh\n# __CLI_TAG__\nTAG=__CLI_TAG__\n'
    )
    await must(['git', 'add', '.'], repo.root)
    await must(['git', 'commit', '-m', 'cli 0.9.26'], repo.root)
    const head = await must(['git', 'rev-parse', 'HEAD'], repo.root)
    await must(['git', 'tag', 'cli-0.9.26', head], repo.root)

    const assets = join(repo.root, 'cli-assets')
    await mkdir(assets)
    await writeFile(join(assets, 'pierre-cli-linux-x64'), 'cli-binary')

    const published = await run(
      ['bun', RELEASE_SCRIPT, 'publish', 'cli', head, assets],
      repo.root,
      releaseEnv(repo)
    )
    expect(published.exitCode).toBe(0)
    expect(await readFile(join(assets, 'install.sh'), 'utf8')).toBe(
      '#!/bin/sh\n# cli-0.9.26\nTAG=cli-0.9.26\n'
    )
    const checksums = await readFile(join(assets, 'checksums.txt'), 'utf8')
    const binaryHash = new Bun.CryptoHasher('sha256').update('cli-binary').digest('hex')
    expect(checksums).toContain(`${binaryHash}  pierre-cli-linux-x64\n`)
    expect(checksums).toContain('  install.sh\n')
    const state = JSON.parse(await readFile(repo.state, 'utf8'))
    expect(state.channels.assets.map((a: { name: string }) => a.name).toSorted()).toEqual([
      'cli-install.sh',
      'cli.json'
    ])
  })

  it('validates version bumps against a base commit with check-bump', async () => {
    const repo = await repository('1.0.0', '1.1.0')
    const first = await must(['git', 'rev-list', '--max-parents=0', 'HEAD'], repo.root)

    const bumped = await run(
      ['bun', RELEASE_SCRIPT, 'check-bump', 'server', first],
      repo.root,
      releaseEnv(repo)
    )
    expect(bumped.exitCode).toBe(0)

    const unchanged = await run(
      ['bun', RELEASE_SCRIPT, 'check-bump', 'server', repo.head],
      repo.root,
      releaseEnv(repo)
    )
    expect(unchanged.exitCode).toBe(1)
    expect(unchanged.stderr).toContain('must be greater than 1.1.0')

    await writeServerVersion(repo.root, '1.0.9')
    const downgraded = await run(
      ['bun', RELEASE_SCRIPT, 'check-bump', 'server', repo.head],
      repo.root,
      releaseEnv(repo)
    )
    expect(downgraded.exitCode).toBe(1)
    expect(downgraded.stderr).toContain('must be greater than 1.1.0')

    await writeServerVersion(repo.root, '1.2.0-beta.1')
    const invalid = await run(
      ['bun', RELEASE_SCRIPT, 'check-bump', 'server', first],
      repo.root,
      releaseEnv(repo)
    )
    expect(invalid.exitCode).toBe(1)
    expect(invalid.stderr).toContain('exact semver')
  })

  it('keeps Latest on desktop without writing a channel', async () => {
    const repo = await repository()
    await mkdir(join(repo.root, 'desktop'), { recursive: true })
    await writeFile(
      join(repo.root, 'desktop/package.json'),
      `${JSON.stringify({ name: '@pierre/desktop', version: '0.42.0' }, null, 2)}\n`
    )
    await must(['git', 'add', '.'], repo.root)
    await must(['git', 'commit', '-m', 'desktop 0.42.0'], repo.root)
    const head = await must(['git', 'rev-parse', 'HEAD'], repo.root)
    await must(['git', 'tag', '0.42.0', head], repo.root)

    const assets = join(repo.root, 'desktop-assets')
    await mkdir(assets)
    for (const name of [
      'RELEASES',
      'pierre-0.42.0-full.nupkg',
      'pierre-macos-arm64.zip',
      'pierre-macos.dmg',
      'pierre-win32-setup.exe'
    ]) {
      await writeFile(join(assets, name), `desktop:${name}`)
    }

    const published = await run(
      ['bun', RELEASE_SCRIPT, 'publish', 'desktop', head, assets],
      repo.root,
      releaseEnv(repo)
    )
    expect(published.exitCode).toBe(0)
    const state = JSON.parse(await readFile(repo.state, 'utf8'))
    expect(state.release.isLatest).toBe(true)
    expect(state.channels).toBeUndefined()
  })

  it('sync-channels reconciles all published products and skips absent ones', async () => {
    const repo = await repository()
    const digest = `sha256:${'ab'.repeat(32)}`
    await writeFile(
      repo.state,
      JSON.stringify({
        apiReleases: [
          [
            {
              tag_name: 'cli-0.9.25',
              draft: false,
              prerelease: false,
              assets: [
                { name: 'pierre-cli-linux-x64', digest },
                { name: 'install.sh', digest }
              ]
            },
            {
              tag_name: 'cli-0.9.99',
              draft: false,
              prerelease: true,
              assets: [{ name: 'pierre-cli-linux-x64', digest }]
            },
            {
              tag_name: 'server-0.41.0',
              draft: false,
              prerelease: false,
              assets: [{ name: 'pierre', digest }]
            },
            {
              tag_name: 'carl-2.0.0',
              draft: false,
              prerelease: true,
              assets: [{ name: 'model.zip', digest }]
            },
            {
              tag_name: 'mario-1.0.0',
              draft: false,
              prerelease: false,
              assets: [{ name: 'model.zip', digest }]
            },
            {
              tag_name: 'speech-1.1.0',
              draft: false,
              prerelease: false,
              assets: [{ name: 'model.gguf', digest }]
            },
            {
              tag_name: 'speech-9.9.9',
              draft: true,
              prerelease: false,
              assets: [{ name: 'model.gguf', digest }]
            }
          ]
        ],
        releases: {
          'cli-0.9.25': {
            assets: [
              {
                name: 'install.sh',
                digest,
                content: '#!/bin/sh\nTAG=cli-0.9.25\n'
              }
            ],
            body: '',
            isDraft: false,
            isPrerelease: false,
            name: 'cli-0.9.25'
          }
        }
      })
    )

    const synced = await run(['bun', RELEASE_SCRIPT, 'sync-channels'], repo.root, releaseEnv(repo))
    expect(synced.exitCode).toBe(0)
    const state = JSON.parse(await readFile(repo.state, 'utf8'))
    const channels = state.channels
    expect(channels.isPrerelease).toBe(true)
    expect(channels.isLatest).toBe(false)
    expect(channels.assets.map((a: { name: string }) => a.name).toSorted()).toEqual([
      'carl.json',
      'cli-install.sh',
      'cli.json',
      'mario.json',
      'server.json',
      'speech.json'
    ])
    function readChannel(name: string) {
      return JSON.parse(channels.assets.find((a: { name: string }) => a.name === name).content)
    }
    expect(readChannel('cli.json').tag).toBe('cli-0.9.25')
    expect(readChannel('server.json').tag).toBe('server-0.41.0')
    expect(readChannel('carl.json')).toEqual({
      tag: 'carl-2.0.0',
      assets: { 'model.zip': 'ab'.repeat(32) }
    })
    expect(readChannel('mario.json')).toEqual({
      tag: 'mario-1.0.0',
      assets: { 'model.zip': 'ab'.repeat(32) }
    })
    expect(readChannel('speech.json')).toEqual({
      tag: 'speech-1.1.0',
      assets: { 'model.gguf': 'ab'.repeat(32) }
    })
  })
})
