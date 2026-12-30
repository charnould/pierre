import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { Context } from 'hono'

import type { ActivityModule } from '../../shared/activities'
import { constantTimeEqual, randomToken, sha512, sha512Hex } from '../../shared/crypto'
import type { TimelineAnchor } from '../../shared/timeline'
import { cleanupConversationWorkspace } from './ai-attachments'
import { datastorePaths, resolvePathWithin } from './paths'
import { PiRpcClient } from './pi-rpc'
import {
  activateHotPoolVm,
  createPierreInstance,
  getConversationUploadsPath,
  getConversationWorkspacePath,
  getKnowledgePath,
  getWorkspacesPath,
  listSmolvmMachines,
  type PierreInstance,
  removeSmolvmMachine,
  syncDirectoryToSlot
} from './smolvm'
import { POOL_PREFIX, recyclePoolVm, refreshPoolProviders, takePoolVm } from './vm-pool'

// How long a VM lives without any activity before being destroyed
const INACTIVITY_TIMEOUT_MS = Number(Bun.env['VM_INACTIVITY_TIMEOUT_MS'] ?? 10 * 60 * 1000)
const CONFIGURED_UI_RESPONSE_TIMEOUT = Number(Bun.env['UI_RESPONSE_TIMEOUT_MS'] ?? 5 * 60 * 1000)
export const UI_RESPONSE_TIMEOUT_MS = Number.isFinite(CONFIGURED_UI_RESPONSE_TIMEOUT)
  ? Math.min(10 * 60 * 1000, Math.max(1_000, CONFIGURED_UI_RESPONSE_TIMEOUT))
  : 5 * 60 * 1000

// ---------------------------------------------------------------------------
// VM registry
// ---------------------------------------------------------------------------

export const VM_RUNTIME_DIR = '.runtime'
export const VM_TOKEN_RELPATH = `${VM_RUNTIME_DIR}/token`
export const VM_TOOLS_RELPATH = `${VM_RUNTIME_DIR}/tools.json`
export const MAX_TIMELINE_CALLS_PER_VM = 30
const PROXY_HEADERS = ['x-forwarded-for', 'forwarded', 'x-real-ip', 'via'] as const

export type RuntimeToolsManifest = {
  tools: readonly string[]
  skills: readonly string[]
}

export type TimelineGrantSpec = {
  allowedLeaseIds?: ReadonlySet<string>
  allowedReclamationIds?: ReadonlySet<string>
  allowedLotIds?: ReadonlySet<string>
  allowLedger: boolean
  allowedContexts: ReadonlySet<ActivityModule>
}

type ActivityGrantSpec = {
  module: ActivityModule
  targetRef: string
  invoker: string
  sourceActivityId: number
  convId: string
  allowedTaskActions: readonly string[]
  maxNotes: number
  maxTasks: number
}

export type VmGrantSpec = {
  timeline?: TimelineGrantSpec
  activity?: ActivityGrantSpec
}

export type ActiveTimelineGrant = TimelineGrantSpec & {
  calls: number
}

export type ActiveActivityGrant = ActivityGrantSpec & {
  notes: number
  tasks: number
}

export type ActiveVmGrant = {
  timeline?: ActiveTimelineGrant
  activity?: ActiveActivityGrant
}

type VmEntry = {
  instance: PierreInstance
  configId: string
  ownerKey: string | null
  piClient: PiRpcClient
  thinkingLevel: string
  recyclePoolVm: typeof recyclePoolVm
  destroyColdMachine: (name: string) => Promise<void>
  timer: ReturnType<typeof setTimeout> | null
  activeRequests: number
  pendingUiRequest: PendingUiRequest | null
  vmGrantHash: string | null
  uploadsSignature: string
}

function uploadsDirSignature(uploadsDir: string): string {
  if (!existsSync(uploadsDir)) return ''
  try {
    const entries = readdirSync(uploadsDir, { withFileTypes: true })
    if (entries.length === 0) return ''
    return entries
      .map((entry) => {
        try {
          const stat = statSync(join(uploadsDir, entry.name))
          return `${entry.name}:${stat.size}:${stat.mtimeMs}`
        } catch {
          return entry.name
        }
      })
      .toSorted()
      .join('|')
  } catch {
    return ''
  }
}

