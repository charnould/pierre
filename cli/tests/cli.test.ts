import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'

import { versionGreater } from '../../shared/release-tag.ts'
import { cleanHost, type EnvMap, mergeConfiguration, parseHostArgs } from '../src/lib/config.ts'
import { acquireFileLock } from '../src/lib/file-lock.ts'
import { fetchProductChannel } from '../src/lib/github.ts'
import { renderStatus } from '../src/lib/output.ts'
import { createRuntime, Interrupted, runCommand } from '../src/lib/system.ts'
import { run } from '../src/main.ts'
import { CLI_VERSION } from '../src/version.ts'
import { tempRoot, testContext } from './support.ts'

describe('commands and privileges', () => {
  it('lists the commands', async () => {
    const root = await tempRoot('pierre-help-')
    const ctx = testContext(root)
    const verbs = [
      'install',
      'update',
      'restart',
      'backup',
      'restore',
      'reset',
      'logs',
      'env',
      'rotate-key',
      'remove'
    ]
    expect(await run([], ctx.ctx)).toBe(0)
    expect(
      ctx
        .out()
        .split('\n')
        .map((line) => line.trim().split(/\s+/)[0])
        .filter((verb) => verbs.includes(verb ?? ''))
    ).toEqual(verbs)
    expect(ctx.out()).toContain('Installe les services')
  })

  it('rejects an unknown command', async () => {
    const root = await tempRoot('pierre-help-')
    const ctx = testContext(root)
    expect(await run(['help'], ctx.ctx)).toBe(2)
    expect(await run(['configure'], ctx.ctx)).toBe(2)
    expect(ctx.err()).toContain('Commande inconnue.')
    expect(ctx.out()).toBe('')
  })

  it('prints only the cli release tag without root', async () => {
    const root = await tempRoot('pierre-version-')
    const ctx = testContext(root, { uid: () => 1000 })
    expect(await run(['--version'], ctx.ctx)).toBe(0)
    expect(ctx.out()).toBe(`${CLI_VERSION}\n`)
  })

  it('keeps the installer tag injectable at release time', async () => {
    const script = await Bun.file(join(import.meta.dir, '../scripts/install.sh')).text()
    expect(script).toContain('\nTAG=__CLI_TAG__\n')
  })

  it('shows the install usage before checking the machine', async () => {
    const root = await tempRoot('pierre-install-usage-')
    const ctx = testContext(root, {
      uid: () => 1000,
      arch: () => 'arm64',
      kvm: () => false
    })
    expect(await run(['install'], ctx.ctx)).toBe(2)
    expect(ctx.err()).toContain('Indiquez le domaine avec --host.')
    expect(ctx.out()).toContain('pierre install --host assistant.exemple.org')
  })

  it('requires root for maintenance and a KVM machine only for install', async () => {
    const root = await tempRoot('pierre-root-')
    const user = testContext(root, { uid: () => 1000 })
    await expect(run(['env'], user.ctx)).rejects.toThrow('Il faut être root.')
    await expect(run(['install', '--host', 'example.org'], user.ctx)).rejects.toThrow(
      'Il faut être root.'
    )
    const arm = testContext(root, { arch: () => 'arm64' })
    await expect(run(['install', '--host', 'example.org'], arm.ctx)).rejects.toThrow('x86_64')
    const noKvm = testContext(root, { kvm: () => false })
    await expect(run(['install', '--host', 'example.org'], noKvm.ctx)).rejects.toThrow('/dev/kvm')
  })

  it('serializes removal with other lifecycle commands', async () => {
    const root = await tempRoot('pierre-lock-remove-')
    const ctx = testContext(root, {
      canPrompt: true,
      readLine: async () => 'oui'
    })
    await Bun.write(ctx.ctx.runtime.paths.envFile, 'HOST=example.org\n')
    const release = acquireFileLock(ctx.ctx.runtime.paths.lockFile)
    expect(release).toBeFunction()
    try {
      expect(await run(['remove'], ctx.ctx)).toBe(1)
      expect(await Bun.file(ctx.ctx.runtime.paths.envFile).exists()).toBe(true)
    } finally {
      release?.()
    }
  })
})

describe('child processes', () => {
  it('drains stdout and stderr concurrently', async () => {
    const runtime = createRuntime()
    const result = await runCommand(runtime, process.execPath, [
      '-e',
      "await Bun.write(Bun.stderr, 'e'.repeat(256 * 1024)); await Bun.write(Bun.stdout, 'ok')"
    ])

    expect(result.code).toBe(0)
    expect(result.stdout).toBe('ok')
    expect(result.stderr).toHaveLength(256 * 1024)
  })

  it('interrupts the current child and leaves rollback commands available', async () => {
    let started = 0
    let killed = 0
    let finish: (result: { code: number; stdout: string; stderr: string }) => void = () => undefined
    const runtime = createRuntime({
      start: () => {
        started += 1
        if (started > 1) {
          return {
            finished: Promise.resolve({
              code: 0,
              stdout: 'restored',
              stderr: ''
            }),
            kill: () => undefined
          }
        }
        const finished = new Promise<{
          code: number
          stdout: string
          stderr: string
        }>((resolve) => {
          finish = resolve
        })
        return {
          finished,
          kill: () => {
            killed += 1
            finish({ code: 143, stdout: '', stderr: '' })
          }
        }
      }
    })

    const running = runCommand(runtime, 'activate', [])
    runtime.interrupt()

    await expect(running).rejects.toBeInstanceOf(Interrupted)
    expect(killed).toBe(1)
    expect(await runCommand(runtime, 'restore', [])).toEqual({
      code: 0,
      stdout: 'restored',
      stderr: ''
    })
  })
})

