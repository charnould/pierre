import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import type { Subprocess } from 'bun'
import { $ } from 'bun'

import { sha512Hex } from '../../shared/crypto'
import { assertCanonicalConversationId } from './ai-attachments'
import { issueLlmProxyToken, revokeLlmProxyToken } from './llm-proxy'
import {
  datastorePaths,
  minimalChildEnv,
  resolvePathWithin,
  SMOLMACHINE_PATH,
  SMOLVM_BIN
} from './paths'
import { PiRpcClient } from './pi-rpc'
import { type LlmType, type Providers, readAi, readProviders } from './providers'

type VmSlotPriority = 'high' | 'low'

export type HotPoolVm = {
  name: string
  slotKnowledgePath: string
  slotWorkPath: string
  piProcess: Subprocess<'pipe', 'pipe', 'inherit'> | null
  piClient: PiRpcClient | null
  providerFingerprint: string | null
  thinkingLevel: string | null
  detachWatcher: () => void
}

export type PierreInstance = {
  name: string
  knowledgePath: string
  workspacePath: string
  slotWorkPath?: string
  fromPool: boolean
  /** Long-lived exec subprocess that keeps Pi running inside the VM (stdin/stdout piped). */
  piProcess: Subprocess<'pipe', 'pipe', 'inherit'>
  /** Already-ready Pi RPC client returned by `activateHotPoolVm` (0 RPC on hot turn 1). */
  piClient?: PiRpcClient
  thinkingLevel: string
}

const DEFAULT_VM_CPUS = 2
const DEFAULT_VM_MEMORY_MIB = 512

/** Default smolvm virtio-net host gateway (forwards to host 127.0.0.1; TSI blocks localhost). */
const PIERRE_HOST_GATEWAY = '100.96.0.1'
/** Hostname mapped by smolvm to 100.96.0.1 in /etc/hosts; accepted by Ollama's Host check. */
const PIERRE_HOST_ALIAS = 'host.docker.internal'
const NODE_COMPILE_CACHE_PATH = '/opt/pierre/.node-cache'

/** Faster Pi RPC boot: skip extension/skill/template discovery and startup network I/O. */
const PI_LEAN_ARGS = ['--no-extensions', '-ns', '-np', '--no-themes', '--offline'] as const
export const PI_PACKAGE_PATH = '/opt/pierre'
export const PI_SYSTEM_PROMPT_PATH = '/opt/pierre/PI_SYSTEM_APPEND.md'

type QueuedSlotTask = {
  run: () => Promise<void>
}

const highQueue: QueuedSlotTask[] = []
const lowQueue: QueuedSlotTask[] = []
let slotRunning = false

function drainVmCreationSlot(): void {
  if (slotRunning) return
  const next = highQueue.shift() ?? lowQueue.shift()
  if (!next) return
  slotRunning = true
  void next.run().finally(() => {
    slotRunning = false
    drainVmCreationSlot()
  })
}

/**
 * Serializes `smolvm` machine lifecycle commands one at a time.
 * User-facing `high` tasks always run ahead of queued background `low` maintenance tasks.
 */
export function withVmCreationSlot<T>(
  task: () => Promise<T>,
  priority: VmSlotPriority = 'high'
): Promise<T> {
  return new Promise<T>((resolveTask, rejectTask) => {
    const entry: QueuedSlotTask = {
      run: async () => {
        try {
          resolveTask(await task())
        } catch (error) {
          rejectTask(error instanceof Error ? error : new Error(String(error), { cause: error }))
        }
      }
    }
    if (priority === 'high') highQueue.push(entry)
    else lowQueue.push(entry)
    drainVmCreationSlot()
  })
}

