import {
  automationOwnerKey,
  type Capability,
  DEFAULT_INTERNAL_CAPABILITIES,
  isAiReadableActivityModule,
  isAiWritableModule,
  type KnowledgeVisibility,
  normalizeCapabilities,
  staffOwnerKey
} from '../../shared/access'
import { type Activity, type ActivityModule, actorToken } from '../../shared/activities'
import type { AutomationRecord } from '../../shared/automations'
import { coreDataContractForFilename } from '../../shared/core-data'
import { sha512Hex } from '../../shared/crypto'
import { isKnowledgeSourceConfigured } from '../../shared/knowledge'
import type { PromptId } from '../../shared/prompts'
import type { TimelineAnchor } from '../../shared/timeline'
import type { ChatbotConfig, User } from './_schema'
import { activityModulesForUser } from './authorize-role'
import { readDatastore } from './datastore-db'
import type { KnowledgeSource } from './knowledge/catalog-schema'
import { listKnowledgeSourcesInDb } from './knowledge/knowledge-sources'
import { computeProjectionKey, type KnowledgeProjectionSpec } from './knowledge/projection'
import { moduleCapabilities } from './setup-store'
import { getTimeline, resolveLeaseIdForClient } from './timeline'
import {
  MAX_TIMELINE_CALLS_PER_VM,
  type RuntimeToolsManifest,
  type VmGrantSpec
} from './vm-registry'
import type { WorkflowPayload } from './workflow-payload'

const MAX_INLINE_DOSSIER_BYTES = 24_576
const ANCHORED_MAX_NOTES = 1
const ANCHORED_MAX_TASKS = 5
const OPEN_MAX_NOTES = 5
const OPEN_MAX_TASKS = 10

const PUBLIC_RUNTIME_TOOLS = ['read', 'sql', 'ask_user'] as const
const INTERACTIVE_INTERNAL_RUNTIME_TOOLS = [
  'read',
  'sql',
  'bash',
  'edit',
  'write',
  'grep',
  'find',
  'ls',
  'ask_user'
] as const
const AUTONOMOUS_INTERNAL_RUNTIME_TOOLS = ['read', 'sql', 'bash', 'grep', 'find', 'ls'] as const

const textEncoder = new TextEncoder()

export type Caller =
  | { kind: 'anonymous' }
  | { kind: 'staff'; user: User }
  | { kind: 'automation'; automation: AutomationRecord; owner: User }

export type AiSurface =
  | { kind: 'chatbot'; config: ChatbotConfig }
  | { kind: 'workflow'; skillId: PromptId; payload: WorkflowPayload }
  | { kind: 'mention'; activity: Activity }
  | { kind: 'automation'; automation: AutomationRecord }

export type PreparedAiSession = {
  capabilities: readonly Capability[]
  projection: KnowledgeProjectionSpec
  runtimeTools: RuntimeToolsManifest
  accessFingerprint: string
  dossierJson: string | null
  inlineDossier: boolean
  vmGrant: VmGrantSpec | null
  capabilitiesMarkdown: string
  ownerKey: string | null
}

function promptIdForActivityModule(module: ActivityModule): PromptId | null {
  if (module === 'reclamations') return 'replies'
  if (module === 'impayes') return 'repayment'
  if (module === 'relocation') return 'relocation'
  if (module === 'assurances') return 'insurance'
  return null
}

function resolveWorkflowAnchor(payload: WorkflowPayload): TimelineAnchor | null {
  if ('id_reclamation' in payload && payload.id_reclamation) {
    return { type: 'reclamation', id: payload.id_reclamation }
  }
  if ('id_bail' in payload && payload.id_bail) {
    return { type: 'bail', id: payload.id_bail }
  }
  if ('id_lot' in payload && payload.id_lot) {
    return { type: 'lot', id: payload.id_lot }
  }
  if ('id_client' in payload && payload.id_client) {
    const resolved = resolveLeaseIdForClient(readDatastore().db, payload.id_client)
    return resolved ? { type: 'bail', id: resolved } : null
  }
  return null
}