describe('status display', () => {
  it('keeps the status readable and colorless outside a terminal', async () => {
    const root = await tempRoot('pierre-status-')
    const ctx = testContext(root)
    const text = renderStatus(ctx.ctx, [
      { level: 'ok', label: 'Installation', value: 'complète' },
      {
        level: 'bad',
        label: 'Configuration',
        value: 'absente',
        hint: 'Installer : pierre install --host DOMAINE'
      },
      { level: 'warn', label: 'RCS', value: 'non paramétré' }
    ])
    expect(text).toContain('  PIERRE\n  Administration du serveur\n  pierre-ia.org')
    expect(text).not.toContain(CLI_VERSION)
    expect(text).toContain('install')
    expect(text).toContain('update')
    expect(text).toContain('Installe les services')
    expect(text).not.toContain('\u001b[')
    const updates = renderStatus(ctx.ctx, [
      { level: 'ok', label: 'carl', value: 'carl-1.0.0', next: 'carl-1.0.1' }
    ])
    expect(updates).toContain('carl-1.0.0')
    expect(updates).toContain('→ carl-1.0.1')
    expect(updates).not.toContain('\u001b[')
    ctx.ctx.runtime.columns = 48
    const narrow = renderStatus(ctx.ctx, [
      {
        level: 'ok',
        label: 'LLM',
        value: 'Anthropic · https://api.anthropic.com/very/long'
      }
    ])
    expect(narrow).toContain('PIERRE')
    expect(narrow).toContain('…')
  })

  it('renders the 16x16 sprite in truecolor/256color terminals and honors NO_COLOR', async () => {
    const root = await tempRoot('pierre-color-')
    const colored = testContext(root, {
      tty: true,
      env: { NO_COLOR: '', COLORTERM: 'truecolor' }
    })
    const coloredStatus = renderStatus(colored.ctx, [
      {
        level: 'ok',
        label: 'server',
        value: 'server-0.40.7',
        next: 'server-0.40.9'
      }
    ])
    expect(coloredStatus).toContain('\u001b[38;2;')
    expect(coloredStatus).toContain('▀')
    expect(coloredStatus).toContain('server-0.40.7\u001b[2m → \u001b[0m\u001b[33mserver-0.40.9')
    expect(coloredStatus).not.toContain('\u001b[2mserver-0.40.7')

    const ansi256 = testContext(root, {
      tty: true,
      env: { NO_COLOR: '', TERM: 'xterm-256color' }
    })
    expect(renderStatus(ansi256.ctx, [])).toContain('\u001b[38;5;')

    const plain = testContext(root, {
      tty: true,
      env: { NO_COLOR: '1', COLORTERM: 'truecolor' }
    })
    expect(
      renderStatus(plain.ctx, [{ level: 'ok', label: 'Site', value: 'https://exemple.org' }])
    ).not.toContain('\u001b[')
  })
})

describe('release channel resolution', () => {
  it('compares lowercase product tags', () => {
    expect(versionGreater('cli-0.9.2', 'cli-0.9.1')).toBe(true)
    expect(() => versionGreater('cli-0.9.2', 'CLI-0.9.1')).toThrow('Version illisible.')
  })

  it('reads product channels and rejects invalid responses', async () => {
    const root = await tempRoot('pierre-catalog-')
    const ok = testContext(root, {
      request: async (url) => ({
        status: 200,
        body: JSON.stringify({
          tag: 'server-0.41.0',
          assets: { pierre: 'a'.repeat(64) }
        }),
        url
      })
    })
    expect(await fetchProductChannel(ok.ctx, 'server')).toEqual({
      tag: 'server-0.41.0',
      assets: { pierre: 'a'.repeat(64) }
    })
    const failed = testContext(root, {
      request: async () => ({ status: 500, body: '', url: '' })
    })
    await expect(fetchProductChannel(failed.ctx, 'server')).rejects.toThrow(
      'Impossible de lire le canal server (500).'
    )
    const absent = testContext(root, {
      request: async () => ({ status: 404, body: '', url: '' })
    })
    expect(await fetchProductChannel(absent.ctx, 'server')).toBeNull()
    const broken = testContext(root, {
      request: async () => ({ status: 200, body: 'ok', url: '' })
    })
    await expect(fetchProductChannel(broken.ctx, 'server')).rejects.toThrow('illisible')
  })
})

describe('configuration parsing', () => {
  it('cleans the host and keeps only known values', () => {
    expect(cleanHost('https://gx.pierre-ia.org/admin')).toBe('gx.pierre-ia.org')
  })

  it('requires the host and rejects anything else', () => {
    expect(parseHostArgs(['--provider', 'openai']).ok).toBe(false)
    expect(parseHostArgs(['--host=example.org']).ok).toBe(false)
    const merged = mergeConfiguration({}, { host: 'https://example.org/admin' })
    expect(merged.ok).toBe(true)
    if (!merged.ok) return
    expect(merged.env.host).toBe('example.org')
    expect(merged.env).toMatchObject({
      publicChatPerMinute: '600',
      smolvmMaxActive: '96',
      smolvmPoolSize: '4',
      smolvmCpus: '2',
      smolvmMemoryMib: '512'
    })
  })

  it('keeps sizing settings when only the host changes', () => {
    const current: EnvMap = {
      HOST: 'example.org',
      SMOLVM_POOL_SIZE: '8'
    }
    const next = mergeConfiguration(current, { host: 'autre.exemple.org' })
    expect(next.ok).toBe(true)
    if (!next.ok) return
    expect(next.env.host).toBe('autre.exemple.org')
    expect(next.env.smolvmPoolSize).toBe('8')
  })
})