function positiveInteger(name: string, fallback: number): number {
  const raw = Bun.env[name] ?? String(fallback)
  const n = parseInt(raw, 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export function vmResources(): { cpus: number; memoryMiB: number } {
  return {
    cpus: positiveInteger('SMOLVM_CPUS', DEFAULT_VM_CPUS),
    memoryMiB: positiveInteger('SMOLVM_MEMORY_MIB', DEFAULT_VM_MEMORY_MIB)
  }
}

export function getSmolmachinePath(): string {
  const smolmachinePath = resolve(SMOLMACHINE_PATH)
  if (!existsSync(smolmachinePath)) {
    throw new Error(
      `Smolmachine not found: ${smolmachinePath}. Run \`bun server:microvm:macos\` for local development.`
    )
  }
  return smolmachinePath
}

function smolvmBlockIoArgs(): string[] {
  return process.platform === 'linux' ? ['--block-io', 'async'] : []
}

const SMOLVM_DISK_TEMPLATES = ['storage-template.ext4', 'overlay-template.ext4'] as const

/**
 * Ensures smolvm's lazily decompressed ext4 disk templates are readable by per-VM isolated UIDs.
 * Under root on Linux, smolvm 1.36.1 extracts `.ext4.zst` templates with mode 0600, which causes
 * libkrun VMM subprocesses (uid 2000000+) to fail with `-22 (EINVAL)` on virtio-blk open.
 * Returns `true` if at least one template's permissions were upgraded.
 */
export function ensureReadableSmolvmTemplates(smolvmBin: string = SMOLVM_BIN): boolean {
  const resolvedBin = isAbsolute(smolvmBin) ? smolvmBin : Bun.which(smolvmBin)
  if (!resolvedBin) return false
  let runtimeDir: string
  try {
    runtimeDir = dirname(realpathSync(resolvedBin))
  } catch {
    return false
  }
  let fixed = false
  for (const filename of SMOLVM_DISK_TEMPLATES) {
    const filePath = join(runtimeDir, filename)
    try {
      const mode = statSync(filePath).mode & 0o777
      if ((mode & 0o444) !== 0o444) {
        chmodSync(filePath, mode | 0o444)
        fixed = true
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.warn(`[SMOLVM] Failed to make disk template readable (${filePath}):`, error)
      }
    }
  }
  return fixed
}

export type SmolvmMachineInfo = {
  name: string
  state: string
  labels: Record<string, string>
}

export type CreateSmolvmMachineInput = {
  name: string
  knowledgePath: string
  workspacePath: string
  cpus: number
  memoryMiB: number
  labels?: Record<string, string>
}

type StartMachineDeps = {
  exec: (name: string, quiet: boolean) => Promise<{ exitCode: number; stderr: string }>
  repairTemplates: () => boolean
}

const defaultStartMachineDeps: StartMachineDeps = {
  exec: async (name, quiet) => {
    const cmd = $`${SMOLVM_BIN} machine start --name ${name}`.nothrow()
    const result = await (quiet ? cmd.quiet() : cmd)
    return {
      exitCode: result.exitCode,
      stderr: result.stderr.toString().trim()
    }
  },
  repairTemplates: () => (process.platform === 'linux' ? ensureReadableSmolvmTemplates() : false)
}

export async function listSmolvmMachines(): Promise<SmolvmMachineInfo[]> {
  try {
    const raw = (await $`${SMOLVM_BIN} machine ls --json`.json()) as unknown
    const rawMachines = Array.isArray(raw)
      ? (raw as unknown[])
      : raw && typeof raw === 'object' && Array.isArray((raw as { machines?: unknown }).machines)
        ? (raw as { machines: unknown[] }).machines
        : []
    const result: SmolvmMachineInfo[] = []
    for (const entry of rawMachines) {
      if (!entry || typeof entry !== 'object') continue
      const m = entry as { name?: unknown; state?: unknown; labels?: unknown }
      if (typeof m.name !== 'string') continue
      result.push({
        name: m.name,
        state: typeof m.state === 'string' ? m.state : '',
        labels:
          m.labels && typeof m.labels === 'object' && !Array.isArray(m.labels)
            ? (m.labels as Record<string, string>)
            : {}
      })
    }
    return result
  } catch {
    return []
  }
}

/** Unlocked smolvm CLI primitives — callers must hold `withVmCreationSlot`. */
const rawSmolvm = {
  async create(input: CreateSmolvmMachineInput): Promise<void> {
    const labelArgs = Object.entries(input.labels ?? {}).flatMap(([key, value]) => [
      '--label',
      `${key}=${value}`
    ])
    const result =
      await $`${SMOLVM_BIN} machine create --net --net-backend virtio-net ${smolvmBlockIoArgs()} --from ${getSmolmachinePath()} --name ${input.name} --cpus ${input.cpus} --mem ${input.memoryMiB} ${labelArgs} --volume ${input.knowledgePath}:/knowledge:ro --volume ${input.workspacePath}:/work`.nothrow()
    if (result.exitCode !== 0) {
      throw new Error(
        result.stderr.toString().trim() ||
          `Failed to create VM ${input.name} (exit ${result.exitCode})`
      )
    }
  },

  async start(
    name: string,
    options?: { quiet?: boolean },
    deps: StartMachineDeps = defaultStartMachineDeps
  ): Promise<void> {
    const quiet = options?.quiet === true
    deps.repairTemplates()
    for (let attempt = 0; ; attempt++) {
      const result = await deps.exec(name, quiet)
      if (result.exitCode === 0) return
      // If `machine start` lazily extracted a 0600 template, fix perms and retry (up to once per template).
      if (attempt < SMOLVM_DISK_TEMPLATES.length && deps.repairTemplates()) continue
      throw new Error(result.stderr || `Failed to start VM ${name} (exit ${result.exitCode})`)
    }
  },

  async stop(name: string): Promise<void> {
    await $`${SMOLVM_BIN} machine stop --name ${name}`.nothrow().quiet()
  },

  async remove(name: string): Promise<void> {
    await rawSmolvm.stop(name)
    await $`${SMOLVM_BIN} machine delete --name ${name} -f`.nothrow().quiet()
  }
}

export async function createSmolvmMachine(input: CreateSmolvmMachineInput): Promise<void> {
  await withVmCreationSlot(() => rawSmolvm.create(input), 'low')
}

export async function startSmolvmMachine(
  name: string,
  options?: { quiet?: boolean },
  deps: StartMachineDeps = defaultStartMachineDeps
): Promise<void> {
  await withVmCreationSlot(() => rawSmolvm.start(name, options, deps), 'low')
}

export async function stopSmolvmMachine(name: string): Promise<void> {
  await withVmCreationSlot(() => rawSmolvm.stop(name), 'low')
}

export async function removeSmolvmMachine(name: string): Promise<void> {
  await withVmCreationSlot(() => rawSmolvm.remove(name), 'low')
}

/** Stable attachment storage, deliberately outside directories rebuilt by the knowledge pipeline. */
export function getWorkspacesPath(configId: string): string {
  const workspacesRoot = resolvePathWithin(datastorePaths().root, 'workspaces')
  return resolvePathWithin(workspacesRoot, configId)
}

export function getConversationWorkspacePath(configId: string, convId: string): string {
  return resolvePathWithin(getWorkspacesPath(configId), assertCanonicalConversationId(convId))
}

/** Per-cold-VM read-only knowledge mount directory (sibling of workspacePath, never inside /work). */
export function getConversationKnowledgePath(configId: string, convId: string): string {
  return resolvePathWithin(
    getWorkspacesPath(configId),
    `.knowledge-${assertCanonicalConversationId(convId)}`
  )
}

export function getConversationUploadsPath(configId: string, convId: string): string {
  return resolvePathWithin(getConversationWorkspacePath(configId, convId), '_uploads')
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
const DEFAULT_BASE_URLS: Partial<Record<LlmType, string>> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com/v1'
}

export function guestBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    if (LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
      url.hostname = PIERRE_HOST_ALIAS
      return url.toString().replace(/\/+$/, '')
    }
  } catch {
    // Leave unparseable URL untouched.
  }
  return trimmed
}

