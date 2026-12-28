import { closeSync, existsSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'

export class Exit extends Error {
  readonly code: number

  constructor(message: string, code = 1) {
    super(message)
    this.code = code
  }
}

export class CommandFailed extends Error {
  readonly code: number
  readonly output: string

  constructor(code: number, output: string) {
    super(output)
    this.code = code
    this.output = output
  }
}

export class Interrupted extends Error {}

type Env = Record<string, string | undefined>

type Paths = {
  home: string
  lockFile: string
  envFile: string
  keyFile: string
  installLog: string
  assetSourceFile: string
  serverRoot: string
  serverReleases: string
  serverCurrent: string
  bin: string
  cmd: string
  unitFile: string
  caddyFile: string
  caddyKeyFile: string
  caddyOwnerFile: string
  caddySourceFile: string
  smolvmBin: string
  smolvmCache: string
  smolvmData: string
  smolvmHome: string
  smolvmReleases: string
  smolvmRoot: string
  smolvmRuntime: string
}

export type CommandResult = { code: number; stdout: string; stderr: string }

export type SpawnOptions = {
  input?: string
  env?: Env
  stdoutFile?: string
  append?: boolean
  inherit?: boolean
}

type Child = {
  finished: Promise<CommandResult>
  kill: () => void
}

type HttpResult = { status: number; body: string; url: string }

type RequestOptions = {
  method?: string
  headers?: Record<string, string>
  body?: string
  timeoutMs?: number
}

type Palette = {
  cyan: string
  green: string
  yellow: string
  red: string
  bold: string
  dim: string
  reset: string
}

export type Runtime = {
  env: Env
  paths: Paths
  palette: Palette
  tty: boolean
  canPrompt: boolean
  columns: number
  uid: () => number
  arch: () => string
  kvm: () => boolean
  writeOut: (text: string) => void
  writeErr: (text: string) => void
  start: (command: string, args: string[], options?: SpawnOptions) => Child
  request: (url: string, options?: RequestOptions) => Promise<HttpResult>
  download: (url: string, dest: string) => Promise<void>
  sleep: (ms: number) => Promise<void>
  readLine: () => Promise<string | null>
  commandExists: (name: string) => boolean
  interrupt: () => void
  consumeInterrupt: () => boolean
  onInterrupt?: () => void
}

export type Context = {
  runtime: Runtime
  version: string
}

function envOr(env: Env, key: string, fallback: string) {
  const value = env[key]
  return value && value.length > 0 ? value : fallback
}

function resolvePaths(env: Env): Paths {
  const envFile = envOr(env, 'PIERRE_ENV_FILE', '/etc/pierre.env')
  const caddyFile = envOr(env, 'PIERRE_CADDY_FILE', '/etc/caddy/Caddyfile')
  const home = envOr(env, 'PIERRE_HOME_DIR', '/var/lib/pierre')
  const serverRoot = join(home, 'server')
  const serverCurrent = join(serverRoot, 'current')
  const smolvmRoot = envOr(env, 'PIERRE_SMOLVM_ROOT', '/usr/local/lib/smolvm')
  const smolvmHome = envOr(env, 'PIERRE_SMOLVM_HOME', join(home, 'smolvm'))
  const unitDir = envOr(env, 'PIERRE_UNIT_DIR', '/etc/systemd/system')
  return {
    home,
    lockFile: envOr(env, 'PIERRE_LOCK_FILE', '/run/lock/pierre.lock'),
    envFile,
    keyFile: envOr(env, 'PIERRE_KEY_FILE', '/etc/pierre.key'),
    installLog: envOr(env, 'PIERRE_INSTALL_LOG', '/var/log/pierre-install.log'),
    assetSourceFile: envOr(env, 'PIERRE_ASSET_SOURCE_FILE', '/etc/pierre-install-source'),
    serverRoot,
    serverReleases: join(serverRoot, 'releases'),
    serverCurrent,
    bin: join(serverCurrent, 'pierre'),
    cmd: envOr(env, 'PIERRE_CMD', '/usr/local/bin/pierre'),
    unitFile: join(unitDir, 'pierre.service'),
    caddyFile,
    caddyKeyFile: envOr(
      env,
      'PIERRE_CADDY_KEY_FILE',
      '/usr/share/keyrings/caddy-stable-archive-keyring.gpg'
    ),
    caddyOwnerFile: envOr(env, 'PIERRE_CADDY_OWNER_FILE', join(home, 'caddy-owned')),
    caddySourceFile: envOr(
      env,
      'PIERRE_CADDY_SOURCE_FILE',
      '/etc/apt/sources.list.d/caddy-stable.list'
    ),
    smolvmBin: envOr(env, 'PIERRE_SMOLVM_BIN', '/usr/local/bin/smolvm'),
    smolvmCache: join(smolvmHome, '.cache'),
    smolvmData: join(smolvmHome, '.local/share'),
    smolvmHome,
    smolvmRoot,
    smolvmReleases: join(smolvmRoot, 'releases'),
    smolvmRuntime: join(smolvmRoot, 'current')
  }
}

function paletteFor(enabled: boolean): Palette {
  return enabled
    ? {
        cyan: '\u001b[1m\u001b[36m',
        green: '\u001b[32m',
        yellow: '\u001b[33m',
        red: '\u001b[31m',
        bold: '\u001b[1m',
        dim: '\u001b[2m',
        reset: '\u001b[0m'
      }
    : {
        cyan: '',
        green: '',
        yellow: '',
        red: '',
        bold: '',
        dim: '',
        reset: ''
      }
}

function bunEnv(): Env {
  const env: Env = {}
  for (const [key, value] of Object.entries(Bun.env)) env[key] = value
  return env
}

function hasControllingTty() {
  try {
    const fd = openSync('/dev/tty', 'r')
    closeSync(fd)
    return true
  } catch {
    return false
  }
}

function defaultStart(command: string, args: string[], options?: SpawnOptions): Child {
  const env = options?.env ? { ...Bun.env, ...options.env } : undefined
  if (options?.inherit) {
    const proc = Bun.spawn([command, ...args], {
      stdout: 'inherit',
      stderr: 'inherit',
      stdin: 'inherit',
      env
    })
    return {
      finished: proc.exited.then((code) => ({ code, stdout: '', stderr: '' })),
      kill: () => proc.kill()
    }
  }
  const stdin = options?.input ? new TextEncoder().encode(options.input) : 'ignore'
  if (options?.stdoutFile) {
    const stdoutFd = openSync(options.stdoutFile, options.append ? 'a' : 'w')
    let proc: ReturnType<typeof Bun.spawn>
    try {
      proc = Bun.spawn([command, ...args], {
        stdout: stdoutFd,
        stderr: 'pipe',
        stdin,
        env
      })
    } catch (error) {
      closeSync(stdoutFd)
      throw error
    }
    const finished = (async () => {
      try {
        const stderr = await new Response(proc.stderr as ReadableStream<Uint8Array>).text()
        const code = await proc.exited
        return { code, stdout: '', stderr }
      } finally {
        closeSync(stdoutFd)
      }
    })()
    return { finished, kill: () => proc.kill() }
  }
  const proc = Bun.spawn([command, ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    stdin,
    env
  })
  const finished = (async () => {
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited
    ])
    return { code, stdout, stderr }
  })()
  return { finished, kill: () => proc.kill() }
}