export type UiResponseCapability = {
  requestId: string
  responseSecretHash: Uint8Array
  consumed: boolean
}

type PendingUiRequest = UiResponseCapability & {
  toolCallId: string
  onSettled: () => void
  timeout: ReturnType<typeof setTimeout> | null
}

const registry = new Map<string, VmEntry>()
const vmGrantsByHash = new Map<string, ActiveVmGrant>()
const conversationReservations = new Map<string, number>()
const deferredDestructions = new Set<string>()
const pendingCreations = new Set<string>()
const pendingAcquisitions = new Map<string, Promise<VmEntry>>()

function maxActiveVms(): number {
  const value = Number(Bun.env['SMOLVM_MAX_ACTIVE'] ?? 96)
  return Number.isSafeInteger(value) && value > 0 ? value : 96
}

function vmCapacityUsed(): number {
  return new Set([...registry.keys(), ...conversationReservations.keys(), ...pendingCreations]).size
}

export type AcquireVmDependencies = {
  createInstance: typeof createPierreInstance
  destroyColdMachine: (name: string) => Promise<void>
  activateHotPoolVm: typeof activateHotPoolVm
  takePoolVm: typeof takePoolVm
  recyclePoolVm: typeof recyclePoolVm
  createClient: (instance: PierreInstance) => PiRpcClient
}

const defaultAcquireVmDependencies: AcquireVmDependencies = {
  createInstance: createPierreInstance,
  destroyColdMachine: removeSmolvmMachine,
  activateHotPoolVm,
  takePoolVm,
  recyclePoolVm,
  createClient: (instance) => new PiRpcClient(instance.piProcess)
}

function armTimer(convId: string, entry: VmEntry): void {
  if (entry.timer || entry.activeRequests > 0 || isConversationReserved(convId)) return
  entry.timer = setTimeout(() => {
    entry.timer = null
    console.log(`[VM_REGISTRY] Inactivity timeout — destroying VM for conv=${convId}`)
    destroyVm(convId).catch((e) => console.error('[VM_REGISTRY] Destroy error:', e))
  }, INACTIVITY_TIMEOUT_MS)
}

function isConversationReserved(convId: string): boolean {
  return (conversationReservations.get(convId) ?? 0) > 0
}

export function conversationReservationCount(convId: string): number {
  return conversationReservations.get(convId) ?? 0
}

/**
 * Protects a conversation's staging directory without creating or acquiring a VM.
 * The returned release function is idempotent and does not affect activeRequests.
 */
export function reserveConversation(convId: string): () => void {
  conversationReservations.set(convId, conversationReservationCount(convId) + 1)
  const entry = registry.get(convId)
  if (entry?.timer) {
    clearTimeout(entry.timer)
    entry.timer = null
  }

  let released = false
  return () => {
    if (released) return
    released = true

    const remaining = Math.max(0, conversationReservationCount(convId) - 1)
    if (remaining > 0) {
      conversationReservations.set(convId, remaining)
      return
    }
    conversationReservations.delete(convId)

    const current = registry.get(convId)
    if (!current) {
      deferredDestructions.delete(convId)
      return
    }
    if (current.activeRequests > 0) return
    if (deferredDestructions.delete(convId)) {
      void destroyVm(convId)
      return
    }
    armTimer(convId, current)
  }
}

export function tryReserveConversation(convId: string): (() => void) | null {
  const known =
    registry.has(convId) || conversationReservations.has(convId) || pendingCreations.has(convId)
  if (!known && vmCapacityUsed() >= maxActiveVms()) return null
  return reserveConversation(convId)
}

/** Returns true if a VM is already running for the given conversation. */
export function hasVm(convId: string): boolean {
  return registry.has(convId)
}

/** Returns the owner key of a running conversation VM (`null` for anonymous, `undefined` when absent). */
export function vmOwnerKey(convId: string): string | null | undefined {
  const entry = registry.get(convId)
  return entry ? entry.ownerKey : undefined
}

function hashVmToken(token: string): string {
  return sha512Hex(token)
}

function generateVmToken(): string {
  return randomToken(32)
}