function piProvider(llmType: LlmType | ''): '' | LlmType {
  return llmType
}

function warmOrigin(provider: '' | LlmType, guestUrl: string): string | null {
  if (guestUrl) {
    try {
      return new URL(guestUrl).origin
    } catch {
      // Fall through to provider default origin
    }
  }
  if (provider === 'anthropic') return 'https://api.anthropic.com'
  if (provider === 'openai') return 'https://api.openai.com'
  return null
}

export function piLaunch(
  providers: Providers = readProviders(),
  proxyToken?: string
): {
  provider: '' | LlmType
  envArgs: string[]
} {
  const { llmType, llmApiKey, llmBaseUrl, llmModel } = providers
  const provider = piProvider(llmType)
  const guestUrl = guestBaseUrl(llmBaseUrl)
  const model = llmModel.trim()
  const port = Number(Bun.env['BUN_PORT'] ?? 3000) || 3000
  const proxyBaseUrl = `http://${PIERRE_HOST_GATEWAY}:${port}/internal/llm`
  const envArgs: string[] = [
    '-e',
    `NODE_COMPILE_CACHE=${NODE_COMPILE_CACHE_PATH}`,
    '-e',
    `PIERRE_URL=http://${PIERRE_HOST_GATEWAY}:${port}`
  ]
  const warmUrl = warmOrigin(provider, guestUrl)
  if (warmUrl) envArgs.push('-e', `PIERRE_WARM_URL=${warmUrl}`)

  if (proxyToken && provider) {
    if (provider === 'openai-compatible' && model) {
      envArgs.push(
        '-e',
        'PIERRE_LLM_PROVIDER=openai-compatible',
        '-e',
        `PIERRE_LLM_BASE_URL=${proxyBaseUrl}`,
        '-e',
        `PIERRE_LLM_MODEL=${model}`,
        '-e',
        `PIERRE_LLM_API_KEY=${proxyToken}`
      )
    } else if (provider === 'openai') {
      envArgs.push(
        '-e',
        `OPENAI_API_KEY=${proxyToken}`,
        '-e',
        'PIERRE_LLM_PROVIDER=openai',
        '-e',
        `PIERRE_LLM_BASE_URL=${proxyBaseUrl}`
      )
    } else if (provider === 'anthropic') {
      envArgs.push(
        '-e',
        `ANTHROPIC_API_KEY=${proxyToken}`,
        '-e',
        'PIERRE_LLM_PROVIDER=anthropic',
        '-e',
        `PIERRE_LLM_BASE_URL=${proxyBaseUrl}`
      )
    }
    return { provider, envArgs }
  }

  if (provider === 'openai-compatible') {
    if (guestUrl && model) {
      envArgs.push(
        '-e',
        'PIERRE_LLM_PROVIDER=openai-compatible',
        '-e',
        `PIERRE_LLM_BASE_URL=${guestUrl}`,
        '-e',
        `PIERRE_LLM_MODEL=${model}`
      )
      if (llmApiKey) envArgs.push('-e', `PIERRE_LLM_API_KEY=${llmApiKey}`)
    }
  } else if (provider === 'openai' && llmApiKey) {
    envArgs.push('-e', `OPENAI_API_KEY=${llmApiKey}`)
    if (guestUrl && guestUrl !== DEFAULT_BASE_URLS.openai) {
      envArgs.push('-e', 'PIERRE_LLM_PROVIDER=openai', '-e', `PIERRE_LLM_BASE_URL=${guestUrl}`)
    }
  } else if (provider === 'anthropic' && llmApiKey) {
    envArgs.push('-e', `ANTHROPIC_API_KEY=${llmApiKey}`)
    if (guestUrl && guestUrl !== DEFAULT_BASE_URLS.anthropic) {
      envArgs.push('-e', 'PIERRE_LLM_PROVIDER=anthropic', '-e', `PIERRE_LLM_BASE_URL=${guestUrl}`)
    }
  }
  return { provider, envArgs }
}