async function defaultRequest(
  url: string,
  options?: RequestOptions,
  signal?: AbortSignal
): Promise<HttpResult> {
  const controller = new AbortController()
  function abort() {
    return controller.abort()
  }
  const timeout = setTimeout(() => controller.abort(), options?.timeoutMs ?? 10_000)
  signal?.addEventListener('abort', abort, { once: true })
  try {
    const response = await fetch(url, {
      method: options?.method ?? 'GET',
      headers: options?.headers,
      body: options?.body,
      redirect: 'follow',
      signal: controller.signal
    })
    return {
      status: response.status,
      body: await response.text(),
      url: response.url
    }
  } catch {
    return { status: 0, body: '', url }
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
  }
}

export type RuntimeOverrides = {
  env?: Env
  tty?: boolean
  canPrompt?: boolean
  columns?: number
  uid?: () => number
  arch?: () => string
  kvm?: () => boolean
  writeOut?: (text: string) => void
  writeErr?: (text: string) => void
  start?: Runtime['start']
  request?: Runtime['request']
  download?: Runtime['download']
  sleep?: Runtime['sleep']
  readLine?: Runtime['readLine']
  commandExists?: Runtime['commandExists']
}

export function createRuntime(overrides: RuntimeOverrides = {}): Runtime {
  const env = overrides.env ?? bunEnv()
  const paths = resolvePaths(env)
  const tty = overrides.tty ?? process.stdout.isTTY
  const columns = overrides.columns ?? Number(env['COLUMNS'] || process.stdout.columns || 80)
  let interrupted = false
  const runtime: Runtime = {
    env,
    paths,
    palette: paletteFor(tty && !env['NO_COLOR']),
    tty,
    canPrompt: overrides.canPrompt ?? hasControllingTty(),
    columns: Number.isFinite(columns) && columns > 0 ? columns : 80,
    uid: overrides.uid ?? (() => (typeof process.getuid === 'function' ? process.getuid() : 0)),
    arch: overrides.arch ?? (() => (process.arch === 'x64' ? 'x86_64' : process.arch)),
    kvm: overrides.kvm ?? (() => existsSync('/dev/kvm')),
    writeOut: overrides.writeOut ?? ((text) => process.stdout.write(text)),
    writeErr: overrides.writeErr ?? ((text) => process.stderr.write(text)),
    start: overrides.start ?? defaultStart,
    request:
      overrides.request ??
      ((url, options) => {
        const controller = new AbortController()
        return withInterrupt(
          runtime,
          () => controller.abort(),
          () => defaultRequest(url, options, controller.signal)
        )
      }),
    download:
      overrides.download ??
      (async (url, dest) => {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 120_000)
        try {
          await withInterrupt(
            runtime,
            () => controller.abort(),
            async () => {
              const response = await fetch(url, { signal: controller.signal })
              if (!response.ok)
                throw new CommandFailed(1, `Téléchargement impossible (${response.status}).`)
              await Bun.write(dest, response)
            }
          )
        } finally {
          clearTimeout(timeout)
        }
      }),
    sleep: overrides.sleep ?? ((ms) => Bun.sleep(ms)),
    readLine:
      overrides.readLine ??
      (() => {
        if (!existsSync('/dev/tty')) return Promise.resolve(null)
        const fd = openSync('/dev/tty', 'r')
        const decoder = new TextDecoder()
        const chunk = new Uint8Array(256)
        let text = ''
        try {
          for (;;) {
            const count = readSync(fd, chunk, 0, chunk.length, null)
            if (count <= 0) return Promise.resolve(null)
            text += decoder.decode(chunk.subarray(0, count), { stream: true })
            const end = text.indexOf('\n')
            if (end === -1) continue
            return Promise.resolve(text.slice(0, end).replace(/\r$/, ''))
          }
        } finally {
          closeSync(fd)
        }
      }),
    commandExists: overrides.commandExists ?? ((name) => Bun.which(name) !== null),
    interrupt: () => {
      if (interrupted) return
      interrupted = true
      try {
        runtime.onInterrupt?.()
      } catch {
        // Interrupt handler errors must not abort signal teardown.
      }
    },
    consumeInterrupt: () => {
      const value = interrupted
      interrupted = false
      return value
    },
    onInterrupt: undefined
  }
  return runtime
}

