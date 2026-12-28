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
import { formatFrenchDate } from '@/shared/lib/format-fr'

type BaseEmail = {
  action: string
  toAddress: string
  subject: string
  body: string
}
type BaseRcs = {
  action: string
  body: string
  sms_fallback: string
  choices: RcsChoice[]
}
type InsuranceCaseInput = Pick<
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

export type ResolvedRepaymentEmail = BaseEmail & {
  to: RepaymentEmailMessage['to']
  mailtoUrl: string
}
export type ResolvedRepaymentRcs = BaseRcs
export type ResolvedRelocationEmail = BaseEmail & {
  to: RelocationEmailRecipient
  id_bail?: string
}
export type ResolvedRelocationRcs = BaseRcs & {
  to: RelocationRcsRecipient
  phone: string
  id_bail?: string
}
export type ResolvedInsuranceEmail = BaseEmail & { to: 'locataire' }
export type ResolvedInsuranceRcs = BaseRcs & { phone: string }

function sub(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (full, key: string) =>
    Object.hasOwn(values, key) ? (values[key] ?? '') : full
  )
}

function resolveEmail(
  msg: { action: string; subject: string; body: string },
  values: Readonly<Record<string, string>>
) {
  return {
    action: msg.action,
    subject: sub(msg.subject, values),
    body: sub(msg.body, values)
  }
}

function resolveRcs(
  msg: {
    action: string
    body: string
    sms_fallback: string
    choices: RcsChoice[]
  },
  values: Readonly<Record<string, string>>
): BaseRcs {
  return {
    action: msg.action,
    body: sub(msg.body, values),
    sms_fallback: sub(msg.sms_fallback, values),
    choices: msg.choices.map((c) => {
      const label = sub(c.label, values)
      return c.type === 'reply'
        ? { type: 'reply', label }
        : c.type === 'dial'
          ? { type: 'dial', label, phone: sub(c.phone, values) }
          : { type: 'url', label, url: sub(c.url, values) }
    })
  }
}

function repaymentValues(t: TenantRepaymentRow): Record<string, string> {
  function str(v: unknown) {
    return typeof v === 'string' || typeof v === 'number' ? String(v) : ''
  }
  return {
    id_bail: str(t.id_bail).trim(),
    id_client: str(t.id_client).trim(),
    emails_titulaires: firstListLine(str(t['emails_titulaires'])) ?? '',
    telephones_titulaires: firstListLine(str(t['telephones_titulaires'])) ?? ''
  }
}

export function resolveRepaymentEmail(
  message: RepaymentEmailMessage,
  tenant: TenantRepaymentRow
): ResolvedRepaymentEmail {
  const values = repaymentValues(tenant)
  const resolved = resolveEmail(message, values)
  const toAddress = (
    message.to === 'caf' ? (message.email ?? '') : (values['emails_titulaires'] ?? '')
  ).replace(/[<>"]/g, '')
  const params = [
    resolved.subject && `subject=${encodeURIComponent(resolved.subject)}`,
    resolved.body && `body=${encodeURIComponent(resolved.body)}`
  ].filter(Boolean)
  return {
    ...resolved,
    to: message.to,
    toAddress,
    mailtoUrl: `mailto:${toAddress}${params.length ? `?${params.join('&')}` : ''}`
  }
}

export function resolveRepaymentRcs(
  message: RepaymentRcsMessage,
  tenant: TenantRepaymentRow
): ResolvedRepaymentRcs {
  return resolveRcs(message, repaymentValues(tenant))
}

function relocationContext(
  to: RelocationEmailRecipient,
  r: RelocationRotation,
  c: RelocationApplication | null
) {
  const lease = to === 'sortant' ? r.bail_sortant : to === 'entrant' ? r.bail_entrant : null
  const values = {
    id_lot: r.id_lot,
    adresse_voie: r.adresse_voie ?? '',
    nom_commune: r.nom_commune ?? '',
    nom_destinataire:
      to === 'sortant'
        ? (r.locataire_sortant ?? '')
        : to === 'entrant'
          ? (r.locataire_entrant ?? '')
          : to === 'candidat'
            ? (firstListLine(c?.noms_candidats) ?? '')
            : '',
    nom_locataire_sortant: r.locataire_sortant ?? '',
    fin_juridique_bail_le: r.bail_sortant?.fin_juridique_bail_le ?? '',
    liberation_physique_le: r.bail_sortant?.liberation_physique_le ?? '',
    debut_bail_le: r.bail_entrant?.debut_bail_le ?? '',
    visite_logement_prevue_le: c?.visite_logement_prevue_le ?? '',
    disponibilite_du_logement_le: r.disponibilite_du_logement_le ?? ''
  }
  return {
    values,
    leaseTag: lease?.id_bail ? { id_bail: lease.id_bail } : {},
    email: firstListLine(lease ? lease.emails_titulaires : c?.emails_candidats) ?? '',
    phone: firstListLine(lease ? lease.telephones_titulaires : c?.telephones_candidats) ?? ''
  }
}

export function resolveRelocationEmail(
  message: RelocationEmailMessage,
  rotation: RelocationRotation,
  candidate: RelocationApplication | null
): ResolvedRelocationEmail {
  const { values, leaseTag, email } = relocationContext(message.to, rotation, candidate)
  return {
    ...resolveEmail(message, values),
    to: message.to,
    toAddress: message.to === 'tiers' ? (message.email ?? '') : email,
    ...leaseTag
  }
}

export function resolveRelocationRcs(
  message: RelocationRcsMessage,
  rotation: RelocationRotation,
  candidate: RelocationApplication | null
): ResolvedRelocationRcs {
  const { values, leaseTag, phone } = relocationContext(message.to, rotation, candidate)
  return { ...resolveRcs(message, values), to: message.to, phone, ...leaseTag }
}

function insuranceValues(
  c: InsuranceCaseInput,
  opts: { orgName?: string; motif?: string } = {}
): Record<string, string> {
  return {
    nom_locataire: firstListLine(c.noms_titulaires) ?? 'locataire',
    adresse: c.adresse_voie ?? '',
    commune: c.nom_commune ?? '',
    id_lot: c.id_lot_principal,
    id_bail: c.id_bail,
    date_echeance: formatFrenchDate(c.echeance_assurance_habitation_le) || 'non renseignée',
    nom_organisme: opts.orgName?.trim() || 'Pierre Habitat',
    lien_depot: `https://pierre-habitat.fr/depot-assurance/${c.id_bail}`,
    motif: opts.motif?.trim() || 'Document non conforme aux exigences d’assurance habitation.'
  }
}

export function resolveInsuranceEmail(
  message: InsuranceEmailMessage,
  insuranceCase: InsuranceCaseInput,
  options?: { orgName?: string; motif?: string }
): ResolvedInsuranceEmail {
  return {
    ...resolveEmail(message, insuranceValues(insuranceCase, options)),
    to: 'locataire',
    toAddress: firstListLine(insuranceCase.emails_titulaires) ?? ''
  }
}

export function resolveInsuranceRcs(
  message: InsuranceRcsMessage,
  insuranceCase: InsuranceCaseInput,
  options?: { orgName?: string; motif?: string }
): ResolvedInsuranceRcs {
  return {
    ...resolveRcs(message, insuranceValues(insuranceCase, options)),
    phone: firstListLine(insuranceCase.telephones_titulaires) ?? ''
  }
}