/**
 * Computes a 16-char SHA-512 fingerprint of the active LLM provider configuration.
 * Never exposes the raw API key. Returns `null` when no provider/model is configured.
 */
export function providerFingerprint(providers: Providers = readProviders()): string | null {
  const provider = piProvider(providers.llmType)
  const model = providers.llmModel.trim()
  if (!provider || !model) return null
  const effort = readAi(providers).effort
  return sha512Hex(
    `${provider}|${providers.llmBaseUrl}|${model}|${effort}|${providers.llmApiKey}`
  ).slice(0, 16)
}

export function buildPiCommand(
  name: string,
  input: {
    provider: '' | LlmType
    envArgs: string[]
    model: string
    thinking?: string
  }
): string[] {
  return [
    SMOLVM_BIN,
    'machine',
    'exec',
    '--name',
    name,
    '-i',
    '-w',
    '/work',
    ...input.envArgs,
    '--',
    'pi',
    '--mode',
    'rpc',
    '--no-session',
    ...(input.provider ? ['--provider', input.provider] : []),
    '--model',
    input.model,
    ...(input.thinking ? ['--thinking', input.thinking] : []),
    ...PI_LEAN_ARGS,
    '--append-system-prompt',
    PI_SYSTEM_PROMPT_PATH,
    '-e',
    PI_PACKAGE_PATH
  ]
}