export function hasTimelineGrantScope(
  grant: TimelineGrantSpec | null | undefined
): grant is TimelineGrantSpec {
  if (!grant) return false
  return (
    (grant.allowedLeaseIds?.size ?? 0) > 0 ||
    (grant.allowedReclamationIds?.size ?? 0) > 0 ||
    (grant.allowedLotIds?.size ?? 0) > 0
  )
}

function writeFileAtomic(filePath: string, content: string, mode?: number): void {
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true })
  const tmpPath = `${filePath}.tmp-${process.pid}-${randomToken(6)}`
  try {
    writeFileSync(tmpPath, content, mode !== undefined ? { mode } : undefined)
    renameSync(tmpPath, filePath)
  } catch (error) {
    try {
      rmSync(tmpPath, { force: true })
    } catch {
      // Best-effort cleanup of temp file.
    }
    throw error
  }
}

export function writeVmRuntimeTools(workRoot: string, manifest: RuntimeToolsManifest): void {
  writeFileAtomic(join(workRoot, VM_TOOLS_RELPATH), `${JSON.stringify(manifest)}\n`)
}

function setEntryVmGrant(entry: VmEntry, grant: VmGrantSpec | null): void {
  if (entry.vmGrantHash !== null) {
    vmGrantsByHash.delete(entry.vmGrantHash)
    entry.vmGrantHash = null
  }
  const workRoot = entry.instance.slotWorkPath ?? entry.instance.workspacePath
  const tokenPath = join(workRoot, VM_TOKEN_RELPATH)
  const timeline = hasTimelineGrantScope(grant?.timeline) ? grant.timeline : undefined
  const activity = grant?.activity
  if (!timeline && !activity) {
    if (existsSync(tokenPath)) rmSync(tokenPath, { force: true })
    return
  }
  const token = generateVmToken()
  const hash = hashVmToken(token)
  writeFileAtomic(tokenPath, `${token}\n`, 0o600)
  vmGrantsByHash.set(hash, {
    ...(timeline ? { timeline: { ...timeline, calls: 0 } } : {}),
    ...(activity ? { activity: { ...activity, notes: 0, tasks: 0 } } : {})
  })
  entry.vmGrantHash = hash
}

export function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null
  const trimmed = header.trim()
  if (trimmed.toLowerCase() === 'bearer') return ''
  if (trimmed.slice(0, 7).toLowerCase() !== 'bearer ') return null
  return trimmed.slice(7).trim()
}

function findVmGrant(token: string): ActiveVmGrant | null {
  if (!token) return null
  return vmGrantsByHash.get(hashVmToken(token)) ?? null
}

export function resolveVmBearerGrant(c: Context):
  | { ok: true; grant: ActiveVmGrant }
  | {
      ok: false
      status: 401 | 403
      code: 'unauthorized' | 'forbidden'
      message: string
    } {
  const bearer = extractBearerToken(c.req.header('authorization'))
  if (bearer === null) {
    return {
      ok: false,
      status: 401,
      code: 'unauthorized',
      message: 'Authentication required'
    }
  }
  if (PROXY_HEADERS.some((header) => c.req.header(header) !== undefined)) {
    return {
      ok: false,
      status: 403,
      code: 'forbidden',
      message: 'Direct internal access required'
    }
  }
  const grant = findVmGrant(bearer)
  if (!grant) {
    return {
      ok: false,
      status: 401,
      code: 'unauthorized',
      message: 'Authentication required'
    }
  }
  return { ok: true, grant }
}

export function authorizeTimelineGrantCall(
  grant: ActiveTimelineGrant,
  anchor: TimelineAnchor
): { ok: true } | { ok: false; status: 403 | 429; code: string; message: string } {
  const authorized =
    anchor.type === 'bail'
      ? (grant.allowedLeaseIds?.has(anchor.id) ?? false)
      : anchor.type === 'reclamation'
        ? (grant.allowedReclamationIds?.has(anchor.id) ?? false)
        : (grant.allowedLotIds?.has(anchor.id) ?? false)
  if (!authorized) {
    return {
      ok: false,
      status: 403,
      code: 'forbidden',
      message: 'Target not authorized'
    }
  }
  if (grant.calls >= MAX_TIMELINE_CALLS_PER_VM) {
    return {
      ok: false,
      status: 429,
      code: 'rate_limited',
      message: 'Timeline call limit reached for this session'
    }
  }
  grant.calls++
  return { ok: true }
}

