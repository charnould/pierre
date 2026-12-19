import type { ActivityModule } from '@pierre/shared/activities'
import { DEFAULT_INSURANCE_CONFIG, type InsuranceConfig } from '@pierre/shared/insurance'
import { EMPTY_MODULE_ACTIONS, type ModuleActions } from '@pierre/shared/module-actions'
import type {
  InsuranceMessage,
  RelocationMessage,
  RepaymentMessage
} from '@pierre/shared/module-messages'
import { DEFAULT_RELOCATION_CONFIG, type RelocationConfig } from '@pierre/shared/relocation'
import { useSyncExternalStore } from 'react'

import { serverApi } from '@/shared/api'
import { warnRenderer } from '@/shared/lib/renderer-log'

export type CustomizationStatus = 'idle' | 'loading' | 'ready' | 'error'

export type InstanceCustomization = {
  name: string
  tickets: {
    buckets: readonly { id: string; label: string }[]
    actions: ModuleActions
    tags: readonly string[]
    external_application?: unknown
    prompt?: string
  } | null
  repayments: {
    phases: readonly string[]
    actions: ModuleActions
    tags: readonly string[]
    senderEmail?: string
    messages: RepaymentMessage[]
    schedule: {
      defaultInstallments: number
      allowedDays: readonly number[]
      maxEffortPercent: number
      minDailyRemainderEuros: number
      confirmAfterInstallments: Readonly<Record<string, string>>
    }
    documentTags: {
      diagnostic: string[] | null
      plan: string[] | null
      protocole: string[] | null
    }
    prompt?: string
  } | null
  docxSkillIds: string[]
  repaymentGaps?: string[]
  relocation?: {
    config: RelocationConfig
    messages: RelocationMessage[]
    instructions: string
    senderEmail: string | null
  }
  insurance?: {
    config: InsuranceConfig
    messages: InsuranceMessage[]
    instructions: string
    senderEmail: string | null
  }
  about: { prompt: string } | null
  chatbot: boolean
}

export type SetupEntry = 'tickets' | 'repayment' | 'about' | 'chatbot'

const listeners = new Set<() => void>()

let status: CustomizationStatus = 'idle'
let data: InstanceCustomization | null = null

function emit() {
  for (const listener of listeners) listener()
}

export function subscribeCustomization(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function customizationStatus(): CustomizationStatus {
  return status
}

function beginCustomizationLoad() {
  status = 'loading'
  emit()
}

export function loadCustomization(next: InstanceCustomization) {
  data = next
  status = 'ready'
  emit()
}

function failCustomization() {
  data = null
  status = 'error'
  emit()
}

export function resetCustomization() {
  data = null
  status = 'idle'
  emit()
}

export function ticketsSetup() {
  const tickets = instanceCustomization().tickets
  if (!tickets) throw new Error('tickets not ready')
  return tickets
}

export function repaymentSetup() {
  const repayments = instanceCustomization().repayments
  if (!repayments) throw new Error('repayment not ready')
  return repayments
}

export function relocationSetup() {
  return (
    data?.relocation ?? {
      config: DEFAULT_RELOCATION_CONFIG,
      messages: [],
      instructions: '',
      senderEmail: null
    }
  )
}

export function insuranceSetup() {
  return (
    data?.insurance ?? {
      config: DEFAULT_INSURANCE_CONFIG,
      messages: [],
      instructions: '',
      senderEmail: DEFAULT_INSURANCE_CONFIG.senderEmail
    }
  )
}

export function moduleActionsFor(module: ActivityModule): ModuleActions {
  if (!data) {
    if (module === 'relocation') return DEFAULT_RELOCATION_CONFIG.actions
    if (module === 'assurances') return DEFAULT_INSURANCE_CONFIG.actions
    return EMPTY_MODULE_ACTIONS
  }
  if (module === 'reclamations') return data.tickets?.actions ?? EMPTY_MODULE_ACTIONS
  if (module === 'impayes') return data.repayments?.actions ?? EMPTY_MODULE_ACTIONS
  if (module === 'relocation')
    return data.relocation?.config.actions ?? DEFAULT_RELOCATION_CONFIG.actions
  if (module === 'assurances')
    return data.insurance?.config.actions ?? DEFAULT_INSURANCE_CONFIG.actions
  return EMPTY_MODULE_ACTIONS
}
export function instanceCustomization(): InstanceCustomization {
  if (!data) throw new Error('setup not ready')
  return data
}

export function moduleReady(entry: SetupEntry): boolean {
  if (!data) return false
  if (entry === 'tickets') return data.tickets != null
  if (entry === 'repayment') return data.repayments != null
  if (entry === 'about') return data.about != null
  return data.chatbot
}

const NO_REPAYMENT_GAPS: readonly string[] = []

export function repaymentGapNames(): readonly string[] {
  if (!data || data.repayments != null) return NO_REPAYMENT_GAPS
  return data.repaymentGaps ?? NO_REPAYMENT_GAPS
}

export function useCustomizationStatus(): CustomizationStatus {
  return useSyncExternalStore(subscribeCustomization, customizationStatus)
}

export async function hydrateCustomizationFromServer(url: string): Promise<string | null> {
  beginCustomizationLoad()
  try {
    const body = await serverApi.getSetup({ url })
    const payload =
      body != null && typeof body === 'object' && !Array.isArray(body) && 'data' in body
        ? body.data
        : undefined
    if (!isCustomizationPayload(payload)) {
      failCustomization()
      return null
    }
    loadCustomization(payload)
    return payload.name
  } catch (error) {
    warnRenderer('hydrateCustomizationFromServer', error)
    failCustomization()
    return null
  }
}

function isDocumentTags(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const tags = value as Record<string, unknown>
  return (['diagnostic', 'plan', 'protocole'] as const).every((kind) => {
    const entry = tags[kind]
    return entry === null || (Array.isArray(entry) && entry.every((tag) => typeof tag === 'string'))
  })
}

function isCustomizationPayload(value: unknown): value is InstanceCustomization {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return false
  const row = value as Record<string, unknown>
  if (typeof row.name !== 'string' || !row.name.trim()) return false
  if (row.tickets != null && (typeof row.tickets !== 'object' || Array.isArray(row.tickets))) {
    return false
  }
  if (
    row.repayments != null &&
    (typeof row.repayments !== 'object' || Array.isArray(row.repayments))
  ) {
    return false
  }
  if (row.repayments != null) {
    const repayments = row.repayments as Record<string, unknown>
    if (!Array.isArray(repayments.messages)) return false
    if (!isDocumentTags(repayments.documentTags)) return false
  }
  if (
    row.repaymentGaps != null &&
    (!Array.isArray(row.repaymentGaps) || row.repaymentGaps.some((gap) => typeof gap !== 'string'))
  ) {
    return false
  }
  return Array.isArray(row.docxSkillIds) && typeof row.chatbot === 'boolean'
}