function resolveMentionAnchor(activity: Activity): TimelineAnchor | null {
  if (activity.module === 'relocation' && activity.id_lot) {
    return { type: 'lot', id: activity.id_lot }
  }
  if (activity.id_reclamation) {
    return { type: 'reclamation', id: activity.id_reclamation }
  }
  if (activity.id_bail) {
    return { type: 'bail', id: activity.id_bail }
  }
  if (activity.id_lot) {
    return { type: 'lot', id: activity.id_lot }
  }
  if (activity.id_client) {
    const resolved = resolveLeaseIdForClient(readDatastore().db, activity.id_client)
    return resolved ? { type: 'bail', id: resolved } : null
  }
  return null
}

function loadKnowledgeSourcesSafe(): KnowledgeSource[] {
  try {
    return listKnowledgeSourcesInDb(readDatastore().db)
  } catch {
    return []
  }
}

function preloadDossierJson(
  anchor: TimelineAnchor | null,
  allowedModules: ReadonlySet<ActivityModule>
): { dossierJson: string | null; inlineDossier: boolean } {
  if (!anchor) return { dossierJson: null, inlineDossier: false }
  try {
    const timeline = getTimeline(readDatastore().db, {
      anchor,
      includeLedger: true,
      allowedModules
    })
    if (!timeline) return { dossierJson: null, inlineDossier: false }
    const dossierJson = JSON.stringify(timeline)
    const byteLength = textEncoder.encode(dossierJson).byteLength
    return {
      dossierJson,
      inlineDossier: byteLength < MAX_INLINE_DOSSIER_BYTES
    }
  } catch {
    return { dossierJson: null, inlineDossier: false }
  }
}

function formatCapabilitiesBlock(options: {
  isPublic: boolean
  hasRecords: boolean
  allowedActivitesModules: readonly ActivityModule[]
  vmGrant: VmGrantSpec | null
  dossierJson: string | null
  inlineDossier: boolean
}): string {
  const lines: string[] = []
  if (options.isPublic) {
    lines.push('- Périmètre : agent public (aucune donnée métier ni dossier personnel).')
    lines.push(
      '- Outil `sql` : lecture seule sur la base documentaire publique `/knowledge/db.sqlite` (FTS5 `documents` et tables publiques).'
    )
    return `<capabilities>\n${lines.join('\n')}\n</capabilities>`
  }

  lines.push(
    '- Outil `sql` : requêtes `SELECT`/`WITH` en lecture seule sur `/knowledge/db.sqlite` (tables SQLite et recherche plein texte FTS5 `documents`).'
  )
  if (options.hasRecords) {
    const modList =
      options.allowedActivitesModules.length > 0
        ? options.allowedActivitesModules.join(', ')
        : 'aucun'
    lines.push(
      `- Données métier 0 PII (` +
        '`records`' +
        `) : tables Core Data HLM (dont ` +
        '`ecritures_locataires`' +
        `) + ` +
        '`activites`' +
        ` filtrées sur les modules autorisés (${modList}) + CLI ` +
        '`timeline`' +
        ` (${options.vmGrant?.timeline?.maxCalls ?? MAX_TIMELINE_CALLS_PER_VM} appels max).`
    )
  } else {
    lines.push('- Données métier (`records`) : désactivées pour cette session.')
  }

  if (options.dossierJson) {
    if (options.inlineDossier) {
      lines.push(
        '- Dossier préchargé : la chronologie complète du dossier courant est fournie dans `<dossier>` en tête du premier message. Utilise `timeline` uniquement pour naviguer vers d’autres dossiers liés.'
      )
    } else {
      lines.push(
        '- Dossier préchargé : la chronologie complète du dossier courant est écrite dans `/work/dossier.json` (lis-la via `read` ou `jq`). Utilise `timeline` uniquement pour naviguer vers d’autres dossiers liés.'
      )
    }
  }

  const activityGrant = options.vmGrant?.activity
  if (activityGrant) {
    if (activityGrant.anchor) {
      lines.push(
        `- Publication d’activités (` +
          '`activite`' +
          `) : mode ancré sur ${activityGrant.anchor.module}/${activityGrant.anchor.targetRef} (max ${activityGrant.maxNotes} note, ${activityGrant.maxTasks} tâches).`
      )
    } else {
      const writable = [...activityGrant.allowedModules].join(', ')
      lines.push(
        `- Publication d’activités (\`activite\`) : mode ouvert — fournir \`--module <m> --dossier <ref>\` parmi [${writable}] (max ${activityGrant.maxNotes} notes, ${activityGrant.maxTasks} tâches).`
      )
    }
  }

  return `<capabilities>\n${lines.join('\n')}\n</capabilities>`
}