export function authorizeActivityGrantCall(
  grant: ActiveActivityGrant,
  type: 'note' | 'tache'
): { ok: true } | { ok: false; status: 429; code: 'rate_limited'; message: string } {
  if (type === 'note') {
    if (grant.notes >= grant.maxNotes) {
      return {
        ok: false,
        status: 429,
        code: 'rate_limited',
        message: 'Note limit reached for this session'
      }
    }
    grant.notes++
    return { ok: true }
  }
  if (grant.tasks >= grant.maxTasks) {
    return {
      ok: false,
      status: 429,
      code: 'rate_limited',
      message: 'Task limit reached for this session'
    }
  }
  grant.tasks++
  return { ok: true }
}

export function vmActivityGrantCounts(convId: string): { notes: number; tasks: number } | null {
  const entry = registry.get(convId)
  if (!entry?.vmGrantHash) return null
  const activity = vmGrantsByHash.get(entry.vmGrantHash)?.activity
  return activity ? { notes: activity.notes, tasks: activity.tasks } : null
}

/**
 * Returns the VM entry for `convId`, acquiring a hot pool VM or creating a cold VM if needed.
 * Increments the active-request counter and pauses the inactivity timer so a
 * long-running turn cannot be killed mid-stream. Call `releaseVm` when done.
 */
export async function acquireVm(
  convId: string,
  configId: string,
  dependencies: AcquireVmDependencies = defaultAcquireVmDependencies,
  ownerKey: string | null = null,
  vmGrant?: VmGrantSpec | null,
  knowledgeProfileId?: string
): Promise<VmEntry> {
  const inflight = pendingAcquisitions.get(convId)
  if (inflight) {
    await inflight.catch(() => {})
    return acquireVm(convId, configId, dependencies, ownerKey, vmGrant, knowledgeProfileId)
  }
  const acquisition = acquireVmInternal(
    convId,
    configId,
    dependencies,
    ownerKey,
    vmGrant,
    knowledgeProfileId
  )
  pendingAcquisitions.set(convId, acquisition)
  try {
    return await acquisition
  } finally {
    if (pendingAcquisitions.get(convId) === acquisition) {
      pendingAcquisitions.delete(convId)
    }
  }
}

