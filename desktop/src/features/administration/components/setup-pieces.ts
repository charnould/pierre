import {
  type Capability,
  type ChatbotAccess,
  DEFAULT_INTERNAL_CAPABILITIES,
  DEFAULT_PUBLIC_CAPABILITIES,
  type ModuleCapabilitiesMap,
  normalizeCapabilities
} from '@pierre/shared/access'
import {
  DEFAULT_INSURANCE_CONFIG,
  type InsuranceWorkflowStep,
  postalWorkflowSteps
} from '@pierre/shared/insurance'
import { type BusinessModuleId, isBusinessModuleId } from '@pierre/shared/modules'
import { isPromptId, type PromptId } from '@pierre/shared/prompts'

export type SetupPiece = { id: string; done: boolean; label: string }
export type ModuleDocumentSpec = {
  id: string
  fieldId: string
  label: string
  description: string
}

export type ChatbotAccessKind = 'all' | 'admin' | 'modules' | 'profiles'

export type ChatbotAccessDraft = {
  kind: ChatbotAccessKind
  modules: BusinessModuleId[]
  profiles: string[]
}

export const AI_CAPABILITIES_KEY = 'ai/capabilities'

export const TICKETS_JSON_EXAMPLE = `{
  "buckets": [{ "id": "non_traitees", "label": "Réclamations" }],
  "actions": { "dossier": ["Analyser le dossier"] },
  "tags": ["Urgent"]
}`
const INSURANCE_JSON_DEFAULT = JSON.stringify(DEFAULT_INSURANCE_CONFIG, null, 2)

export function jsonSyntaxError(text: string): string | null {
  try {
    JSON.parse(text)
    return null
  } catch {
    return 'JSON invalide.'
  }
}