function readModuleCapabilitiesSafe(promptId: PromptId): readonly Capability[] {
  try {
    return moduleCapabilities(promptId)
  } catch {
    return [...DEFAULT_INTERNAL_CAPABILITIES]
  }
}

function resolveRequestedCapabilities(surface: AiSurface): readonly Capability[] {
  if (surface.kind === 'chatbot') return surface.config.capabilities
  if (surface.kind === 'workflow') return readModuleCapabilitiesSafe(surface.skillId)
  if (surface.kind === 'automation') return surface.automation.config.capabilities
  const promptId = promptIdForActivityModule(surface.activity.module)
  const inherited = promptId
    ? readModuleCapabilitiesSafe(promptId)
    : [...DEFAULT_INTERNAL_CAPABILITIES]
  return [...inherited, 'activities:write']
}

/**
 * Validates requested automation capabilities against the automation owner's current rights.
 * Throws a message string if forbidden so callers can map to `AutomationsError(..., 'forbidden')`.
 */
export function validateAutomationCapabilitiesForOwner(
  owner: User,
  capabilities: readonly Capability[]
): { ok: true; capabilities: Capability[] } | { ok: false; message: string } {
  const normalized = normalizeCapabilities(capabilities, 'internal')
  if (
    owner.moduleIds.length === 0 &&
    (normalized.includes('records') || normalized.includes('activities:write'))
  ) {
    return {
      ok: false,
      message:
        'Le propriétaire de l’automatisation doit disposer d’au moins un module métier pour activer les données métier ou la publication d’activités.'
    }
  }
  if (normalized.includes('activities:write')) {
    const writable = activityModulesForUser(owner).filter(isAiWritableModule)
    if (writable.length === 0) {
      return {
        ok: false,
        message:
          'Le propriétaire de l’automatisation ne dispose d’aucun module autorisant la publication d’activités.'
      }
    }
  }
  return { ok: true, capabilities: normalized }
}

/**
 * Central `Agent ∩ Caller` attenuation point for every AI surface (public chatbot,
 * internal chatbot, interactive module workflows, `@agent` mentions, and automations).
 */