export async function runCommand(
  runtime: Runtime,
  command: string,
  args: string[],
  options?: SpawnOptions
): Promise<CommandResult> {
  const child = runtime.start(command, args, options)
  return withInterrupt(
    runtime,
    () => child.kill(),
    () => child.finished
  )
}

export async function must(
  runtime: Runtime,
  command: string,
  args: string[],
  options?: SpawnOptions
): Promise<CommandResult> {
  const result = await runCommand(runtime, command, args, options)
  if (result.code !== 0) {
    throw new CommandFailed(result.code, `${result.stdout}${result.stderr}`)
  }
  return result
}

export function requireRoot(runtime: Runtime) {
  if (runtime.uid() !== 0) throw new Exit('Il faut être root.')
}

export function requireMachine(runtime: Runtime) {
  requireRoot(runtime)
  if (runtime.arch() !== 'x86_64') throw new Exit('Il faut une machine x86_64.')
  if (!runtime.kvm()) {
    throw new Exit('Il faut /dev/kvm. Une machine sans KVM ne peut pas lancer les micro-VM.')
  }
}

export async function withInterrupt<T>(
  runtime: Runtime,
  handler: () => void,
  action: () => Promise<T>
): Promise<T> {
  const previous = runtime.onInterrupt
  runtime.onInterrupt = handler
  try {
    if (runtime.consumeInterrupt()) {
      handler()
      throw new Interrupted()
    }
    try {
      const value = await action()
      if (runtime.consumeInterrupt()) throw new Interrupted()
      return value
    } catch (error) {
      if (runtime.consumeInterrupt()) throw new Interrupted()
      throw error
    }
  } finally {
    runtime.onInterrupt = previous
  }
}