function isStrList(v: unknown) {
  return (
    Array.isArray(v) && v.length > 0 && v.every((e) => typeof e === 'string' && e.trim().length > 0)
  )
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  if (!text.trim()) return null
  try {
    const parsed = JSON.parse(text) as unknown
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export function parseModuleCapabilitiesMap(raw: string | null | undefined): ModuleCapabilitiesMap {
  const root = raw ? parseJsonObject(raw) : null
  if (!root) return {}
  const map: ModuleCapabilitiesMap = {}
  for (const [key, value] of Object.entries(root)) {
    if (!isPromptId(key) || !Array.isArray(value)) continue
    map[key] = normalizeCapabilities(
      value.filter((entry): entry is Capability => typeof entry === 'string'),
      'internal'
    )
  }
  return map
}

export function capabilitiesForModule(
  raw: string | null | undefined,
  promptId: PromptId
): Capability[] {
  const map = parseModuleCapabilitiesMap(raw)
  return map[promptId] ? [...map[promptId]] : [...DEFAULT_INTERNAL_CAPABILITIES]
}

export function capabilitiesEqual(a: readonly Capability[], b: readonly Capability[]): boolean {
  return a.length === b.length && a.every((cap, index) => cap === b[index])
}

export function extractChatbotCapabilities(
  raw: string,
  scope: 'public' | 'internal'
): Capability[] {
  const root = parseJsonObject(raw)
  if (root && Array.isArray(root['capabilities'])) {
    return normalizeCapabilities(
      root['capabilities'].filter((entry): entry is Capability => typeof entry === 'string'),
      scope
    )
  }
  return scope === 'public' ? [...DEFAULT_PUBLIC_CAPABILITIES] : [...DEFAULT_INTERNAL_CAPABILITIES]
}

export function extractChatbotAccess(raw: string): ChatbotAccess {
  const root = parseJsonObject(raw)
  const access = root?.['access']
  if (access === 'all' || access === 'admin') return access
  if (access && typeof access === 'object' && !Array.isArray(access)) {
    const obj = access as { modules?: unknown; profiles?: unknown }
    if (Array.isArray(obj.modules)) {
      const modules = [...new Set(obj.modules.filter(isBusinessModuleId))]
      if (modules.length > 0) return { modules }
    }
    if (Array.isArray(obj.profiles)) {
      const profiles = [
        ...new Set(
          obj.profiles
            .filter(
              (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0
            )
            .map((entry) => entry.trim())
        )
      ]
      if (profiles.length > 0) return { profiles }
    }
  }
  return 'all'
}

export function chatbotAccessToDraft(access: ChatbotAccess): ChatbotAccessDraft {
  if (access === 'all' || access === 'admin') {
    return { kind: access, modules: [], profiles: [] }
  }
  if ('modules' in access) {
    return { kind: 'modules', modules: [...access.modules], profiles: [] }
  }
  return { kind: 'profiles', modules: [], profiles: [...access.profiles] }
}

export function validateChatbotAccessDraft(
  draft: ChatbotAccessDraft
): { ok: true; access: ChatbotAccess } | { ok: false; error: string } {
  if (draft.kind === 'all' || draft.kind === 'admin') return { ok: true, access: draft.kind }
  if (draft.kind === 'modules') {
    const modules = [...new Set(draft.modules)]
    return modules.length > 0
      ? { ok: true, access: { modules } }
      : { ok: false, error: 'Sélectionnez au moins un module métier.' }
  }
  const profiles = [...new Set(draft.profiles.filter((id) => id.trim().length > 0))]
  return profiles.length > 0
    ? { ok: true, access: { profiles } }
    : { ok: false, error: 'Sélectionnez au moins un profil utilisateur.' }
}

export function extractChatbotAttachments(raw: string): boolean {
  const root = parseJsonObject(raw)
  return typeof root?.['attachments'] === 'boolean' ? root['attachments'] : true
}

export function patchChatbotJson(
  raw: string,
  patch: {
    capabilities?: Capability[]
    access?: ChatbotAccess
    attachments?: boolean
  },
  isDefault: boolean
): string | null {
  const root = parseJsonObject(raw)
  if (!root) return null
  const next: Record<string, unknown> = { ...root }
  delete next['community_knowledge']
  if (patch.capabilities !== undefined) {
    next['capabilities'] = normalizeCapabilities(
      patch.capabilities,
      isDefault ? 'public' : 'internal'
    )
  }
  if (isDefault) {
    delete next['access']
    next['attachments'] = false
  } else {
    if (patch.access !== undefined) next['access'] = patch.access
    if (patch.attachments !== undefined) next['attachments'] = patch.attachments
  }
  return JSON.stringify(next, null, 2)
}

export function ticketsConfigOrExample(text: string): string {
  if (jsonSyntaxError(text)) return TICKETS_JSON_EXAMPLE
  const root = JSON.parse(text) as Record<string, unknown> | null
  if (!root || typeof root !== 'object' || Array.isArray(root) || 'prompt' in root)
    return TICKETS_JSON_EXAMPLE
  const hasDefault =
    Array.isArray(root['buckets']) &&
    root['buckets'].some(
      (e) =>
        e &&
        typeof e === 'object' &&
        !Array.isArray(e) &&
        (e as { id?: unknown }).id === 'non_traitees'
    )
  const dossier =
    root['actions'] && typeof root['actions'] === 'object' && !Array.isArray(root['actions'])
      ? (root['actions'] as { dossier?: unknown }).dossier
      : undefined
  return hasDefault && isStrList(dossier) && isStrList(root['tags']) ? text : TICKETS_JSON_EXAMPLE
}

export function insuranceConfigOrDefault(text: string) {
  return text.trim() ? text : INSURANCE_JSON_DEFAULT
}

function doc(id: string, fieldId: string, label: string, description: string): ModuleDocumentSpec {
  return { id, fieldId, label, description }
}

export const TICKETS_DOCUMENTS = [
  doc(
    'tickets/letter.docx',
    'setup-document-letter',
    'Courrier',
    'Modèle Word des courriers de réclamation.'
  )
] as const
export const REPAYMENT_DOCUMENTS: readonly ModuleDocumentSpec[] = [
  doc(
    'repayment/plan.docx',
    'setup-document-plan',
    'Plan d’apurement',
    'Modèle Word du plan d’apurement.'
  ),
  doc(
    'repayment/protocole.docx',
    'setup-document-protocole',
    'Protocole de cohésion sociale',
    'Modèle Word du protocole de cohésion sociale.'
  ),
  doc(
    'repayment/diagnostic.docx',
    'setup-document-diagnostic',
    'Diagnostic social et financier',
    'Modèle Word du diagnostic social et financier.'
  ),
  doc(
    'repayment/courrier.docx',
    'setup-document-courrier',
    'Courrier standard',
    'Modèle Word du courrier postal du dossier.'
  )
]

export function insuranceDocumentsFromWorkflow(
  workflow: readonly InsuranceWorkflowStep[]
): ModuleDocumentSpec[] {
  return postalWorkflowSteps(workflow).map((s) =>
    doc(
      `insurance/letters/${s.id}.docx`,
      `setup-document-insurance-${s.id}`,
      s.label,
      s.channel === 'lrar'
        ? 'Modèle Word de la mise en demeure LRAR.'
        : 'Modèle Word du courrier postal de relance.'
    )
  )
}

const MASCULINE = new Set([
  'Plan d’apurement',
  'Protocole de cohésion sociale',
  'Diagnostic social et financier',
  'Prompt système'
])

export function recordedPhrase(label: string) {
  return label === 'Messages'
    ? 'Messages, enregistrés'
    : label.startsWith('Courrier') || label.startsWith('Modèle ') || MASCULINE.has(label)
      ? `${label}, enregistré`
      : `${label}, enregistrée`
}

function stored(texts: Record<string, string | null>, id: string) {
  return typeof texts[id] === 'string' && texts[id].trim().length > 0
}

export function setupPieces(
  entry: string,
  texts: Record<string, string | null>,
  binaries: readonly string[],
  chatbotId = 'default'
): SetupPiece[] {
  function txt(id: string, label: string): SetupPiece {
    return { id, done: stored(texts, id), label }
  }
  function bin(id: string, label: string): SetupPiece {
    return {
      id,
      done: binaries.includes(id),
      label
    }
  }
  if (entry === 'chatbots/default') {
    const id = chatbotId.trim() || 'default'
    return [
      txt(`chatbots/${id}`, 'Configuration'),
      txt(`chatbots/${id}/AGENTS.md`, 'Prompt système')
    ]
  }
  if (entry === 'tickets')
    return [txt('tickets', 'Configuration'), bin('tickets/letter.docx', 'Courrier')]
  if (entry === 'repayment') {
    return [
      txt('repayment', 'Configuration'),
      ...REPAYMENT_DOCUMENTS.map((d) => bin(d.id, d.label)),
      txt('repayment/messages', 'Messages')
    ]
  }
  if (entry === 'relocation' || entry === 'insurance')
    return [txt(entry, 'Configuration'), txt(`${entry}/messages`, 'Messages')]
  return []
}