export function prepareAiSession(input: {
  convId: string
  surface: AiSurface
  caller: Caller
}): PreparedAiSession {
  const { convId, surface, caller } = input
  const isPublic =
    caller.kind === 'anonymous' || (surface.kind === 'chatbot' && surface.config.id === 'default')

  const ownerKey =
    caller.kind === 'staff'
      ? staffOwnerKey(caller.user.email)
      : caller.kind === 'automation'
        ? automationOwnerKey(caller.automation.id)
        : null

  const allSources = loadKnowledgeSourcesSafe()
  const sourceById = new Map(allSources.map((source) => [source.id, source]))
  const requested = resolveRequestedCapabilities(surface)

  if (isPublic) {
    const normalized = normalizeCapabilities(requested, 'public')
    const validPublicSourceIds: string[] = []
    const effectiveCaps: Capability[] = []
    for (const cap of normalized) {
      if (!cap.startsWith('source:')) {
        effectiveCaps.push(cap)
        continue
      }
      const sourceId = cap.slice('source:'.length)
      const source = sourceById.get(sourceId)
      if (
        source &&
        isKnowledgeSourceConfigured(source) &&
        coreDataContractForFilename(source.originalName) === null &&
        source.visibility === 'public'
      ) {
        validPublicSourceIds.push(sourceId)
        effectiveCaps.push(cap)
      }
    }

    const includeReference = effectiveCaps.includes('knowledge:reference')
    const visibilities: Exclude<KnowledgeVisibility, 'restricted'>[] = effectiveCaps.includes(
      'knowledge:public'
    )
      ? ['public']
      : []
    const restrictedSourceIds = visibilities.includes('public')
      ? []
      : validPublicSourceIds.toSorted()

    const projectionBase = {
      includeRecords: false,
      allowedActivitesModules: [] as readonly ActivityModule[],
      includeReference,
      visibilities,
      restrictedSourceIds
    }
    const projection: KnowledgeProjectionSpec = {
      projectionKey: computeProjectionKey(projectionBase),
      ...projectionBase
    }
    const runtimeTools: RuntimeToolsManifest = {
      tools: [...PUBLIC_RUNTIME_TOOLS],
      skills: []
    }
    const accessFingerprint = sha512Hex(
      JSON.stringify({
        scope: 'public',
        projectionKey: projection.projectionKey,
        capabilities: effectiveCaps,
        runtimeTools
      })
    ).slice(0, 16)

    return {
      capabilities: effectiveCaps,
      projection,
      runtimeTools,
      accessFingerprint,
      dossierJson: null,
      inlineDossier: false,
      vmGrant: null,
      capabilitiesMarkdown: formatCapabilitiesBlock({
        isPublic: true,
        hasRecords: false,
        allowedActivitesModules: [],
        vmGrant: null,
        dossierJson: null,
        inlineDossier: false
      }),
      ownerKey
    }
  }

  // Internal caller (`staff` or `automation`)
  const effectiveUser = caller.kind === 'staff' ? caller.user : caller.owner
  const hasAnyBusinessModule = effectiveUser.moduleIds.length > 0
  const userReadableActivites = activityModulesForUser(effectiveUser).filter(
    isAiReadableActivityModule
  )
  const userWritableModules = activityModulesForUser(effectiveUser).filter(isAiWritableModule)

  const normalized = normalizeCapabilities(requested, 'internal')
  const restrictedSourceIds: string[] = []
  const effectiveCaps: Capability[] = []

  for (const cap of normalized) {
    if (cap === 'records') {
      if (hasAnyBusinessModule) effectiveCaps.push(cap)
      continue
    }
    if (cap === 'activities:write') {
      if (surface.kind === 'mention') {
        if (hasAnyBusinessModule) effectiveCaps.push(cap)
      } else if (hasAnyBusinessModule && userWritableModules.length > 0) {
        effectiveCaps.push(cap)
      }
      continue
    }
    if (cap.startsWith('source:')) {
      const sourceId = cap.slice('source:'.length)
      const source = sourceById.get(sourceId)
      if (
        source &&
        isKnowledgeSourceConfigured(source) &&
        coreDataContractForFilename(source.originalName) === null &&
        source.visibility === 'restricted'
      ) {
        restrictedSourceIds.push(sourceId)
        effectiveCaps.push(cap)
      }
      continue
    }
    effectiveCaps.push(cap)
  }

  const hasRecords = effectiveCaps.includes('records')
  const hasActivitiesWrite = effectiveCaps.includes('activities:write')
  const allowedActivitesModules = hasRecords ? userReadableActivites : []
  const includeReference = effectiveCaps.includes('knowledge:reference')
  const visibilities: Exclude<KnowledgeVisibility, 'restricted'>[] = []
  if (effectiveCaps.includes('knowledge:public')) visibilities.push('public')
  if (effectiveCaps.includes('knowledge:internal')) visibilities.push('internal')

  const projectionBase = {
    includeRecords: hasRecords,
    allowedActivitesModules,
    includeReference,
    visibilities,
    restrictedSourceIds: restrictedSourceIds.toSorted()
  }
  const projection: KnowledgeProjectionSpec = {
    projectionKey: computeProjectionKey(projectionBase),
    ...projectionBase
  }

  const invoker = actorToken(effectiveUser.email)
  const timelineGrant = hasRecords
    ? {
        maxCalls: MAX_TIMELINE_CALLS_PER_VM,
        allowedModules: new Set<ActivityModule>(allowedActivitesModules)
      }
    : undefined

  const activityGrant = hasActivitiesWrite
    ? surface.kind === 'mention'
      ? {
          anchor: {
            module: surface.activity.module,
            targetRef: surface.activity.targetRef,
            noteIdempotencyKey: `mention:${surface.activity.id}:note`
          },
          allowedModules: new Set<ActivityModule>([surface.activity.module]),
          invoker,
          provenance: { convId },
          maxNotes: ANCHORED_MAX_NOTES,
          maxTasks: ANCHORED_MAX_TASKS
        }
      : {
          allowedModules: new Set<ActivityModule>(userWritableModules),
          invoker,
          provenance: {
            convId,
            ...(caller.kind === 'automation' ? { automationId: caller.automation.id } : {})
          },
          maxNotes: OPEN_MAX_NOTES,
          maxTasks: OPEN_MAX_TASKS
        }
    : undefined

  const vmGrant: VmGrantSpec | null =
    timelineGrant || activityGrant
      ? {
          ...(timelineGrant ? { timeline: timelineGrant } : {}),
          ...(activityGrant ? { activity: activityGrant } : {})
        }
      : null

  const autonomous = surface.kind === 'automation' || surface.kind === 'mention'
  const runtimeTools: RuntimeToolsManifest = {
    tools: autonomous
      ? [...AUTONOMOUS_INTERNAL_RUNTIME_TOOLS]
      : [...INTERACTIVE_INTERNAL_RUNTIME_TOOLS],
    skills: [
      'carl',
      'mario',
      ...(hasRecords ? ['timeline'] : []),
      ...(hasActivitiesWrite ? ['activite'] : [])
    ]
  }

  let dossierJson: string | null = null
  let inlineDossier = false
  if (hasRecords && (surface.kind === 'workflow' || surface.kind === 'mention')) {
    const anchor =
      surface.kind === 'workflow'
        ? resolveWorkflowAnchor(surface.payload)
        : resolveMentionAnchor(surface.activity)
    const preloaded = preloadDossierJson(anchor, new Set(allowedActivitesModules))
    dossierJson = preloaded.dossierJson
    inlineDossier = preloaded.inlineDossier
  }

  const accessFingerprint = sha512Hex(
    JSON.stringify({
      scope: 'internal',
      projectionKey: projection.projectionKey,
      capabilities: effectiveCaps,
      runtimeTools,
      hasTimeline: Boolean(timelineGrant),
      activity: activityGrant
        ? {
            anchor: activityGrant.anchor ?? null,
            allowedModules: [...activityGrant.allowedModules].toSorted(),
            invoker: activityGrant.invoker
          }
        : null
    })
  ).slice(0, 16)

  return {
    capabilities: effectiveCaps,
    projection,
    runtimeTools,
    accessFingerprint,
    dossierJson,
    inlineDossier,
    vmGrant,
    capabilitiesMarkdown: formatCapabilitiesBlock({
      isPublic: false,
      hasRecords,
      allowedActivitesModules,
      vmGrant,
      dossierJson,
      inlineDossier
    }),
    ownerKey
  }
}
