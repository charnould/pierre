import { PROMPTS } from './prompts'

export const BUSINESS_MODULES = [
  { id: 'tickets', label: 'Répondre aux réclamations' },
  { id: 'automations', label: 'Créer des automatisations' },
  { id: 'intake', label: 'Collectes' },
  { id: 'bulk', label: 'Communiquer à grande échelle' },
  { id: 'about', label: 'Obtenir une synthèse' },
  { id: 'repayment', label: 'Piloter les impayés' },
  { id: 'insurance', label: 'Renouveler les assurances' },
  { id: 'relocation', label: 'Piloter la relocation' },
  { id: 'attributions', label: 'Piloter les attributions' },
  { id: 'ventes', label: 'Piloter les ventes' }
] as const

export type BusinessModuleId = (typeof BUSINESS_MODULES)[number]['id']

export const BUSINESS_MODULE_IDS = BUSINESS_MODULES.map(({ id }) => id)

export const LEASE_WRITER_MODULES = [
  'about',
  'repayment',
  'tickets',
  'relocation',
  'insurance'
] as const satisfies readonly BusinessModuleId[]

export function isBusinessModuleId(value: unknown): value is BusinessModuleId {
  return BUSINESS_MODULE_IDS.some((id) => id === value)
}

const ACTIVITY_MODULE_TO_BUSINESS = {
  reclamations: 'tickets',
  a_qualifier: 'tickets',
  impayes: 'repayment',
  relocation: 'relocation',
  assurances: 'insurance',
  automatisations: 'automations',
  collectes: 'intake',
  campagnes: 'bulk'
} as const satisfies Partial<Record<string, BusinessModuleId>>

export function businessModuleForActivityModule(module: string): BusinessModuleId | null {
  return ACTIVITY_MODULE_TO_BUSINESS[module as keyof typeof ACTIVITY_MODULE_TO_BUSINESS] ?? null
}

export function businessModuleForSkillId(skillId: string): BusinessModuleId | null {
  const prompt = PROMPTS.find((item) => item.id === skillId)
  return prompt?.access ?? null
}