async function acquireVmInternal(
  convId: string,
  configId: string,
  dependencies: AcquireVmDependencies = defaultAcquireVmDependencies,
  ownerKey: string | null = null,
  vmGrant?: VmGrantSpec | null,
  knowledgeProfileId?: string
): Promise<VmEntry> {
  let entry = registry.get(convId)

  if (entry) {
    if (entry.configId !== configId) {
      console.warn(
        `[VM_REGISTRY] configId mismatch for conv=${convId}: destroying VM (was ${entry.configId}, need ${configId})`
      )
      await teardownVmEntry(convId, entry, {
        preserveUploads: true,
        throwOnDestroyError: true
      })
    } else {
      if (entry.timer) {
        clearTimeout(entry.timer)
        entry.timer = null
      }
      entry.activeRequests++
      if (vmGrant !== undefined) {
        setEntryVmGrant(entry, vmGrant)
      }
      if (entry.instance.slotWorkPath) {
        const uploadsPath = getConversationUploadsPath(configId, convId)
        const signature = uploadsDirSignature(uploadsPath)
        if (signature !== entry.uploadsSignature) {
          syncDirectoryToSlot(uploadsPath, join(entry.instance.slotWorkPath, '_uploads'))
          entry.uploadsSignature = signature
        }
      }
      return entry
    }
  }

  const reserved = isConversationReserved(convId)
  if (!reserved && !pendingCreations.has(convId) && vmCapacityUsed() >= maxActiveVms()) {
    throw new Error('VM capacity reached')
  }
  pendingCreations.add(convId)
  console.log(`[VM_REGISTRY] Creating VM for conv=${convId} config=${configId}`)
  const knowledgePath = getKnowledgePath(knowledgeProfileId ?? configId)
  const workspacePath = getConversationWorkspacePath(configId, convId)
  const poolSlot = dependencies.takePoolVm()
  let instance: PierreInstance
  try {
    if (poolSlot) {
      console.log(`[VM_REGISTRY] Using hot pool VM ${poolSlot.name} for conv=${convId}`)
      instance = await dependencies.activateHotPoolVm(poolSlot, knowledgePath, workspacePath)
    } else {
      console.log(`[VM_REGISTRY] Pool empty — creating VM from .smolmachine for conv=${convId}`)
      instance = await dependencies.createInstance(
        convId,
        configId,
        undefined,
        knowledgeProfileId ?? configId
      )
    }
  } catch (error) {
    pendingCreations.delete(convId)
    if (poolSlot) {
      void dependencies
        .recyclePoolVm(poolSlot.name)
        .catch((e) => console.error(`[VM_REGISTRY] Cleanup error for ${poolSlot.name}:`, e))
    }
    throw error
  }

  let piClient: PiRpcClient | undefined = instance.piClient
  if (piClient) {
    pendingCreations.delete(convId)
  } else {
    try {
      piClient = dependencies.createClient(instance)
      await piClient.waitForReady()
      console.log(`[VM_REGISTRY] PiRpcClient ready for conv=${convId}`)
    } catch (err) {
      console.error(`[VM_REGISTRY] Pi RPC init failed for conv=${convId}, cleaning up VM:`, err)
      piClient?.dispose()
      try {
        instance.piProcess.kill()
      } catch {
        // Process may already have exited.
      }
      if (instance.fromPool) {
        void dependencies
          .recyclePoolVm(instance.name)
          .catch((e) => console.error('[VM_REGISTRY] Cleanup error:', e))
      } else {
        await dependencies
          .destroyColdMachine(instance.name)
          .catch((e) => console.error('[VM_REGISTRY] Cleanup error:', e))
      }
      throw err
    } finally {
      pendingCreations.delete(convId)
    }
  }

  const readyClient = piClient
  entry = {
    instance,
    configId,
    ownerKey,
    piClient: readyClient,
    thinkingLevel: instance.thinkingLevel,
    recyclePoolVm: dependencies.recyclePoolVm,
    destroyColdMachine: dependencies.destroyColdMachine,
    timer: null,
    activeRequests: 1,
    pendingUiRequest: null,
    vmGrantHash: null,
    uploadsSignature: instance.slotWorkPath
      ? uploadsDirSignature(getConversationUploadsPath(configId, convId))
      : ''
  }
  if (vmGrant !== undefined) {
    setEntryVmGrant(entry, vmGrant)
  }
  registry.set(convId, entry)
  readyClient.onClose(() => {
    const current = registry.get(convId)
    if (!current || current.piClient !== readyClient) return
    console.warn(`[VM_REGISTRY] Pi process closed unexpectedly for conv=${convId}`)
    if (current.activeRequests > 0 || isConversationReserved(convId)) {
      deferredDestructions.add(convId)
      return
    }
    void teardownVmEntry(convId, current, { preserveUploads: false })
  })
  return entry
}

/**
 * Decrements the active-request counter for `convId`.
 * When it reaches zero, arms the inactivity timer.
 */
export function releaseVm(convId: string): void {
  const entry = registry.get(convId)
  if (!entry) return

  entry.activeRequests = Math.max(0, entry.activeRequests - 1)
  if (entry.activeRequests > 0 || isConversationReserved(convId)) return
  if (deferredDestructions.delete(convId)) {
    void destroyVm(convId)
    return
  }
  armTimer(convId, entry)
}

/**
 * Records the RPC input request that Pi itself is awaiting. This stores only
 * correlation and ownership metadata; Pi owns the pending promise.
 */
