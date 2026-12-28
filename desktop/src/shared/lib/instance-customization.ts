import type { ActivityModule } from '@pierre/shared/activities'
import { DEFAULT_INSURANCE_CONFIG, type InsuranceConfig } from '@pierre/shared/insurance'
import { EMPTY_MODULE_ACTIONS, type ModuleActions } from '@pierre/shared/module-actions'
import type {
  InsuranceMessage,
  RelocationMessage,
  RepaymentMessage
} from '@pierre/shared/module-messages'
import { isRecord } from '@pierre/shared/primitives'
import { DEFAULT_RELOCATION_CONFIG, type RelocationConfig } from '@pierre/shared/relocation'
import { useSyncExternalStore } from 'react'

import { serverApi } from '@/shared/api'
import { warnRenderer } from '@/shared/lib/renderer-log'

export type CustomizationStatus = 'idle' | 'loading' | 'ready' | 'error'
export type SetupEntry = 'tickets' | 'repayment' | 'about' | 'chatbot'
type ModuleBundle<C, M> = {
  config: C
  messages: M[]
  instructions: string
  senderEmail: string | null
}

export type InstanceCustomization = {
  name: string
  timezone: string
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
  relocation?: ModuleBundle<RelocationConfig, RelocationMessage>
  insurance?: ModuleBundle<InsuranceConfig, InsuranceMessage>
  about: { prompt: string } | null
  chatbot: boolean
  erpOutboundReady?: boolean
}

const listeners = new Set<() => void>()
const NO_GAPS: readonly string[] = []
let status: CustomizationStatus = 'idle'
let data: InstanceCustomization | null = null

function setStore(nextStatus: CustomizationStatus, nextData: InstanceCustomization | null) {
  status = nextStatus
  data = nextData
  listeners.forEach((fn) => fn())
}

export function subscribeCustomization(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export function loadCustomization(next: InstanceCustomization) {
  return setStore('ready', next)
}
export function resetCustomization() {
  return setStore('idle', null)
}
export function instanceCustomization(): InstanceCustomization {
  if (!data) throw new Error('setup not ready')
  return data
}
export function instanceTimezone(): string {
  const value = data?.timezone.trim()
  return value ? value : 'Europe/Paris'
}
export function ticketsSetup() {
  const s = instanceCustomization().tickets
  if (!s) throw new Error('tickets not ready')
  return s
}
export function repaymentSetup() {
  const s = instanceCustomization().repayments
  if (!s) throw new Error('repayment not ready')
  return s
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
  return module === 'reclamations'
    ? (data?.tickets?.actions ?? EMPTY_MODULE_ACTIONS)
    : module === 'impayes'
      ? (data?.repayments?.actions ?? EMPTY_MODULE_ACTIONS)
      : module === 'relocation'
        ? relocationSetup().config.actions
        : module === 'assurances'
          ? insuranceSetup().config.actions
          : EMPTY_MODULE_ACTIONS
}

export function moduleReady(entry: SetupEntry): boolean {
  return Boolean(
    data &&
    (entry === 'tickets'
      ? data.tickets != null
      : entry === 'repayment'
        ? data.repayments != null
        : entry === 'about'
          ? data.about != null
          : data.chatbot)
  )
}
export function repaymentGapNames(): readonly string[] {
  return !data || data.repayments != null ? NO_GAPS : (data.repaymentGaps ?? NO_GAPS)
}
export function useCustomizationStatus(): CustomizationStatus {
  return useSyncExternalStore(subscribeCustomization, () => status)
}

function isCustomizationPayload(value: unknown): value is InstanceCustomization {
  if (!isRecord(value) || typeof value['name'] !== 'string' || !value['name'].trim()) return false
  if (typeof value['timezone'] !== 'string' || !value['timezone'].trim()) return false
  if (value['tickets'] != null && !isRecord(value['tickets'])) return false
  if (value['repayments'] != null) {
    if (!isRecord(value['repayments']) || !Array.isArray(value['repayments']['messages']))
      return false
    const tags = value['repayments']['documentTags']
    if (
      !isRecord(tags) ||
      !(['diagnostic', 'plan', 'protocole'] as const).every(
        (k) =>
          tags[k] === null ||
          (Array.isArray(tags[k]) && tags[k].every((t) => typeof t === 'string'))
      )
    ) {
      return false
    }
  }
  if (
    value['repaymentGaps'] != null &&
    (!Array.isArray(value['repaymentGaps']) ||
      value['repaymentGaps'].some((g) => typeof g !== 'string'))
  ) {
    return false
  }
  if (value['erpOutboundReady'] != null && typeof value['erpOutboundReady'] !== 'boolean') {
    return false
  }
  return Array.isArray(value['docxSkillIds']) && typeof value['chatbot'] === 'boolean'
}

export async function hydrateCustomizationFromServer(url: string): Promise<string | null> {
  setStore('loading', data)
  try {
    const body = await serverApi.getSetup({ url })
    const payload = isRecord(body) ? body['data'] : undefined
    if (!isCustomizationPayload(payload)) {
      setStore('error', null)
      return null
    }
    loadCustomization(payload)
    return payload.name
  } catch (error) {
    warnRenderer('hydrateCustomizationFromServer', error)
    setStore('error', null)
    return null
  }
}
