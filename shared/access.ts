import type { ActivityModule } from './activities'
import type { BusinessModuleId } from './modules'
import type { PromptId } from './prompts'

export const STATIC_CAPABILITIES = [
  'records',
  'activities:write',
  'knowledge:reference',
  'knowledge:public',
  'knowledge:internal'
] as const

export type StaticCapability = (typeof STATIC_CAPABILITIES)[number]
export type Capability = StaticCapability | `source:${string}`
export type KnowledgeVisibility = 'public' | 'internal' | 'restricted'
export type ChatbotAccess =
  'all' | 'admin' | { modules: readonly BusinessModuleId[] } | { profiles: readonly string[] }
export type ModuleCapabilitiesMap = Partial<Record<PromptId, Capability[]>>

export const DEFAULT_PUBLIC_CAPABILITIES: readonly Capability[] = [
  'knowledge:reference',
  'knowledge:public'
]

export const DEFAULT_INTERNAL_CAPABILITIES: readonly Capability[] = [
  'records',
  'knowledge:reference',
  'knowledge:public',
  'knowledge:internal'
]

export const AI_READABLE_ACTIVITY_MODULES = [
  'reclamations',
  'a_qualifier',
  'impayes',
  'relocation',
  'assurances',
  'bail',
  'campagnes'
] as const satisfies readonly ActivityModule[]

export const AI_WRITABLE_MODULES = [
  'reclamations',
  'impayes',
  'relocation',
  'assurances',
  'bail'
] as const satisfies readonly ActivityModule[]

const PUBLIC_FORBIDDEN_CAPABILITIES = new Set<StaticCapability>([
  'records',
  'activities:write',
  'knowledge:internal'
])

const STATIC_CAPABILITY_SET = new Set<string>(STATIC_CAPABILITIES)

export function isAiReadableActivityModule(module: ActivityModule): boolean {
  return (AI_READABLE_ACTIVITY_MODULES as readonly ActivityModule[]).includes(module)
}

export function isAiWritableModule(module: ActivityModule): boolean {
  return (AI_WRITABLE_MODULES as readonly ActivityModule[]).includes(module)
}

export function normalizeCapabilities(
  capabilities: readonly Capability[],
  scope: 'public' | 'internal'
): Capability[] {
  const staticFound = new Set<StaticCapability>()
  const sourcesFound = new Set<string>()

  for (const raw of capabilities) {
    if (typeof raw !== 'string') continue
    const trimmed = raw.trim()
    if (STATIC_CAPABILITY_SET.has(trimmed)) {
      const cap = trimmed as StaticCapability
      if (scope === 'public' && PUBLIC_FORBIDDEN_CAPABILITIES.has(cap)) continue
      staticFound.add(cap)
      continue
    }
    if (trimmed.startsWith('source:')) {
      const sourceId = trimmed.slice('source:'.length).trim()
      if (sourceId.length > 0) sourcesFound.add(`source:${sourceId}`)
    }
  }

  return [
    ...STATIC_CAPABILITIES.filter((cap) => staticFound.has(cap)),
    ...[...sourcesFound].toSorted((a, b) => a.localeCompare(b))
  ] as Capability[]
}

export function canUserAccessChatbot(
  access: ChatbotAccess | undefined,
  user: {
    isAdministrator: boolean
    moduleIds: readonly BusinessModuleId[]
    profileId: string | null
  }
): boolean {
  const rule = access ?? 'all'
  if (rule === 'all') return true
  if (rule === 'admin') return user.isAdministrator
  if (user.isAdministrator) return true
  if ('modules' in rule) {
    return rule.modules.some((id) => user.moduleIds.includes(id))
  }
  return user.profileId !== null && rule.profiles.includes(user.profileId)
}

export function staffOwnerKey(email: string): string {
  return `staff:${email.trim().toLowerCase()}`
}

export function automationOwnerKey(automationId: string): string {
  return `automation:${automationId}`
}
