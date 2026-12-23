import type { RcsChoice } from './rcs-message'

export type MessageModule = 'repayment' | 'relocation' | 'insurance'

type RepaymentEmailRecipient = 'locataire' | 'caf'
export type RelocationRcsRecipient = 'candidat' | 'sortant' | 'entrant'
export type RelocationEmailRecipient = 'candidat' | 'sortant' | 'entrant' | 'tiers'
type InsuranceEmailRecipient = 'locataire'

export type RepaymentRcsMessage = {
  kind: 'rcs'
  group: string
  action: string
  label: string
  body: string
  sms_fallback: string
  choices: RcsChoice[]
}

export type RepaymentEmailMessage = {
  kind: 'email'
  to: RepaymentEmailRecipient
  group: string
  action: string
  label: string
  subject: string
  body: string
  email: string | null
}

export type RepaymentMessage = RepaymentRcsMessage | RepaymentEmailMessage

export type RelocationRcsMessage = {
  kind: 'rcs'
  to: RelocationRcsRecipient
  group: string
  action: string
  label: string
  body: string
  sms_fallback: string
  choices: RcsChoice[]
}

export type RelocationEmailMessage = {
  kind: 'email'
  to: RelocationEmailRecipient
  group: string
  action: string
  label: string
  subject: string
  body: string
  email: string | null
}

export type RelocationMessage = RelocationRcsMessage | RelocationEmailMessage

export type InsuranceRcsMessage = {
  kind: 'rcs'
  group: string
  action: string
  label: string
  body: string
  sms_fallback: string
  choices: RcsChoice[]
}

export type InsuranceEmailMessage = {
  kind: 'email'
  to: InsuranceEmailRecipient
  group: string
  action: string
  label: string
  subject: string
  body: string
  email: null
}

export type InsuranceMessage = InsuranceRcsMessage | InsuranceEmailMessage

export type ModuleMessage = RepaymentMessage | RelocationMessage | InsuranceMessage

export function moduleMessageKey(message: Pick<ModuleMessage, 'group' | 'label'>): string {
  return `${message.group}\u0000${message.label}`
}