export function spawnPiProcess(name: string): {
  piProcess: Subprocess<'pipe', 'pipe', 'inherit'>
  thinkingLevel: string
} {
  const proxyToken = issueLlmProxyToken()
  const { provider, envArgs } = piLaunch(readProviders(), proxyToken)
  const ai = readAi()
  const piProcess = Bun.spawn<'pipe'>(
    buildPiCommand(name, {
      provider,
      envArgs,
      model: ai.model,
      thinking: ai.effort
    }),
    {
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'inherit',
      env: minimalChildEnv()
    }
  )

  void piProcess.exited.then((code) => {
    revokeLlmProxyToken(proxyToken)
    console.log(`[SMOLVM] Pi process exited with code ${code} for VM ${name}`)
  })

  return { piProcess, thinkingLevel: ai.effort }
}

function isWithinCanonicalRoot(canonicalRoot: string, candidate: string): boolean {
  const rel = relative(canonicalRoot, candidate)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

function linkOrCopyFile(sourceFile: string, targetFile: string): void {
  if (existsSync(targetFile)) return
  try {
    linkSync(sourceFile, targetFile)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EEXIST') return
    if (code === 'EXDEV') {
      copyFileSync(sourceFile, targetFile)
      return
    }
    throw error
  }
}

/**
 * Hardlinks a projected SQLite file into `<targetDir>/db.sqlite` (falling back to copy on EXDEV).
 * Always replaces any previous link so the VM receives the exact immutable projection inode.
 */
export function mountProjectionDb(projectionDbPath: string, targetDir: string): string {
  mkdirSync(targetDir, { recursive: true })
  const targetFile = join(targetDir, 'db.sqlite')
  rmSync(targetFile, { force: true })
  try {
    linkSync(projectionDbPath, targetFile)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EXDEV') {
      copyFileSync(projectionDbPath, targetFile)
    } else {
      throw error
    }
  }
  return targetFile
}

/**
 * Incrementally hardlinks files from `sourceDir` into `targetDir` (falling back to copy on EXDEV).
 * Ignores symlinks that escape `sourceDir` and preserves existing files/inodes in `targetDir`.
 */
export function syncDirectoryToSlot(sourceDir: string, targetDir: string): void {
  if (!existsSync(sourceDir)) return
  const canonicalSource = realpathSync(sourceDir)
  const resolvedTarget = resolve(targetDir)
  mkdirSync(resolvedTarget, { recursive: true })

  const visited = new Set<string>([canonicalSource])

  function walk(currentSource: string, currentTarget: string): void {
    for (const entry of readdirSync(currentSource, { withFileTypes: true })) {
      const srcPath = resolvePathWithin(currentSource, entry.name)
      const dstPath = resolvePathWithin(currentTarget, entry.name)

      if (entry.isSymbolicLink()) {
        let realTarget: string
        try {
          realTarget = realpathSync(srcPath)
        } catch {
          continue
        }
        if (!isWithinCanonicalRoot(canonicalSource, realTarget)) continue
        let targetStat
        try {
          targetStat = statSync(realTarget)
        } catch {
          continue
        }
        if (targetStat.isDirectory()) {
          if (visited.has(realTarget)) continue
          visited.add(realTarget)
          mkdirSync(dstPath, { recursive: true })
          walk(realTarget, dstPath)
        } else if (targetStat.isFile()) {
          linkOrCopyFile(realTarget, dstPath)
        }
        continue
      }

      if (entry.isDirectory()) {
        mkdirSync(dstPath, { recursive: true })
        walk(srcPath, dstPath)
      } else if (entry.isFile()) {
        linkOrCopyFile(srcPath, dstPath)
      }
    }
  }

  walk(canonicalSource, resolvedTarget)
}

/**
 * Removes all direct children of `dir` without removing `dir` itself so virtiofs mountpoint inodes stay intact.
 */
