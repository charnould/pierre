import { firstListLine } from '@pierre/shared/core-data'
import type { InsuranceCaseDetail } from '@pierre/shared/insurance'
import type {
  InsuranceEmailMessage,
  InsuranceRcsMessage,
  RelocationEmailMessage,
  RelocationEmailRecipient,
  RelocationRcsMessage,
  RelocationRcsRecipient,
  RepaymentEmailMessage,
  RepaymentRcsMessage
} from '@pierre/shared/module-messages'
import type { RcsChoice } from '@pierre/shared/rcs-message'
import type { RelocationApplication, RelocationRotation } from '@pierre/shared/relocation'

import type { TenantRepaymentRow } from '@/features/repayment/lib/classify-tenants'

type RepaymentPlaceholderKey =
  'id_bail' | 'id_client' | 'emails_titulaires' | 'telephones_titulaires'

export type ResolvedRepaymentEmail = {
  action: string
  to: RepaymentEmailMessage['to']
  toAddress: string
  subject: string
  body: string
  mailtoUrl: string
}

export type ResolvedRepaymentRcs = {
  action: string
  body: string
  sms_fallback: string
  choices: RcsChoice[]
}

function applyPlaceholders(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (full, key: string) =>
    Object.hasOwn(values, key) ? (values[key] ?? '') : full
  )
}

function resolveChoice(choice: RcsChoice, values: Readonly<Record<string, string>>): RcsChoice {
  if (choice.type === 'reply') {
    return { type: 'reply', label: applyPlaceholders(choice.label, values) }
  }
  if (choice.type === 'dial') {
    return {
      type: 'dial',
      label: applyPlaceholders(choice.label, values),
      phone: applyPlaceholders(choice.phone, values)
    }
  }
  return {
    type: 'url',
    label: applyPlaceholders(choice.label, values),
    url: applyPlaceholders(choice.url, values)
  }
}

function repaymentValues(tenant: TenantRepaymentRow): Record<RepaymentPlaceholderKey, string> {
  const read = (key: RepaymentPlaceholderKey): string => {
    const value = tenant[key]
    if (typeof value !== 'string' && typeof value !== 'number') return ''
    const text = String(value)
    if (key === 'emails_titulaires' || key === 'telephones_titulaires') {
      return firstListLine(text) ?? ''
    }
    return text.trim()
  }
  return {
    id_bail: read('id_bail'),
    id_client: read('id_client'),
    emails_titulaires: read('emails_titulaires'),
    telephones_titulaires: read('telephones_titulaires')
  }
}