export function registerPendingUiRequest(
  convId: string,
  request: { requestId: string; toolCallId: string; responseSecret: string },
  onSettled: () => void
): boolean {
  const entry = registry.get(convId)
  if (!entry || entry.pendingUiRequest) return false

  const pending: PendingUiRequest = {
    requestId: request.requestId,
    toolCallId: request.toolCallId,
    responseSecretHash: hashResponseSecret(request.responseSecret),
    consumed: false,
    onSettled,
    timeout: null
  }
  entry.pendingUiRequest = pending
  pending.timeout = scheduleUiResponseExpiry(() => {
    if (entry.pendingUiRequest !== pending || !expireUiResponseCapability(pending)) return
    pending.timeout = null
    entry.pendingUiRequest = null
    entry.piClient.sendRaw({
      type: 'extension_ui_response',
      id: pending.requestId,
      cancelled: true
    })
    pending.onSettled()
  })
  return true
}

export function expireUiResponseCapability(capability: UiResponseCapability): boolean {
  if (capability.consumed) return false
  capability.consumed = true
  return true
}

export function scheduleUiResponseExpiry(
  onExpire: () => void,
  timeoutMs = UI_RESPONSE_TIMEOUT_MS
): ReturnType<typeof setTimeout> {
  return setTimeout(onExpire, timeoutMs)
}

export function hashResponseSecret(secret: string): Uint8Array {
  return sha512(secret)
}

/** Compares fixed-size hashes so invalid secret lengths do not leak timing information. */
export function matchesResponseSecret(expectedHash: Uint8Array, candidate: string): boolean {
  return constantTimeEqual(expectedHash, hashResponseSecret(candidate))
}

/** Atomically validates and spends a single-use UI response capability. */
export function consumeUiResponseCapability(
  capability: UiResponseCapability,
  requestId: string,
  responseSecret: string
): boolean {
  if (
    capability.consumed ||
    capability.requestId !== requestId ||
    !matchesResponseSecret(capability.responseSecretHash, responseSecret)
  ) {
    return false
  }
  capability.consumed = true
  return true
}

/**
 * Consumes a capability-authenticated UI response once and forwards it to the same Pi process.
 * All mismatches return false without revealing which correlation field differed.
 */
export function respondToPendingUiRequest(
  convId: string,
  requestId: string,
  responseSecret: string,
  value: string
): boolean {
  const entry = registry.get(convId)
  const pending = entry?.pendingUiRequest
  if (!entry || !pending || !consumeUiResponseCapability(pending, requestId, responseSecret)) {
    return false
  }

  if (pending.timeout) clearTimeout(pending.timeout)
  pending.timeout = null
  entry.pendingUiRequest = null
  pending.onSettled()
  entry.piClient.sendRaw({
    type: 'extension_ui_response',
    id: requestId,
    value
  })
  return true
}

/** Cancels Pi's native UI wait and removes the server-side correlation metadata. */
export function cancelPendingUiRequest(convId: string): void {
  const entry = registry.get(convId)
  if (!entry) return
  cancelPendingUiRequestForEntry(entry)
}

function cancelPendingUiRequestForEntry(entry: VmEntry): void {
  const pending = entry.pendingUiRequest
  if (!pending) return
  pending.consumed = true
  if (pending.timeout) clearTimeout(pending.timeout)
  pending.timeout = null
  entry.pendingUiRequest = null
  pending.onSettled()
  entry.piClient.sendRaw({
    type: 'extension_ui_response',
    id: pending.requestId,
    cancelled: true
  })
}

/**
 * Removes non-pool VMs and non-pool conversation workspaces orphaned by a previous server crash
 * or restart. Preserves `pierre-pool-*` VMs and `workspaces/_pool` for `initVmPool()` reuse.
 */
export async function cleanupOrphanedVms(): Promise<void> {
  const liveMachines = new Set([...registry.values()].map((entry) => entry.instance.name))
  const liveConvIds = new Set([
    ...registry.keys(),
    ...pendingCreations,
    ...conversationReservations.keys()
  ])
  for (const { name } of await listSmolvmMachines()) {
    if (name.startsWith(POOL_PREFIX) || liveMachines.has(name)) continue
    if ([...liveConvIds].some((id) => name.includes(id))) continue
    await removeSmolvmMachine(name)
    console.log(`[VM_REGISTRY] Deleted orphaned VM: ${name}`)
  }

  const workspacesRoot = resolvePathWithin(datastorePaths().root, 'workspaces')
  if (!existsSync(workspacesRoot)) return
  const liveWorkspaceDirs = new Set([...registry.values()].map((entry) => entry.configId))
  for (const entry of readdirSync(workspacesRoot)) {
    if (entry === '_pool' || liveWorkspaceDirs.has(entry) || liveConvIds.has(entry)) continue
    await rm(resolvePathWithin(workspacesRoot, entry), {
      recursive: true,
      force: true
    }).catch((error) => console.warn('[VM_REGISTRY] Failed to cleanup orphaned workspace:', error))
  }
}