export function emptyDirectory(dir: string): void {
  const resolved = resolve(dir)
  if (!existsSync(resolved)) {
    mkdirSync(resolved, { recursive: true })
    return
  }
  for (const entry of readdirSync(resolved)) {
    rmSync(resolvePathWithin(resolved, entry), {
      recursive: true,
      force: true
    })
  }
}

/**
 * Attaches a conversation's projected SQLite database and workspace files to a pre-booted hot pool VM.
 * Reuses the already-running Pi RPC client on hot hits (0 RPC before the first prompt).
 */
export async function activateHotPoolVm(
  slot: HotPoolVm,
  projectionDbPath: string,
  workspacePath: string
): Promise<PierreInstance> {
  mountProjectionDb(projectionDbPath, slot.slotKnowledgePath)
  syncDirectoryToSlot(workspacePath, slot.slotWorkPath)

  const currentFp = providerFingerprint()
  if (
    slot.piClient &&
    slot.piProcess &&
    currentFp !== null &&
    slot.providerFingerprint === currentFp
  ) {
    return {
      name: slot.name,
      knowledgePath: slot.slotKnowledgePath,
      workspacePath,
      slotWorkPath: slot.slotWorkPath,
      fromPool: true,
      piProcess: slot.piProcess,
      piClient: slot.piClient,
      thinkingLevel: slot.thinkingLevel ?? readAi().effort
    }
  }

  slot.piClient?.dispose()
  try {
    slot.piProcess?.kill()
  } catch {
    // Process may already have exited.
  }

  const { piProcess, thinkingLevel } = spawnPiProcess(slot.name)
  const piClient = new PiRpcClient(piProcess)
  try {
    await piClient.waitForReady()
  } catch (error) {
    piClient.dispose()
    try {
      piProcess.kill()
    } catch {
      // Process may already have exited.
    }
    throw error
  }

  console.log(`[SMOLVM] Hot pool VM ${slot.name} activated with fresh Pi`)
  return {
    name: slot.name,
    knowledgePath: slot.slotKnowledgePath,
    workspacePath,
    slotWorkPath: slot.slotWorkPath,
    fromPool: true,
    piProcess,
    piClient,
    thinkingLevel
  }
}

type ColdInstanceDeps = {
  create: (input: CreateSmolvmMachineInput) => Promise<void>
  start: (name: string) => Promise<void>
  spawn: (name: string) => ReturnType<typeof spawnPiProcess>
  remove: (name: string) => Promise<void>
}

const defaultColdInstanceDeps: ColdInstanceDeps = {
  create: (input) => rawSmolvm.create(input),
  start: (name) => rawSmolvm.start(name),
  spawn: spawnPiProcess,
  remove: (name) => rawSmolvm.remove(name)
}

/**
 * Creates and starts a smolVM instance for a Pierre conversation (slow fallback path).
 * Used when the VM pool is empty. Hardlinks the projection DB into a sibling `.knowledge-<convId>`
 * directory mounted `:ro` at `/knowledge` (isolated from `/work` and LRU eviction).
 */
export async function createPierreInstance(
  convId: string,
  configId: string,
  projectionDbPath: string,
  deps: ColdInstanceDeps = defaultColdInstanceDeps
): Promise<PierreInstance> {
  const name = convId
  const knowledgePath = getConversationKnowledgePath(configId, convId)
  mountProjectionDb(projectionDbPath, knowledgePath)
  const workspacePath = getConversationWorkspacePath(configId, convId)
  const { cpus, memoryMiB } = vmResources()
  mkdirSync(workspacePath, { recursive: true })

  const { piProcess, thinkingLevel } = await withVmCreationSlot(async () => {
    await deps.create({ name, knowledgePath, workspacePath, cpus, memoryMiB })
    try {
      await deps.start(name)
      return deps.spawn(name)
    } catch (error) {
      await deps.remove(name).catch((cleanupError) => {
        console.error(`[SMOLVM] Failed to clean up VM ${name}:`, cleanupError)
      })
      throw error
    }
  }, 'high')

  console.log(`[SMOLVM] VM ${name} ready — Pi RPC subprocess started`)
  return {
    name,
    knowledgePath,
    workspacePath,
    fromPool: false,
    piProcess,
    thinkingLevel
  }
}