export function resolveRepaymentEmail(
  message: RepaymentEmailMessage,
  tenant: TenantRepaymentRow
): ResolvedRepaymentEmail {
  const values = repaymentValues(tenant)
  const subject = applyPlaceholders(message.subject, values)
  const body = applyPlaceholders(message.body, values)
  const toAddress = message.to === 'caf' ? (message.email ?? '') : values.emails_titulaires
  const safeTo = toAddress.replace(/[<>"]/g, '')
  const params: string[] = []
  if (subject) params.push(`subject=${encodeURIComponent(subject)}`)
  if (body) params.push(`body=${encodeURIComponent(body)}`)
  return {
    action: message.action,
    to: message.to,
    toAddress: safeTo,
    subject,
    body,
    mailtoUrl: `mailto:${safeTo}${params.length > 0 ? `?${params.join('&')}` : ''}`
  }
}

export function resolveRepaymentRcs(
  message: RepaymentRcsMessage,
  tenant: TenantRepaymentRow
): ResolvedRepaymentRcs {
  const values = repaymentValues(tenant)
  return {
    action: message.action,
    body: applyPlaceholders(message.body, values),
    sms_fallback: applyPlaceholders(message.sms_fallback, values),
    choices: message.choices.map((choice) => resolveChoice(choice, values))
  }
}

// ---------------------------------------------------------------------------
// Relocation message resolution (direct Email & RCS/SMS, zero mailto:)
// ---------------------------------------------------------------------------

type RelocationPlaceholderValues = {
  id_lot: string
  adresse_voie: string
  nom_commune: string
  nom_destinataire: string
  nom_locataire_sortant: string
  fin_juridique_bail_le: string
  liberation_physique_le: string
  debut_bail_le: string
  visite_logement_prevue_le: string
  disponibilite_du_logement_le: string
}

export type ResolvedRelocationEmail = {
  action: string
  to: RelocationEmailRecipient
  toAddress: string
  subject: string
  body: string
  id_bail?: string
}

export type ResolvedRelocationRcs = {
  action: string
  to: RelocationRcsRecipient
  phone: string
  body: string
  sms_fallback: string
  choices: RcsChoice[]
  id_bail?: string
}

function recipientNameForRelocation(
  to: RelocationEmailRecipient,
  rotation: RelocationRotation,
  candidate: RelocationApplication | null
): string {
  if (to === 'sortant') return rotation.locataire_sortant ?? ''
  if (to === 'entrant') return rotation.locataire_entrant ?? ''
  if (to === 'candidat') return firstListLine(candidate?.noms_candidats) ?? ''
  return ''
}

function recipientLeaseIdForRelocation(
  to: RelocationEmailRecipient,
  rotation: RelocationRotation
): string | undefined {
  if (to === 'sortant') return rotation.bail_sortant?.id_bail ?? undefined
  if (to === 'entrant') return rotation.bail_entrant?.id_bail ?? undefined
  return undefined
}

function relocationPlaceholderValues(
  rotation: RelocationRotation,
  to: RelocationEmailRecipient,
  candidate: RelocationApplication | null
): RelocationPlaceholderValues {
  return {
    id_lot: rotation.id_lot,
    adresse_voie: rotation.adresse_voie ?? '',
    nom_commune: rotation.nom_commune ?? '',
    nom_destinataire: recipientNameForRelocation(to, rotation, candidate),
    nom_locataire_sortant: rotation.locataire_sortant ?? '',
    fin_juridique_bail_le: rotation.bail_sortant?.fin_juridique_bail_le ?? '',
    liberation_physique_le: rotation.bail_sortant?.liberation_physique_le ?? '',
    debut_bail_le: rotation.bail_entrant?.debut_bail_le ?? '',
    visite_logement_prevue_le: candidate?.visite_logement_prevue_le ?? '',
    disponibilite_du_logement_le: rotation.disponibilite_du_logement_le ?? ''
  }
}

export function resolveRelocationEmail(
  message: RelocationEmailMessage,
  rotation: RelocationRotation,
  candidate: RelocationApplication | null
): ResolvedRelocationEmail {
  const values = relocationPlaceholderValues(rotation, message.to, candidate)
  const toAddress =
    message.to === 'tiers'
      ? (message.email ?? '')
      : message.to === 'sortant'
        ? (firstListLine(rotation.bail_sortant?.emails_titulaires) ?? '')
        : message.to === 'entrant'
          ? (firstListLine(rotation.bail_entrant?.emails_titulaires) ?? '')
          : (firstListLine(candidate?.emails_candidats) ?? '')
  const leaseId = recipientLeaseIdForRelocation(message.to, rotation)
  return {
    action: message.action,
    to: message.to,
    toAddress,
    subject: applyPlaceholders(message.subject, values),
    body: applyPlaceholders(message.body, values),
    ...(leaseId ? { id_bail: leaseId } : {})
  }
}

export function resolveRelocationRcs(
  message: RelocationRcsMessage,
  rotation: RelocationRotation,
  candidate: RelocationApplication | null
): ResolvedRelocationRcs {
  const values = relocationPlaceholderValues(rotation, message.to, candidate)
  const phone =
    message.to === 'sortant'
      ? (firstListLine(rotation.bail_sortant?.telephones_titulaires) ?? '')
      : message.to === 'entrant'
        ? (firstListLine(rotation.bail_entrant?.telephones_titulaires) ?? '')
        : (firstListLine(candidate?.telephones_candidats) ?? '')
  const leaseId = recipientLeaseIdForRelocation(message.to, rotation)
  return {
    action: message.action,
    to: message.to,
    phone,
    body: applyPlaceholders(message.body, values),
    sms_fallback: applyPlaceholders(message.sms_fallback, values),
    choices: message.choices.map((choice) => resolveChoice(choice, values)),
    ...(leaseId ? { id_bail: leaseId } : {})
  }
}

// ---------------------------------------------------------------------------
// Insurance message resolution (Email & RCS)
// ---------------------------------------------------------------------------

type InsurancePlaceholderInput = Pick<
  InsuranceCaseDetail,
  | 'id_bail'
  | 'id_lot_principal'
  | 'noms_titulaires'
  | 'adresse_voie'
  | 'nom_commune'
  | 'echeance_assurance_habitation_le'
  | 'emails_titulaires'
  | 'telephones_titulaires'
>

export type ResolvedInsuranceEmail = {
  action: string
  to: 'locataire'
  toAddress: string
  subject: string
  body: string
}

export type ResolvedInsuranceRcs = {
  action: string
  phone: string
  body: string
  sms_fallback: string
  choices: RcsChoice[]
}

function formatFrenchDate(iso: string | null): string {
  if (!iso) return 'non renseignée'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso
}

function insurancePlaceholderValues(
  insuranceCase: InsurancePlaceholderInput,
  options: { orgName?: string; motif?: string } = {}
): Record<string, string> {
  return {
    nom_locataire: firstListLine(insuranceCase.noms_titulaires) ?? 'locataire',
    adresse: insuranceCase.adresse_voie ?? '',
    commune: insuranceCase.nom_commune ?? '',
    id_lot: insuranceCase.id_lot_principal,
    id_bail: insuranceCase.id_bail,
    date_echeance: formatFrenchDate(insuranceCase.echeance_assurance_habitation_le),
    nom_organisme: options.orgName?.trim() || 'Pierre Habitat',
    lien_depot: `https://pierre-habitat.fr/depot-assurance/${insuranceCase.id_bail}`,
    motif: options.motif?.trim() || 'Document non conforme aux exigences d’assurance habitation.'
  }
}

export function resolveInsuranceEmail(
  message: InsuranceEmailMessage,
  insuranceCase: InsurancePlaceholderInput,
  options: { orgName?: string; motif?: string } = {}
): ResolvedInsuranceEmail {
  const values = insurancePlaceholderValues(insuranceCase, options)
  return {
    action: message.action,
    to: 'locataire',
    toAddress: firstListLine(insuranceCase.emails_titulaires) ?? '',
    subject: applyPlaceholders(message.subject, values),
    body: applyPlaceholders(message.body, values)
  }
}

export function resolveInsuranceRcs(
  message: InsuranceRcsMessage,
  insuranceCase: InsurancePlaceholderInput,
  options: { orgName?: string; motif?: string } = {}
): ResolvedInsuranceRcs {
  const values = insurancePlaceholderValues(insuranceCase, options)
  return {
    action: message.action,
    phone: firstListLine(insuranceCase.telephones_titulaires) ?? '',
    body: applyPlaceholders(message.body, values),
    sms_fallback: applyPlaceholders(message.sms_fallback, values),
    choices: message.choices.map((choice) => resolveChoice(choice, values))
  }
}