/**
 * Stops the inactivity timer, disposes the PiRpcClient, kills Pi, cleans workspace files,
 * and recycles (pool VM) or deletes (cold VM) the underlying smolVM.
 */
async function teardownVmEntry(
  convId: string,
  entry: VmEntry,
  options: { preserveUploads: boolean; throwOnDestroyError?: boolean }
): Promise<void> {
  if (registry.get(convId) !== entry) return

  registry.delete(convId)
  deferredDestructions.delete(convId)
  if (entry.timer) {
    clearTimeout(entry.timer)
    entry.timer = null
  }
  cancelPendingUiRequestForEntry(entry)
  setEntryVmGrant(entry, null)
  entry.piClient.dispose()
  try {
    entry.instance.piProcess.kill()
  } catch {
    // Process may already have exited.
  }

  if (!options.preserveUploads) {
    try {
      await cleanupConversationWorkspace(getWorkspacesPath(entry.configId), convId)
    } catch (error) {
      console.warn(`[VM_REGISTRY] Failed to cleanup workspace for conv=${convId}:`, error)
    }
  }

  if (entry.instance.fromPool) {
    void entry.recyclePoolVm(entry.instance.name).catch((error) => {
      console.error(`[VM_REGISTRY] Failed to recycle pool VM ${entry.instance.name}:`, error)
    })
    return
  }

  try {
    await entry.destroyColdMachine(entry.instance.name)
    console.log(`[VM_REGISTRY] VM ${entry.instance.name} destroyed (conv=${convId})`)
  } catch (error) {
    console.error(`[VM_REGISTRY] Failed to destroy VM ${entry.instance.name}:`, error)
    if (options.throwOnDestroyError) throw error
  }
}

export async function destroyVm(convId: string): Promise<void> {
  const entry = registry.get(convId)
  if (isConversationReserved(convId) || (entry?.activeRequests ?? 0) > 0) {
    deferredDestructions.add(convId)
    return
  }
  if (!entry) return

  await teardownVmEntry(convId, entry, { preserveUploads: false })
}

/**
 * Immediately revokes Bearer grants and pending UI waits for every VM owned by `ownerKey`,
 * destroys idle VMs synchronously, and aborts + defers teardown for active VMs.
 */
export async function destroyVmsForOwner(ownerKey: string): Promise<void> {
  const idle: Array<Promise<void>> = []
  for (const [convId, entry] of registry) {
    if (entry.ownerKey !== ownerKey) continue
    setEntryVmGrant(entry, null)
    cancelPendingUiRequestForEntry(entry)
    if (entry.activeRequests === 0 && !isConversationReserved(convId)) {
      idle.push(teardownVmEntry(convId, entry, { preserveUploads: false }))
    } else {
      deferredDestructions.add(convId)
      try {
        entry.piClient.sendRaw({ type: 'abort' })
      } catch {
        // Process may already have exited.
      }
    }
  }
  await Promise.allSettled(idle)
}

/** Applies new provider/model credentials to subsequent turns without interrupting active work. */
export async function invalidateAllVms(
  refreshProviders: typeof refreshPoolProviders = refreshPoolProviders
): Promise<void> {
  const idle: Array<Promise<void>> = []
  for (const [convId, entry] of registry) {
    if (entry.activeRequests > 0 || isConversationReserved(convId)) {
      deferredDestructions.add(convId)
    } else {
      idle.push(teardownVmEntry(convId, entry, { preserveUploads: false }))
    }
  }
  void refreshProviders().catch((error) =>
    console.error('[VM_REGISTRY] Failed to refresh pool providers:', error)
  )
  await Promise.allSettled(idle)
}
